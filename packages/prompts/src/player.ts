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

export function createPlayer(body: (f: FlowContext) => unknown, host: Host) {
  const memory = new Map<string, Known>();
  const finished = new Map<string, { result: unknown; text?: string | undefined; ms?: number | undefined }>();
  let run = 0;
  /** What the code is waiting for: the answer to a field, or -1 for a review or another try. */
  let waiting = { field: -1, go: () => {} };
  let resolve: (result: unknown) => void;
  let reject: (error: unknown) => void;
  const outcome = new Promise<unknown>((yes, no) => {
    resolve = yes;
    reject = no;
  });

  function begin() {
    const id = ++run;
    /** Calls from an abandoned run never return, so its code simply stops there. */
    const abandoned = new Promise<never>(() => {});
    const keys = { question: new Set<string>(), step: new Set<string>() };
    let busy = false;
    let reviewed = 0;
    host.state = { ...initial(emptyList()), phase: 'running', queue: host.state.queue };

    const count = () => host.state.flow.fields.length;
    const setList = (change: Partial<List>) => {
      const { flow } = host.state;
      host.state = { ...host.state, flow: { ...flow, list: { ...flow.list!, ...change } } };
    };
    const wait = (field: number, next?: State) => new Promise<void>((go) => {
      waiting = { field, go };
      if (next) host.show(next);
    });
    const review = async () => {
      if (count() > reviewed) await wait(-1, open(host.state, count()));
      reviewed = count();
    };
    function claim(what: 'question' | 'step', key: string) {
      if (busy) throw new TypeError(`"${key}" was asked before the call above it was finished. Await every call in a flow`);
      const name = flagName(key);
      if (keys[what].has(name)) throw new TypeError(`The flow has two ${what}s called "${key}". Each needs its own key`);
      keys[what].add(name);
      busy = true;
    }

    async function question(key: string, label: string | undefined, input: FieldInput): Promise<never> {
      if (id !== run) return abandoned;
      claim('question', key);
      const f = specOf(key, input);
      const name = clean(label ?? key);
      const known = memory.get(key);
      // The same key may ask something else on another branch.
      const fits = known?.kind === f.kind;
      const filled = fits ? await replay(f, known, valuesOf(host.state)) : await host.fill(f, name, valuesOf(host.state));
      if (id !== run) return abandoned;
      const i = count();
      const s = host.state;
      host.state = {
        ...s, flow: { ...s.flow, fields: [...s.flow.fields, f], list: { ...s.flow.list!, labels: [...s.flow.list!.labels, name] } },
        answers: [...s.answers, filled.answer], drafts: [...s.drafts, filled.draft], sources: [...s.sources, filled.source],
        problems: [...s.problems, filled.problem], verdicts: [...s.verdicts, undefined],
      };
      if (filled.answer === undefined) await wait(i, open(host.state, i));
      busy = false;
      return valueOf(f, host.state.answers[i]!) as never;
    }

    async function step<R>(key: string, work: (context: WorkContext) => R | PromiseLike<R>, { label = key, done }: StepOptions<R> = {}): Promise<R> {
      if (id !== run) return abandoned;
      claim('step', key);
      const name = clean(label);
      if (!finished.has(key) && Object.hasOwn(host.completed, key)) finished.set(key, { result: host.completed[key] ?? undefined });
      if (!finished.has(key)) {
        setList({ current: { key, label: name } });
        await review();
        for (;;) {
          const started = Date.now();
          const outcome = await host.attempt({ key, label: name, work });
          if (outcome) {
            const result = outcome.result as R;
            const text = typeof done === 'function' ? done(result) : done;
            finished.set(key, { result, text: text && clean(text), ms: Date.now() - started });
            break;
          }
          await wait(-1);
        }
      }
      const { result, text, ms } = finished.get(key)!;
      setList({ steps: [...host.state.flow.list!.steps, { at: count(), label: name, text, ms }], current: undefined });
      host.state = { ...host.state, floor: count() };
      reviewed = count();
      busy = false;
      return result as R;
    }

    const labelled = (key: string, input: Field, options: Label = {}) => question(key, options.label, input);
    const f: FlowContext = {
      select: (key: string, choices: Parameters<typeof listOf>[0], options: Label = {}) => labelled(key, select(listOf(choices), options as object), options),
      search: (key, find, options) => labelled(key, search(find, options), options),
      confirm: (key, label, { yes = 'yes', no = 'no', ...options } = {}) => question(key, label, confirm(yes, no, options)),
      text: (key, label, options) => question(key, label, text(options)),
      number: (key, label, options) => question(key, label, number(options)),
      password: (key, label, options) => question(key, label, password(options)),
      date: (key, label, options) => question(key, label, date(options)),
      dateRange: (key, label, options) => question(key, label, dateRange(options)),
      step,
    };

    (async () => {
      const result = await body(f);
      if (id !== run) return;
      if (busy) throw new TypeError('The flow ended before its last call was finished. Await every call in a flow');
      await review();
      run++;
      resolve(result);
    })().catch((error: unknown) => {
      if (id === run) reject(error);
    });
  }

  return {
    start() {
      begin();
      return outcome;
    },
    /** The state is running again, coming from phase `from`. */
    resume(from: State['phase']) {
      const s = host.state;
      if (from !== 'ask' || s.active === waiting.field) return waiting.go();
      s.flow.fields.forEach((f, i) => memory.set(f.key, { kind: f.kind, answer: s.answers[i], draft: s.drafts[i], source: s.sources[i] }));
      begin();
    },
  };
}
