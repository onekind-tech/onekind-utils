// The interactive driver: turns keys, search results and work into states, and draws them.
import { setTimeout as sleep } from 'node:timers/promises';
import { clean, messageOf } from './chars.ts';
import { CancelError, type CountContext, type Job, type Outcome } from './job.ts';
import { BACKGROUND_QUERY, Keyboard } from './keyboard.ts';
import { createLook } from './look.ts';
import { fillFrom, Player, type Host } from './player.ts';
import { animate, createScene, FOLD, startWork, trackWork } from './scene.ts';
import { captureOutput, Screen } from './screen.ts';
import { Searches } from './searches.ts';
import { initial, isLine, press, receive, settle, valuesOf, type Given, type State } from './state.ts';
import type { Style } from './style.ts';
import { createView } from './view.ts';

const { stdin, stdout } = process;
const SIGNALS = ['SIGINT', 'SIGTERM', 'SIGHUP'] as const;
const FRAME_MS = 33;
/** The longest animation: a full line of words fading in. */
const SETTLED_MS = 1000;
/** Between two questions of a flow, how long the screen stays as it is. The next one is usually here at once. */
const PATIENCE_MS = 100;

const BRACKETED_PASTE = { on: '\x1b[?2004h', off: '\x1b[?2004l' };
const CURSOR = { bar: '\x1b[6 q', reset: '\x1b[0 q', show: '\x1b[?25h' };

export function runTerminal(job: Job, given: Given[], style: Style): Promise<Outcome> {
  return new TerminalPrompt(job, given, style).start();
}

class TerminalPrompt {
  #job: Job;
  #style: Style;
  #state: State;
  #view: ReturnType<typeof createView>;
  #scene;
  #screen = new Screen();
  #keyboard!: Keyboard;
  #searches: Searches;
  #player: Player | undefined;
  #work: AbortController | undefined;
  #failure: unknown;
  #frame: NodeJS.Timeout | undefined;
  #isClosed = false;
  #stopCapture: (() => void) | undefined;
  #outcome: Promise<Outcome>;
  #resolve!: (outcome: Outcome) => void;
  #reject!: (error: unknown) => void;

  constructor(job: Job, given: Given[], style: Style) {
    this.#job = job;
    this.#style = style;
    this.#state = initial(job.flow, given);
    this.#view = createView(style);
    this.#scene = createScene(Date.now(), { hasWork: !!job.work, task: job.task, doing: job.doing });
    this.#searches = new Searches({
      onFound: this.#guard((query, found) => this.#update(receive(this.#state, query, found))),
      onSlow: this.#guard(() => this.#update({ ...this.#state, slow: true })),
    });
    this.#player = job.play && new Player(job.play.body, this.#hostFor(job.play));
    this.#outcome = new Promise((resolve, reject) => {
      this.#resolve = resolve;
      this.#reject = reject;
    });
  }

  start(): Promise<Outcome> {
    this.#open();
    if (this.#player) {
      this.#player.start().then(this.#guard((result) => this.#finishFlow(result)), (error) => this.#abandon(error));
      this.#frame ??= setTimeout(this.#draw, PATIENCE_MS);
    } else this.#guard(() => this.#update(this.#job.task ? { ...this.#state, phase: 'running' } : this.#state))();
    return this.#outcome;
  }

  #open() {
    process.on('exit', this.#close);
    for (const signal of SIGNALS) process.on(signal, this.#onSignal);
    this.#keyboard = new Keyboard({
      onKey: this.#guard((key) => this.#update(press(this.#state, key))),
      onInterrupt: this.#guard(() => this.#cancel()),
      onBackground: this.#guard((isLight) => {
        this.#style.light = isLight;
        this.#view = createView(this.#style);
        this.#draw();
      }),
    });
    stdout.on('resize', this.#draw);
    this.#screen.write(BRACKETED_PASTE.on + CURSOR.bar + (this.#style.depth > 1 && stdin.isTTY ? BACKGROUND_QUERY : ''));
  }

  /** Put the terminal back exactly as it was. Safe to call twice, and from an exit handler. */
  #close = () => {
    if (this.#isClosed) return;
    this.#release();
    this.#isClosed = true;
    clearTimeout(this.#frame);
    this.#searches.stop();
    stdout.off('resize', this.#draw);
    process.off('exit', this.#close);
    for (const signal of SIGNALS) process.off(signal, this.#onSignal);
    this.#screen.leave();
    this.#screen.write(CURSOR.reset + BRACKETED_PASTE.off + CURSOR.show);
    this.#keyboard.close();
  };

  /** Close, with this text in place of the frame. */
  #closeWith(text: string) {
    this.#release();
    this.#screen.replace(text && `${text}\r\n`);
    this.#close();
  }

  #cancel() {
    const { phase } = this.#state;
    const what = phase === 'failed' ? `Failed: ${this.#scene.failure}` : phase === 'running' ? 'Stopped' : 'Cancelled';
    this.#work?.abort();
    const { mark, symbols } = createLook(this.#style);
    this.#closeWith([...this.#finishedRows(), mark(symbols.fail, this.#style.error) + what].join('\r\n'));
    this.#reject(new CancelError(what, this.#failure === undefined ? undefined : { cause: this.#failure }));
  }

  #crash = (error: unknown) => {
    if (this.#isClosed) return;
    this.#work?.abort();
    this.#close();
    this.#reject(error);
  };

  /** Errors from an author's callbacks must restore the terminal and reach the author. */
  #guard<A extends unknown[]>(fn: (...args: A) => void) {
    return (...args: A) => {
      if (this.#isClosed) return;
      try {
        fn(...args);
      } catch (error) {
        this.#crash(error);
      }
    };
  }

  #onSignal = (signal: NodeJS.Signals) => {
    if (signal === 'SIGINT') return this.#cancel();
    this.#work?.abort();
    this.#close();
    // With our handler gone, the signal has its usual effect, unless the author handles it.
    if (process.listenerCount(signal) === 0) process.kill(process.pid, signal);
  };

  /** Draws once, and keeps drawing only while something on screen is moving. An idle prompt costs nothing. */
  #draw = this.#guard(() => {
    clearTimeout(this.#frame);
    this.#scene.now = Date.now();
    if (this.#isMoving()) this.#frame = setTimeout(this.#draw, FRAME_MS);
    this.#screen.draw(this.#render(this.#state));
  });

  #render = (s: State) => this.#view(s, stdout.columns, stdout.rows, this.#scene);

  #isMoving(): boolean {
    const { phase, slow, checking } = this.#state;
    const { now, opened, locked, rolled } = this.#scene;
    const isAnimated = this.#style.motion && now - Math.max(opened, locked, rolled) < SETTLED_MS;
    return phase === 'running' || phase === 'done' || slow || !!checking || isAnimated;
  }

  /** A flow's rows so far, if a step has finished: the terminal should still say that it did. */
  #finishedRows = () => (this.#state.flow.list?.steps.length ? this.#render({ ...this.#state, phase: 'done' }).lines : []);

  /** While the work runs, other output goes above the prompt instead of over it. */
  #capture() {
    this.#stopCapture = captureOutput((text) => {
      this.#screen.replace(text.replace(/\r?\n/g, '\r\n'));
      this.#draw();
    });
  }

  #release() {
    const stop = this.#stopCapture;
    this.#stopCapture = undefined;
    stop?.();
  }

  #update(next: State) {
    const prev = this.#state;
    const hasLeft = animate(this.#scene, prev, next, Date.now());
    if (hasLeft) this.#searches.forget();
    // Before drawing, so that results which are already here never show as stale.
    this.#state = this.#searches.sync(next);
    if (next.checking && next.checking !== prev.checking) this.#awaitCheck(next.checking);

    const isStarting = next.phase === 'running' && prev.phase !== 'running';
    if (isStarting && this.#player) {
      clearTimeout(this.#frame);
      this.#frame = setTimeout(this.#draw, PATIENCE_MS);
      return this.#player.resume(prev.phase);
    }
    this.#draw();
    if (isStarting) this.#run().catch(this.#crash);
  }

  #awaitCheck(checking: NonNullable<State['checking']>) {
    this.#scene.checking = Date.now();
    void checking.verdict.then(this.#guard((problem) => {
      if (this.#state.checking === checking) this.#update(settle(this.#state, problem));
    }));
  }

  /** Do some work and show how it goes. Nothing means that it failed, or that the prompt was closed meanwhile. */
  async #attempt(perform: (context: CountContext) => unknown): Promise<{ result: unknown } | undefined> {
    startWork(this.#scene, Date.now());
    this.#failure = undefined;
    this.#work = new AbortController();
    this.#capture();
    this.#draw();
    try {
      const result = await perform(trackWork(this.#scene, this.#work.signal));
      this.#release();
      return this.#isClosed ? undefined : { result };
    } catch (error) {
      if (this.#isClosed) return undefined;
      this.#release();
      this.#failure = error;
      this.#scene.failure = messageOf(error) || 'The work failed';
      this.#update({ ...this.#state, phase: 'failed' });
      return undefined;
    }
  }

  /** The whole sentence is confirmed: do its work, and end. */
  async #run() {
    const { work, task, done } = this.#job;
    const answers = valuesOf(this.#state);
    this.#scene.started = Date.now();
    const outcome = work ? await this.#attempt((context) => work(answers as never, context)) : { result: undefined };
    // A failed sentence can be tried again. A failed task is over.
    if (!outcome) return task && this.#crash(this.#failure);
    if (done === false) this.#closeWith('');
    else await this.#celebrate(typeof done === 'function' ? done(answers as never, outcome.result as never) : done);
    this.#resolve({ answers, result: outcome.result });
  }

  /** Fold the frame into its last line, and leave that on screen. */
  async #celebrate(ending: string | undefined) {
    const { work, task, done } = this.#job;
    const isWhole = ending !== undefined && (task || typeof done === 'function' || isLine(ending));
    const isAnimated = this.#style.motion && !task;
    Object.assign(this.#scene, { ended: Date.now(), [isWhole ? 'receipt' : 'done']: isWhole ? clean(ending) : ending });
    this.#state = { ...this.#state, phase: 'done' };
    for (this.#scene.fold = isAnimated ? FOLD : 0; this.#scene.fold > 0; this.#scene.fold--) {
      this.#draw();
      await sleep(25);
    }
    this.#draw();
    if (isAnimated && work) await sleep(Math.max(0, this.#scene.ended + 300 - Date.now()));
    this.#scene.final = true;
    this.#draw();
    this.#close();
  }

  /** What the player needs to run a flow here. */
  #hostFor({ given, completed }: NonNullable<Job['play']>): Host {
    const getState = () => this.#state;
    const setState = (next: State) => { this.#state = next; };
    return {
      get state() { return getState(); },
      set state(next) { setState(next); },
      completed,
      fill: (f, _, answers) => fillFrom(f, given(f), answers),
      show: this.#guard((next) => {
        const { queue } = this.#state;
        this.#update(next);
        // Keys typed before the question appeared. A review is never confirmed that way, because it starts work.
        for (const key of queue) if (this.#state.phase !== 'review') this.#update(press(this.#state, key));
      }),
      attempt: async ({ work }) => {
        setState({ ...this.#state, phase: 'running' });
        const outcome = await this.#attempt(work);
        setState({ ...this.#state, queue: [] });
        return outcome;
      },
    };
  }

  /** The flow's code has returned. */
  #finishFlow(result: unknown) {
    const { done } = this.#job;
    const answers = valuesOf(this.#state);
    this.#state = { ...this.#state, phase: 'done' };
    if (done) this.#scene.receipt = clean(typeof done === 'function' ? done(answers as never, result as never) : done);
    this.#scene.final = true;
    this.#closeWith(done === false ? '' : this.#render(this.#state).lines.join('\r\n'));
    this.#resolve({ answers, result });
  }

  /** The flow's code threw. */
  #abandon(error: unknown) {
    if (this.#isClosed) return;
    this.#closeWith(this.#finishedRows().join('\r\n'));
    this.#reject(error);
  }
}
