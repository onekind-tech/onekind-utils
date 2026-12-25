// The interactive driver: reads keys, runs searches and the work, and draws the view.
import { emitKeypressEvents, type Interface } from 'node:readline';
import { PassThrough } from 'node:stream';
import { setTimeout as sleep } from 'node:timers/promises';
import { stripVTControlCharacters } from 'node:util';
import { clean, linesOf, messageOf, widthOf } from './chars.ts';
import { CancelError, type CountContext, type Job, type Outcome } from './job.ts';
import { toItem, type Item } from './kinds.ts';
import { fieldOf, initial, isLine, press, receive, settle, typed, valuesOf, wanted, type Given, type Key, type State } from './state.ts';
import { createPlayer, fillFrom } from './player.ts';
import type { Style } from './style.ts';
import { animate, createPaint, createScene, createView, FOLD, startWork, type View } from './view.ts';

type RawKey = { name?: string; ctrl?: boolean; meta?: boolean; shift?: boolean; sequence?: string };
const CTRL: Record<string, string> = { a: 'home', e: 'end', u: 'clear', w: 'word', r: 'retry', h: 'backspace' };
const FRAME_MS = 33;
/** The longest animation: a full line of words fading in. */
const SETTLED_MS = 1000;

function toKey(char: string | undefined, key: RawKey): Key | undefined {
  if (key.ctrl) return key.name && CTRL[key.name] ? { name: CTRL[key.name]! } : undefined;
  if (key.name === 'tab') return { name: key.shift ? 'escape' : 'tab' };
  if (key.name === 'enter') return { name: 'return' };
  if (key.name === 'escape') return { name: 'escape' };
  if (key.meta) return key.name === 'backspace' ? { name: 'word' } : undefined;
  if (char && char !== ' ' && !/\p{Cc}/u.test(char)) return { name: 'text', text: char };
  return key.name ? { name: key.name } : undefined;
}

const up = (n: number) => (n > 0 ? `\x1b[${n}A` : '');
const right = (n: number) => (n > 0 ? `\x1b[${n}C` : '');

export function runTerminal(job: Job, given: Given[], style: Style): Promise<Outcome> {
  const { stdin, stdout, stderr } = process;
  const originalWrite = stdout.write;
  const write = (text: string) => originalWrite.call(stdout, text);
  return new Promise((resolve, reject) => {
    let state = initial(job.flow, given);
    let view = createView(style);
    const scene = createScene(Date.now(), { hasWork: !!job.work, task: job.task, doing: job.doing });
    let work: AbortController | undefined;
    let failure: unknown;
    let closed = false;
    const player = job.play && createPlayer(job.play.body, {
      get state() { return state; },
      set state(next) { state = next; },
      completed: job.play.completed,
      fill: (f, _, answers) => fillFrom(f, job.play!.given(f), answers),
      show(next) {
        const { queue } = state;
        guard(update)(next);
        // Keys typed before the question appeared. A review is never confirmed that way, because it starts work.
        for (const key of queue) if (state.phase !== 'review') guard(update)(press(state, key));
      },
      async attempt(step) {
        state = { ...state, phase: 'running' };
        const outcome = await attempt(step.work);
        state = { ...state, queue: [] };
        return outcome;
      },
    });

    // ── drawing ──────────────────────────────────────────────────────────────
    let shown: string[] = [];
    let at = { row: 0, col: 0 };
    let drawnCols = stdout.columns;
    let caretShown = true;
    let frame: NodeJS.Timeout | undefined;

    /** Move to the frame's first row, allowing for lines the terminal re-wrapped after a resize. */
    function toTop(): string {
      const cols = stdout.columns;
      if (cols >= drawnCols) return up(at.row) + '\r';
      const above = shown.slice(0, at.row).reduce((n, line) => {
        return n + Math.max(1, Math.ceil(widthOf(stripVTControlCharacters(line)) / cols));
      }, 0);
      return up(above + Math.floor(at.col / cols)) + '\r';
    }

    /** Draws once, and keeps drawing only while something on screen is moving. An idle prompt costs nothing. */
    function draw() {
      if (closed) return;
      clearTimeout(frame);
      scene.now = Date.now();
      const moving = style.motion && scene.now - Math.max(scene.opened, scene.locked, scene.rolled) < SETTLED_MS;
      if (state.phase === 'running' || state.phase === 'done' || state.slow || state.checking || moving) frame = setTimeout(guard(draw), FRAME_MS);
      render(view(state, stdout.columns, stdout.rows, scene));
    }

    function render(next: View) {
      const cols = stdout.columns;
      // On a tiny screen keep the sentence and drop rows from the bottom.
      const lines = next.lines.slice(0, Math.max(1, stdout.rows - 1));
      const caret = next.caret && next.caret.row < lines.length ? next.caret : undefined;
      const end = caret ?? { row: lines.length - 1, col: 0 };

      let out = toTop();
      if (cols !== drawnCols) {
        out += '\x1b[J';
        shown = [];
      } else if (
        lines.length === shown.length && lines.every((l, i) => l === shown[i])
        && end.row === at.row && end.col === at.col && caretShown === !!caret
      ) return;

      const shrinks = lines.length < shown.length;
      lines.forEach((line, i) => {
        const last = i === lines.length - 1;
        if (line !== shown[i] || (last && shrinks)) out += line + (last ? '\x1b[J' : '\x1b[K');
        if (!last) out += '\r\n';
      });
      out += up(lines.length - 1 - end.row) + '\r' + right(end.col);
      // Synchronized output (mode 2026) makes the redraw atomic where the terminal supports it.
      write('\x1b[?2026h\x1b[?25l' + out + (caret ? '\x1b[?25h' : '') + '\x1b[?2026l');
      shown = lines;
      at = end;
      drawnCols = cols;
      caretShown = !!caret;
    }

    // ── other output ─────────────────────────────────────────────────────────
    /** Print above the prompt, where it stays. */
    function above(text: string) {
      write(toTop() + '\x1b[J' + text.replace(/\r?\n/g, '\r\n'));
      shown = [];
      at = { row: 0, col: 0 };
      draw();
    }

    let release = () => {};
    /** While the work runs, anything else that prints, such as console.log, goes above the prompt instead of over it. */
    function capture() {
      const streams = stderr.isTTY ? [stdout, stderr] : [stdout];
      const originals = streams.map((stream) => stream.write);
      let unfinished = '';
      const print = (chunk: string | Uint8Array, encoding?: unknown, done?: unknown) => {
        unfinished += typeof chunk === 'string' ? chunk : Buffer.from(chunk).toString();
        const end = unfinished.lastIndexOf('\n') + 1;
        if (end) above(unfinished.slice(0, end));
        unfinished = unfinished.slice(end);
        const callback = typeof encoding === 'function' ? encoding : done;
        if (typeof callback === 'function') callback();
        return true;
      };
      for (const stream of streams) stream.write = print as typeof stream.write;
      release = () => {
        release = () => {};
        streams.forEach((stream, i) => { stream.write = originals[i]!; });
        if (unfinished) above(`${unfinished}\n`);
      };
    }

    // ── leaving ──────────────────────────────────────────────────────────────
    /** Put the terminal back exactly as it was. Safe to call twice, and from an exit handler. */
    function close() {
      if (closed) return;
      release();
      closed = true;
      clearTimeout(frame);
      clearTimeout(slowTimer);
      stopSearches();
      stdin.off('data', onData);
      stdout.off('resize', onResize);
      process.off('exit', close);
      for (const signal of SIGNALS) process.off(signal, onSignal);
      keys.removeAllListeners();
      // Below the frame, then: default cursor shape, bracketed paste off, cursor visible.
      const below = shown.length - 1 - at.row;
      write((below > 0 ? `\x1b[${below}B` : '') + (shown.length ? '\r\n' : '') + '\x1b[0 q\x1b[?2004l\x1b[?25h');
      if (stdin.isTTY) {
        stdin.setRawMode(wasRaw);
        stdin.pause();
      }
    }

    /** Replace the whole frame with one line, or with nothing. */
    function leave(line: string) {
      release();
      write(toTop() + '\x1b[J' + line);
      shown = line ? [line] : [];
      at = { row: 0, col: 0 };
      close();
    }

    /** A flow's rows so far, if a step has finished: the terminal should still say that it did. */
    const finishedRows = () => (state.flow.list?.steps.length
      ? view({ ...state, phase: 'done' }, stdout.columns, stdout.rows, scene).lines.map((line) => `${line}\r\n`).join('') : '');

    function cancel() {
      const what = state.phase === 'failed' ? `Failed: ${scene.failure}` : state.phase === 'running' ? 'Stopped' : 'Cancelled';
      work?.abort();
      leave(finishedRows() + createPaint(style).paint(style.symbols.fail, { fg: style.error, bold: true }) + ' ' + what);
      reject(new CancelError(what, failure === undefined ? undefined : { cause: failure }));
    }

    function crash(error: unknown) {
      if (closed) return;
      work?.abort();
      close();
      reject(error);
    }

    /** Errors from an author's callbacks must restore the terminal and reach the author. */
    const guard = <A extends unknown[]>(fn: (...args: A) => void) => (...args: A) => {
      try {
        fn(...args);
      } catch (error) {
        crash(error);
      }
    };

    const SIGNALS = ['SIGINT', 'SIGTERM', 'SIGHUP'] as const;
    function onSignal(signal: NodeJS.Signals) {
      if (signal === 'SIGINT') return cancel();
      work?.abort();
      close();
      // With our handler gone, the signal has its usual effect, unless the author handles it.
      if (process.listenerCount(signal) === 0) process.kill(process.pid, signal);
    }

    // ── searching ────────────────────────────────────────────────────────────
    const cache = new Map<string, readonly Item[]>();
    const requests = new Map<string, AbortController>();
    let slowTimer: NodeJS.Timeout | undefined;

    function stopSearches() {
      for (const request of requests.values()) request.abort();
      requests.clear();
    }

    /** Start the searches the state needs, and stop the ones it no longer does. */
    function sync() {
      let queries = wanted(state);
      for (let hit; (hit = queries.find((q) => cache.has(q))) !== undefined; queries = wanted(state)) {
        state = receive(state, hit, cache.get(hit)!);
      }
      for (const [q, request] of requests) {
        if (queries.includes(q)) continue;
        request.abort();
        requests.delete(q);
      }
      for (const q of queries) if (!requests.has(q)) void lookup(q);
      if (requests.size) {
        slowTimer ??= setTimeout(() => {
          if (requests.size) update({ ...state, slow: true });
        }, 150);
      } else {
        clearTimeout(slowTimer);
        slowTimer = undefined;
        if (state.slow) state = { ...state, slow: false };
      }
    }

    async function lookup(q: string) {
      const request = new AbortController();
      const { signal } = request;
      requests.set(q, request);
      const isDone = () => signal.aborted || closed;
      try {
        if (q && q === typed(state)) await sleep(120, undefined, { signal });
        const found = (await fieldOf(state).find!(q, { signal, answers: valuesOf(state) })).map(toItem);
        if (isDone()) return;
        requests.delete(q);
        cache.set(q, found);
        guard(() => update(receive(state, q, found)))();
      } catch (error) {
        if (isDone()) return;
        requests.delete(q);
        guard(() => update(receive(state, q, { error: messageOf(error) })))();
      }
    }

    // ── working ──────────────────────────────────────────────────────────────
    /** Do some work and show how it goes. Resolves to nothing if it failed, or if the prompt was closed meanwhile. */
    async function attempt(perform: (context: CountContext) => unknown): Promise<{ result: unknown } | undefined> {
      startWork(scene, Date.now());
      failure = undefined;
      const { signal } = (work = new AbortController());
      capture();
      draw();
      try {
        const result = await perform({
          signal,
          log: (message) => {
            const lines = linesOf(message);
            scene.log = [...scene.log, ...lines].slice(-200);
            scene.status = lines.at(-1) ?? scene.status;
          },
          progress: (fraction) => {
            scene.progress = Math.max(0, Math.min(1, fraction));
          },
          advance: (items = 1) => {
            scene.count += items;
            if (job.task?.total) scene.progress = Math.max(0, Math.min(1, scene.count / job.task.total));
          },
        });
        release();
        return closed ? undefined : { result };
      } catch (error) {
        if (closed) return undefined;
        release();
        failure = error;
        scene.failure = messageOf(error) || 'The work failed';
        update({ ...state, phase: 'failed' });
        return undefined;
      }
    }

    /** The whole sentence is confirmed. */
    async function run() {
      const answers = valuesOf(state);
      let result: unknown;
      scene.started = Date.now();
      if (job.work) {
        const outcome = await attempt((context) => job.work!(answers as never, context));
        if (closed) return;
        if (!outcome) {
          if (!job.task) return;
          close();
          return reject(failure);
        }
        result = outcome.result;
      }
      if (job.done === false) {
        leave('');
        return resolve({ answers, result });
      }
      const ending = typeof job.done === 'function' ? job.done(answers as never, result as never) : job.done;
      if (ending !== undefined && (job.task || typeof job.done === 'function' || isLine(ending))) scene.receipt = clean(ending);
      else scene.done = ending;
      scene.ended = Date.now();
      state = { ...state, phase: 'done' };
      for (scene.fold = style.motion && !job.task ? FOLD : 0; ; scene.fold--) {
        draw();
        if (scene.fold === 0) break;
        await sleep(25);
        if (closed) return;
      }
      if (style.motion && job.work && !job.task) await sleep(Math.max(0, scene.ended + 300 - Date.now()));
      if (closed) return;
      scene.final = true;
      draw();
      close();
      resolve({ answers, result });
    }

    /** The flow's code has returned. */
    function finish(result: unknown) {
      if (closed) return;
      const answers = valuesOf(state);
      state = { ...state, phase: 'done' };
      if (job.done) scene.receipt = clean(typeof job.done === 'function' ? job.done(answers as never, result as never) : job.done);
      scene.final = true;
      leave(job.done === false ? '' : view(state, stdout.columns, stdout.rows, scene).lines.join('\r\n'));
      resolve({ answers, result });
    }
    function abandon(error: unknown) {
      if (closed) return;
      const rows = finishedRows();
      leave(rows.slice(0, -2));
      reject(error);
    }

    // ── keys ─────────────────────────────────────────────────────────────────
    function update(next: State) {
      const prev = state;
      state = next;
      const now = Date.now();
      if (animate(scene, prev, next, now)) {
        stopSearches();
        cache.clear(); // results may depend on earlier answers
      }
      const { checking } = next;
      if (checking && checking !== prev.checking) {
        scene.checking = now;
        void checking.verdict.then((problem) => {
          if (!closed && state.checking === checking) guard(update)(settle(state, problem));
        });
      }
      sync(); // before drawing, so that results which are already here never show as stale
      const starts = next.phase === 'running' && prev.phase !== 'running';
      if (player && starts) {
        // The next question is usually here at once, and until then the screen stays as it is.
        clearTimeout(frame);
        frame = setTimeout(guard(draw), 100);
        return player.resume(prev.phase);
      }
      draw();
      if (starts) run().catch(crash);
    }

    let paste: string | undefined;
    function onKey(char: string | undefined, key: RawKey) {
      if (closed) return;
      if (key.ctrl && key.name === 'c') return cancel();
      if (key.name === 'paste-start') paste = '';
      else if (key.name === 'paste-end') {
        const text = clean(paste ?? '').trim();
        paste = undefined;
        if (text) update(press(state, { name: 'text', text }));
      } else if (paste !== undefined) paste += key.sequence ?? char ?? '';
      else {
        const k = toKey(char, key);
        if (k) update(press(state, k));
      }
    }

    // Keys are parsed from a private stream, so that no listener outlives the prompt on stdin, and so that
    // the terminal's reply about its background colour can be taken out first.
    const keys = new PassThrough();
    let held = '';
    function onData(data: Buffer | string) {
      let input = held + data.toString();
      held = '';
      input = input.replace(/\x1b\]11;rgb:([0-9a-f]+)\/([0-9a-f]+)\/([0-9a-f]+)(?:\x07|\x1b\\)/i, (_, r: string, g: string, b: string) => {
        const [red, green, blue] = [r, g, b].map((v) => parseInt(v, 16) / (16 ** v.length - 1));
        style.light = 0.3 * red! + 0.59 * green! + 0.11 * blue! > 0.5;
        view = createView(style);
        guard(draw)();
        return '';
      });
      const partial = input.lastIndexOf('\x1b]11;');
      if (partial >= 0 && input.length - partial < 40) {
        held = input.slice(partial);
        input = input.slice(0, partial);
      }
      if (input) keys.write(input);
    }
    const onResize = guard(draw);

    keys.on('keypress', guard(onKey));
    // A lone esc is told apart from an arrow key by a 40 ms pause. Node reads only this one property.
    emitKeypressEvents(keys, { escapeCodeTimeout: 40 } as unknown as Interface);
    const wasRaw = !!stdin.isRaw;
    process.on('exit', close);
    for (const signal of SIGNALS) process.on(signal, onSignal);
    if (stdin.isTTY) {
      stdin.setRawMode(true);
      stdin.on('data', onData);
      stdin.resume();
    }
    stdout.on('resize', onResize);
    write('\x1b[?2004h\x1b[6 q' + (style.depth > 1 && stdin.isTTY ? '\x1b]11;?\x07' : ''));
    if (player) {
      player.start().then(guard(finish), abandon);
      frame ??= setTimeout(guard(draw), 100);
    } else guard(update)(job.task ? { ...state, phase: 'running' } : state);
  });
}
