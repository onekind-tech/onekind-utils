// The field constructors and the types that let answers be inferred from them.
import { fromISO, today } from './dates.ts';

export type Value = string | number | boolean;
export type Answers = Record<string, unknown>;

/** An option as an author writes it. `label` is how it reads inside the sentence. */
export type Option<V extends Value = Value> = { value: V; label?: string; hint?: string; disabled?: boolean };
export type OptionInput = Value | Option;
export type ValueOf<O> = O extends { value: infer V } ? V : O;

export type Find<O> = (query: string, context: { signal: AbortSignal; answers: Answers }) => Promise<readonly O[]> | readonly O[];

export type Spec = {
  key: string;
  kind: 'text' | 'number' | 'password' | 'select' | 'search' | 'confirm' | 'date' | 'dateRange';
  multiple?: boolean | undefined;
  options?: readonly OptionInput[] | ((answers: Answers) => readonly OptionInput[]) | undefined;
  find?: Find<OptionInput> | undefined;
  placeholder?: string | undefined;
  hint?: string | undefined;
  empty?: string | undefined;
  default?: unknown;
  source?: string | undefined;
  by?: 'human' | undefined;
  env?: string | undefined;
  validate?: ((value: never, answers: Answers) => Verdict | PromiseLike<Verdict>) | undefined;
  /** For dates: today and the limits, as day numbers. */
  days?: { now: number; min?: number | undefined; max?: number | undefined };
  /** For numbers. */
  bounds?: { min?: number | undefined; max?: number | undefined; step: number };
};
/** A short reason to reject a value, or nothing to accept it. */
type Verdict = string | undefined | void;

/** Marks a field, so that it cannot be mistaken for a `{ value: label }` list of choices. */
const FIELD: unique symbol = Symbol('field');
type Settings = Omit<Spec, 'key'>;
/** A word in the sentence whose answer has type `V`. */
export type Field<V = unknown> = Settings & { readonly [FIELD]: V };
const field = <V>(settings: Settings) => ({ ...settings, [FIELD]: undefined }) as Field<V>;

/** What can fill a word: a field, a list of choices, or choices as `{ value: 'how it reads' }`. */
export type FieldInput = Field | readonly OptionInput[] | { readonly [value: string]: string };

type AnswerOf<I> = I extends { readonly [FIELD]: infer V } ? V : I extends readonly (infer O)[] ? ValueOf<O> : keyof I & string;
/** The answers object for a set of fields. */
export type AnswersOf<F> = { -readonly [K in keyof F]: AnswerOf<F[K]> } & {};

/** The words in braces: `'a {b} and {c}'` gives `'b' | 'c'`. */
type WordsIn<S extends string> = S extends `${string}{${infer K}}${infer Rest}` ? K | WordsIn<Rest> : never;
/** Every word needs a field and every field a word. Sentences only known at run time are checked then. */
export type Matching<S extends string, F> = string extends S
  ? unknown
  : { readonly [K in WordsIn<S>]: FieldInput } & { readonly [K in Exclude<keyof F, WordsIn<S>>]: never };

type Choices = readonly OptionInput[] | { readonly [value: string]: string };
export const listOf = (choices: Choices) =>
  (Array.isArray(choices) ? choices as readonly OptionInput[] : Object.entries(choices).map(([value, label]) => ({ value, label: String(label) })));

export function specOf(key: string, input: FieldInput): Spec {
  if (FIELD in input) return { ...(input as Field), key };
  return { key, kind: 'select', options: listOf(input as Choices) };
}

type Common<V> = {
  /** Fills the field in advance. It can still be edited in the review. */
  default?: V | undefined;
  /** Where the default came from, such as `found tsconfig.json`. */
  source?: string | undefined;
  /** Agents must leave this to a person. A guardrail against mistakes, not a security boundary. */
  by?: 'human' | undefined;
  /** Runs on enter. Return, or resolve to, a short reason to reject the value. */
  validate?: ((value: V, answers: Answers) => Verdict | PromiseLike<Verdict>) | undefined;
};
export type TextOptions = Common<string> & {
  placeholder?: string;
  /** A short rule or explanation, shown under the field. */
  hint?: string;
  /** Allows an empty answer, and says how it reads: `no description`. */
  empty?: string;
};
export type ListOptions<V, M extends boolean> = Common<NoInfer<M extends true ? V[] : V>> & {
  /** Allow several answers. */
  multiple?: M;
  placeholder?: string;
  /** How an empty multiple selection reads: `no packages`. For a single choice, add one such as `none` instead. */
  empty?: M extends true ? string : never;
};

export function text(options: TextOptions = {}): Field<string> {
  return field({ ...options, kind: 'text' });
}

/** `empty` makes the answer optional. */
type Optional<E> = {
  /** Allows no answer, which gives `undefined`, and says how that reads: `whenever`. */
  empty?: E;
};
/** The answer of a field with `empty: E`. */
export type Maybe<V, E> = E extends string ? V | undefined : V;
/** The type of `empty`, when it is set. */
export type Empty = string | undefined;

export type NumberOptions<E extends Empty = Empty> = Common<number> & Optional<E> & Pick<TextOptions, 'placeholder' | 'hint'> & {
  /** The lowest and highest number allowed. Shown under the field, unless there is a `hint`. */
  min?: number;
  max?: number;
  /** How far `↑` and `↓` go, 1 by default. Only whole numbers are accepted, unless this is a fraction such as 0.1. */
  step?: number;
};
/** The numbers allowed, in words. */
export const span = ({ min, max }: { min?: number | undefined; max?: number | undefined }) =>
  (max === undefined ? min === undefined ? undefined : `${min} or more` : min === undefined ? `${max} or less` : `${min} to ${max}`);

export function number<const E extends Empty = undefined>({ min, max, step = 1, ...options }: NumberOptions<E> = {}): Field<Maybe<number, E>> {
  return field({ hint: span({ min, max }), ...options, kind: 'number', bounds: { min, max, step } });
}

export type PasswordOptions = Omit<TextOptions, 'default' | 'source' | 'empty' | 'by'> & {
  /** An environment variable to read it from, such as `NPM_TOKEN`. If that is set, nobody is asked. */
  env?: string;
};
/** Never shown, never logged, never read from a flag, and always left to a person or the environment. */
export function password(options: PasswordOptions = {}): Field<string> {
  return field({ ...options, kind: 'password' });
}

/** Pick from a known list. Choices may depend on earlier answers: `(answers) => [...]`. */
export function select<const O extends OptionInput, const M extends boolean = false>(
  choices: readonly O[] | ((answers: Answers) => readonly O[]),
  options: ListOptions<ValueOf<O>, M> = {},
): Field<M extends true ? ValueOf<O>[] : ValueOf<O>> {
  return field({ ...options, kind: 'select', options: choices });
}

/** Pick from results looked up as the person types. Pass `signal` on, so that stale lookups stop. */
export function search<O extends OptionInput, const M extends boolean = false>(
  find: Find<O>,
  options: ListOptions<ValueOf<O>, M> = {},
): Field<M extends true ? ValueOf<O>[] : ValueOf<O>> {
  return field({ ...options, kind: 'search', find });
}

export type ConfirmOptions = Common<boolean>;
/** A yes/no choice, written as it reads: `confirm('with git', 'without git')`. */
export function confirm(yes: string, no: string, options: ConfirmOptions = {}): Field<boolean> {
  return field({ ...options, kind: 'confirm', options: [{ value: true, label: yes }, { value: false, label: no }] });
}

export type DateOptions<V, E extends Empty = Empty> = Common<V> & Optional<E> & {
  /** The earliest and latest day allowed, as `2026-12-25`. */
  min?: string;
  max?: string;
};
/** Both days are included. */
export type DateRange = { from: string; to: string };

function limits({ min, max }: { min?: string; max?: string }) {
  const read = (name: string, value: string | undefined) => {
    const day = value === undefined ? undefined : fromISO(value);
    if (value !== undefined && day === undefined) throw new TypeError(`${name} must be a date like 2026-12-25, but got "${value}"`);
    return day;
  };
  return { now: today(), min: read('min', min), max: read('max', max) };
}

/** One day, answered as `2026-12-25`. People can type it their way: `tomorrow`, `next fri`, `3 mar`. */
export function date<const E extends Empty = undefined>(options: DateOptions<string, E> = {}): Field<Maybe<string, E>> {
  return field({ ...options, kind: 'date', days: limits(options) });
}

/** A span of days, for filters: `the last 7 days`, `this month`, `3 to 12 dec`. */
export function dateRange<const E extends Empty = undefined>(options: DateOptions<DateRange, E> = {}): Field<Maybe<DateRange, E>> {
  return field({ ...options, kind: 'dateRange', days: limits(options) });
}
