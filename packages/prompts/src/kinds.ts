// How each kind of field behaves. To add a kind, add it to `Spec`, and the compiler asks for its rules here.
import { clean, messageOf } from './chars.ts';
import { isDate, suggest } from './dates.ts';
import { span, type Answers, type Option, type Spec, type Value } from './fields.ts';

export type Item = { value: Value; label: string; hint: string; disabled: boolean; pending?: boolean };
/** Text for a typed field, and otherwise what was picked. An optional date without an answer is `''`. */
export type Answer = string | Item[];
type Parsed = { answer: Answer } | { problem: string };

type Kind = {
  /** Turn a value from code, a flag or JSON into an answer, or say why it cannot be one. */
  parse: (f: Spec, value: unknown, answers: Answers) => Parsed;
  /** The value an author receives. */
  valueOf: (f: Spec, answer: Answer) => unknown;
  /** For a field that takes any text: what was typed, as an answer. */
  tidy?: (text: string) => string;
  /** Why an answer breaks the field's own rules. The author's `validate` comes after it. */
  check?: (f: Spec, answer: Answer) => string | undefined;
  /** For a typed field: what up and down make of the text. */
  nudge?: (f: Spec, text: string, by: 1 | -1) => string;
  /** What to type: in plain mode, and when nothing matches. */
  example?: string;
  tip?: string;
  /** How agents write it. */
  format?: unknown;
};

const trim = (text: string) => text.trim();
const itself = (_: Spec, answer: Answer) => answer;
const firstValue = (answer: Answer) => (answer as Item[])[0]?.value;

const parseText = (f: Spec, value: unknown): Parsed => (typeof value === 'string' ? { answer: tidy(f, value) } : { problem: 'needs text' });

// With an exponent, because that is how JavaScript writes numbers such as 1e-7.
const isNumeric = (text: string) => /^[+-]?(\d+\.?\d*|\.\d+)(e[+-]?\d+)?$/i.test(text);
/** `007` is 7. */
function tidyNumber(text: string): string {
  const word = text.trim();
  return isNumeric(word) ? String(Number(word)) : word;
}
function checkNumber(f: Spec, answer: Answer): string | undefined {
  const { min = -Infinity, max = Infinity, step } = f.bounds!;
  const n = Number(answer);
  if (!isNumeric(answer as string)) return 'use a number';
  if (Number.isInteger(step) && !Number.isSafeInteger(n)) return 'use a whole number';
  return n < min || n > max ? `use ${span(f.bounds!)}` : undefined;
}
/** From nothing, up and down start at the allowed number nearest to 0. */
function nudgeNumber(f: Spec, typed: string, by: 1 | -1): string {
  const { min = -Infinity, max = Infinity, step } = f.bounds!;
  const text = typed.trim();
  if (text && !isNumeric(text)) return typed;
  // Rounded, because 0.1 + 0.2 is not quite 0.3.
  const n = text ? Number((Number(text) + by * step).toPrecision(15)) : 0;
  return String(Math.max(min, Math.min(max, n)));
}

const parseDays = (what: string) => (f: Spec, value: unknown): Parsed => {
  const { from, to } = (typeof value === 'object' && value ? value : {}) as { from?: unknown; to?: unknown };
  const text = from && to ? `${from}..${to}` : String(value);
  const item = text.trim() ? suggest(f, text)[0] : undefined;
  if (!item) return { problem: `“${clean(text)}” is not a ${what}` };
  return item.disabled ? { problem: `${item.label} is not available` } : { answer: [item] };
};
function rangeOf(_: Spec, answer: Answer) {
  const value = firstValue(answer);
  if (value === undefined) return undefined;
  const [from, to] = String(value).split('/');
  return { from, to };
}

const listed = (f: Spec, value: unknown): unknown[] => (f.multiple && Array.isArray(value) ? value : [value]);
const picked = (f: Spec, answer: Answer) => (f.multiple ? (answer as Item[]).map((i) => i.value) : firstValue(answer));
function parseChoice(f: Spec, value: unknown, answers: Answers): Parsed {
  const options = optionsOf(f, answers);
  const answer: Item[] = [];
  for (const v of listed(f, value)) {
    const item = matching(options, v);
    if (!item) return { problem: `“${clean(String(v))}” is not one of ${options.filter((o) => !o.disabled).map((o) => o.label).join(', ')}` };
    if (item.disabled) return { problem: `${item.label} is not available` };
    if (!answer.includes(item)) answer.push(item);
  }
  return { answer };
}
/** Taken as given, because checking it would need a request. */
function parseFound(f: Spec, value: unknown): Parsed {
  const values = listed(f, value);
  return values.some((v) => typeof v === 'object' || v === undefined) ? { problem: 'needs a value' } : { answer: values.map((v) => toItem(v as Value)) };
}

export const KINDS: Record<Spec['kind'], Kind> = {
  text: { parse: parseText, valueOf: itself, tidy: trim },
  // Only a password keeps its spaces.
  password: { parse: parseText, valueOf: itself, tidy: (text) => text },
  number: {
    parse: (_, value) => (typeof value === 'number' || typeof value === 'string' ? { answer: tidyNumber(String(value)) } : { problem: 'needs a number' }),
    valueOf: (_, answer) => (answer === '' ? undefined : Number(answer)),
    tidy: tidyNumber, check: checkNumber, nudge: nudgeNumber,
  },
  select: { parse: parseChoice, valueOf: picked },
  confirm: { parse: parseChoice, valueOf: picked },
  search: { parse: parseFound, valueOf: picked },
  date: {
    parse: parseDays('date'), valueOf: picked, format: 'YYYY-MM-DD',
    example: 'tomorrow, or 2026-12-25', tip: 'try 3 mar, next fri or 2027-03-03',
  },
  dateRange: {
    parse: parseDays('range of dates'), valueOf: rangeOf, format: { from: 'YYYY-MM-DD', to: 'YYYY-MM-DD' },
    example: 'last 7 days, or 2026-12-01 to 2026-12-25', tip: 'try last 14 days, or 3 mar to 9 mar',
  },
};

/** Fields that take any text. */
export const isText = (f: Spec) => !!KINDS[f.kind].tidy;
/** Fields with something to type: everything except a plain single choice. */
export const isTyping = (f: Spec) => isText(f) || f.kind === 'search' || isDate(f) || !!f.multiple;
/** Fields that `empty` lets people skip. */
export const isOptional = (f: Spec) => f.empty !== undefined && (isText(f) || isDate(f));

export const tidy = (f: Spec, text: string) => KINDS[f.kind].tidy!(text);
export const valueOf = (f: Spec, answer: Answer) => KINDS[f.kind].valueOf(f, answer);
export const parse = (f: Spec, value: unknown, answers: Answers): Parsed =>
  (isOptional(f) && (value === null || value === '') ? { answer: '' } : KINDS[f.kind].parse(f, value, answers));

/** Why an answer is not acceptable, if it is not. A promise when the author's validation is asynchronous. */
export function check(f: Spec, answer: Answer, answers: Answers): string | undefined | Promise<string | undefined> {
  if (answer === '' && f.empty === undefined) return 'needs an answer';
  if (answer === '') return undefined;
  const wrong = KINDS[f.kind].check?.(f, answer);
  if (wrong) return wrong;
  const verdict = f.validate?.(valueOf(f, answer) as never, answers);
  if (!verdict) return undefined;
  if (typeof verdict === 'string') return clean(verdict);
  // A check that itself fails, such as a lost connection, is a reason to try again and not a crash.
  return Promise.resolve(verdict).then((v) => (v ? clean(v) : undefined), (e) => `could not check this: ${messageOf(e)}`);
}

// ── options ──────────────────────────────────────────────────────────────────
export function toItem(option: Value | Option): Item {
  const o: Option = typeof option === 'object' ? option : { value: option };
  return { value: o.value, label: clean(o.label ?? String(o.value)), hint: clean(o.hint ?? ''), disabled: !!o.disabled };
}

/** The option that a value from outside means: the same one, or else its value or label in any case. */
export function matching(options: Item[], value: unknown): Item | undefined {
  const loose = String(value).toLowerCase();
  return options.find((o) => o.value === value)
    ?? options.find((o) => String(o.value).toLowerCase() === loose || o.label.toLowerCase() === loose);
}

export function optionsOf(f: Spec, answers: Answers): Item[] {
  if (isDate(f)) return suggest(f, '');
  return (typeof f.options === 'function' ? f.options(answers) : f.options ?? []).map(toItem);
}
