// Runs a flow: ordinary code that asks as it goes. No I/O in this file: each driver brings its own `Host`.
//
// Changing an earlier answer runs the code again from the top. Answers are remembered by key and finished
// steps by their result, so the replay passes silently through everything that is still valid.
import { clean } from './chars.ts';
import {
  confirm, date, dateRange, number, password, listOf, search, select, specOf, text,
  type Answers, type ConfirmOptions, type DateOptions, type DateRange, type Empty, type Field, type FieldInput, type Find, type ListOptions, type Maybe, type NumberOptions,
  type OptionInput, type PasswordOptions, type Spec, type TextOptions, type ValueOf,
} from './fields.ts';
import { flagName } from './flags.ts';
import type { WorkContext } from './job.ts';
import { check, parse, valueOf, type Answer } from './kinds.ts';
import { initial, open, refit, valuesOf, type Given, type List, type State } from './state.ts';

type Label = {
  /** What the row is called. The key by default. */
  label?: string;
};
type Picked<O, M> = Promise<M extends true ? ValueOf<O>[] : ValueOf<O>>;

/** What a flow asks with. Await each call before making the next one. */
export type FlowContext = {
  /** One of a list, or several with `multiple: true`. Choices can also be `{ value: 'how it reads' }`. */
  select<const O extends OptionInput, const M extends boolean = false>(
    key: string, choices: readonly O[], options?: ListOptions<ValueOf<O>, M> & Label): Picked<O, M>;
  select<const C extends { readonly [value: string]: string }>(
    key: string, choices: C, options?: ListOptions<keyof C & string, false> & Label): Promise<keyof C & string>;
  /** Results looked up while typing. */
  search<O extends OptionInput, const M extends boolean = false>(
    key: string, find: Find<O>, options?: ListOptions<ValueOf<O>, M> & Label): Picked<O, M>;
  confirm(key: string, label?: string, options?: ConfirmOptions & { yes?: string; no?: string }): Promise<boolean>;
  text(key: string, label?: string, options?: TextOptions): Promise<string>;
  number<const E extends Empty = undefined>(key: string, label?: string, options?: NumberOptions<E>): Promise<Maybe<number, E>>;
  password(key: string, label?: string, options?: PasswordOptions): Promise<string>;
  date<const E extends Empty = undefined>(key: string, label?: string, options?: DateOptions<string, E>): Promise<Maybe<string, E>>;
  dateRange<const E extends Empty = undefined>(key: string, label?: string, options?: DateOptions<DateRange, E>): Promise<Maybe<DateRange, E>>;
  /** Work with side effects. It runs once, after the answers so far are confirmed, and cannot be undone by going back. */
  step<R>(key: string, work: (context: WorkContext) => R | PromiseLike<R>, options?: StepOptions<R>): Promise<R>;
};
export type StepOptions<R> = Label & {
  /** The finished row, instead of the label. Words in braces are coloured. */
  done?: string | ((result: R) => string);
};

/** A question answered without asking, or why that was not possible. */
type Filled = { answer?: Answer | undefined; draft?: Answer | undefined; source?: string | undefined; problem?: string | undefined };
type Known = Filled & { kind: Spec['kind'] };
export type Step = { key: string; label: string; work: (context: WorkContext) => unknown };
export type Host = {
  state: State;
  /** Put a question or the review in front of the person. Call `resume` once the state is running again. */
  show: (next: State) => void;
  /** An answer known in advance, from a flag or a default. */
  fill: (f: Spec, label: string, answers: Answers) => Promise<Filled>;
  /** Run a step. Nothing means that it failed, and `resume` asks for another try. */
  attempt: (step: Step) => Promise<{ result: unknown } | undefined>;
  /** Results of steps that finished in an earlier process. */
  completed: Answers;
};

export async function fillFrom(f: Spec, given: Given, answers: Answers): Promise<Filled> {
  if (given.value === undefined) return { problem: given.problem };
  const parsed = parse(f, given.value, answers);
  const problem = 'problem' in parsed ? parsed.problem : await check(f, parsed.answer, answers);
  if (problem === undefined && 'answer' in parsed) return { answer: parsed.answer, source: given.source && clean(given.source) };
  return { problem: given.source ? `${given.source}: ${problem}` : problem };
}

async function replay(f: Spec, known: Filled, answers: Answers): Promise<Filled> {
  const { answer, draft, source } = known;
  if (answer === undefined) return { draft };
  const { kept, reason } = refit(f, answer, answers);
  const problem = reason ?? await check(f, kept, answers);
  return problem === undefined ? { answer: kept, source } : { draft: kept, problem };
}

export const emptyList = () => ({ texts: [], fields: [], review: true, list: { labels: [], steps: [] } });

/** One pass through the flow's code. */
type Run = {
  keys: { question: Set<string>; step: Set<string> };
  isBusy: boolean;
  reviewed: number;
};
type Work<R> = (context: WorkContext) => R | PromiseLike<R>;
type Finished = { result: unknown; text?: string | undefined; ms?: number | undefined };

/** Calls from an abandoned run never return, so its code simply stops there. */
const abandoned = new Promise<never>(() => {});

export class Player {
  #body: (f: FlowContext) => unknown;
  #host: Host;
  #run: Run | undefined;
  #memory = new Map<string, Known>();
  #finished = new Map<string, Finished>();
  /** What the code is waiting for: the answer to a field, or -1 for a review or another try. */
  #waiting = { field: -1, go: () => {} };
  #outcome: Promise<unknown>;
  #resolve!: (result: unknown) => void;
  #reject!: (error: unknown) => void;

  constructor(body: (f: FlowContext) => unknown, host: Host) {
    this.#body = body;
    this.#host = host;
    this.#outcome = new Promise((resolve, reject) => {
      this.#resolve = resolve;
      this.#reject = reject;
    });
  }

  start(): Promise<unknown> {
    void this.#begin();
    return this.#outcome;
  }

  /** The state is running again, coming from phase `from`. */
  resume(from: State['phase']) {
    const { flow, active, answers, drafts, sources } = this.#host.state;
    if (from !== 'ask' || active === this.#waiting.field) return this.#waiting.go();
    // An earlier answer changed: remember them all, and run the code again.
    flow.fields.forEach((f, i) => this.#memory.set(f.key, { kind: f.kind, answer: answers[i], draft: drafts[i], source: sources[i] }));
    void this.#begin();
  }

  async #begin() {
    const run: Run = { keys: { question: new Set(), step: new Set() }, isBusy: false, reviewed: 0 };
    this.#run = run;
    this.#host.state = { ...initial(emptyList()), phase: 'running', queue: this.#host.state.queue };
    try {
      const result = await this.#body(contextFor(
        (key, label, input) => this.#question(run, key, label, input),
        (key, work, options) => this.#step(run, key, work, options),
      ));
      if (run !== this.#run) return;
      if (run.isBusy) throw new TypeError('The flow ended before its last call was finished. Await every call in a flow');
      await this.#review(run);
      this.#run = undefined;
      this.#resolve(result);
    } catch (error) {
      if (run === this.#run) this.#reject(error);
    }
  }

  async #question(run: Run, key: string, label: string | undefined, input: FieldInput): Promise<never> {
    if (run !== this.#run) return abandoned;
    claim(run, 'question', key);
    const f = specOf(key, input);
    const name = clean(label ?? key);
    const filled = await this.#known(f, name);
    if (run !== this.#run) return abandoned;
    const i = this.#count();
    this.#host.state = withQuestion(this.#host.state, f, name, filled);
    if (filled.answer === undefined) await this.#wait(i, open(this.#host.state, i));
    run.isBusy = false;
    return valueOf(f, this.#host.state.answers[i]!) as never;
  }

  /** The answer from before the code ran again, or else one known in advance. */
  #known(f: Spec, name: string): Promise<Filled> {
    const answers = valuesOf(this.#host.state);
    const known = this.#memory.get(f.key);
    // The same key may ask something else on another branch.
    return known?.kind === f.kind ? replay(f, known, answers) : this.#host.fill(f, name, answers);
  }

  async #step<R>(run: Run, key: string, work: Work<R>, { label = key, done }: StepOptions<R> = {}): Promise<R> {
    if (run !== this.#run) return abandoned;
    claim(run, 'step', key);
    const name = clean(label);
    const { completed } = this.#host;
    if (!this.#finished.has(key)) {
      this.#finished.set(key, Object.hasOwn(completed, key) ? { result: completed[key] ?? undefined } : await this.#perform(run, { key, label: name, work }, done));
    }
    const { result, text, ms } = this.#finished.get(key)!;
    const at = this.#count();
    this.#setList({ steps: [...this.#host.state.flow.list!.steps, { at, label: name, text, ms }], current: undefined });
    this.#host.state = { ...this.#host.state, floor: at };
    run.reviewed = at;
    run.isBusy = false;
    return result as R;
  }

  /** Confirm the answers so far, then try the step until it succeeds. */
  async #perform<R>(run: Run, step: Step, done: StepOptions<R>['done']): Promise<Finished> {
    this.#setList({ current: { key: step.key, label: step.label } });
    await this.#review(run);
    for (;;) {
      const started = Date.now();
      const outcome = await this.#host.attempt(step);
      if (outcome) {
        const text = typeof done === 'function' ? done(outcome.result as R) : done;
        return { result: outcome.result, text: text && clean(text), ms: Date.now() - started };
      }
      await this.#wait(-1);
    }
  }

  async #review(run: Run) {
    if (this.#count() > run.reviewed) await this.#wait(-1, open(this.#host.state, this.#count()));
    run.reviewed = this.#count();
  }

  #wait(field: number, next?: State): Promise<void> {
    return new Promise((go) => {
      this.#waiting = { field, go };
      if (next) this.#host.show(next);
    });
  }

  #count = () => this.#host.state.flow.fields.length;

  #setList(change: Partial<List>) {
    const { state } = this.#host;
    this.#host.state = { ...state, flow: { ...state.flow, list: { ...state.flow.list!, ...change } } };
  }
}

/** Check that a call has its own key, and that the one before it was awaited. */
function claim(run: Run, what: 'question' | 'step', key: string) {
  if (run.isBusy) throw new TypeError(`"${key}" was asked before the call above it was finished. Await every call in a flow`);
  const name = flagName(key);
  if (run.keys[what].has(name)) throw new TypeError(`The flow has two ${what}s called "${key}". Each needs its own key`);
  run.keys[what].add(name);
  run.isBusy = true;
}

function withQuestion(s: State, f: Spec, label: string, { answer, draft, source, problem }: Filled): State {
  const list = s.flow.list!;
  return {
    ...s,
    flow: { ...s.flow, fields: [...s.flow.fields, f], list: { ...list, labels: [...list.labels, label] } },
    answers: [...s.answers, answer],
    drafts: [...s.drafts, draft],
    sources: [...s.sources, source],
    problems: [...s.problems, problem],
    verdicts: [...s.verdicts, undefined],
  };
}

type Ask = (key: string, label: string | undefined, input: Field) => Promise<never>;
/** The functions a flow asks with. Each builds a field, and asks for it. */
const contextFor = (ask: Ask, step: FlowContext['step']): FlowContext => ({
  select: (key: string, choices: Parameters<typeof listOf>[0], options: Label = {}) => ask(key, options.label, select(listOf(choices), options as object)),
  search: (key, find, options) => ask(key, options?.label, search(find, options)),
  confirm: (key, label, { yes = 'yes', no = 'no', ...options } = {}) => ask(key, label, confirm(yes, no, options)),
  text: (key, label, options) => ask(key, label, text(options)),
  number: (key, label, options) => ask(key, label, number(options)),
  password: (key, label, options) => ask(key, label, password(options)),
  date: (key, label, options) => ask(key, label, date(options)),
  dateRange: (key, label, options) => ask(key, label, dateRange(options)),
  step,
});
