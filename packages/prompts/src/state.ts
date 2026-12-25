// What the wizard knows and how keys change it. No I/O in this file: both drivers build on it.
import { clean, split } from './chars.ts';
import { isDate, restingAt, suggest } from './dates.ts';
import type { Answers, Option, Spec, Value } from './fields.ts';
import { check, isText, isTyping, KINDS, optionsOf, parse, tidy, toItem, valueOf, type Answer, type Item } from './kinds.ts';

/** `texts[i]` comes before `fields[i]`; the last text closes the sentence. */
export type Flow = { texts: string[]; fields: Spec[]; review: boolean; list?: List | undefined };
/** For `flow`: questions as rows, discovered one by one. `fields` holds those reached so far. */
export type List = {
  labels: string[];
  /** Finished steps. `at` is the number of questions before it, `text` replaces the label. */
  steps: { at: number; label: string; text?: string | undefined; ms?: number | undefined }[];
  /** The step that is running, or that starts after the review. */
  current?: { key: string; label: string } | undefined;
};

export type Key = { name: string; text?: string };

/** A value known before the first question, from an author's default or a flag. */
export type Given = { value?: unknown; source?: string | undefined; problem?: string };

type Editing = {
  /** Position in `candidates` of the item in the slot. -1 is an empty slot. */
  at: number;
  /** What is being typed, split at the text cursor. */
  before: string;
  after: string;
  picks: Item[];
  results: Item[];
  /** The query that `results` (or `error`) belongs to. */
  resultsFor: string | null;
  error: string | undefined;
  slow: boolean;
  /** Enter, and keys after it, waiting for a search to finish. */
  queue: Key[];
  /** An answer waiting for its author's asynchronous validation. The driver awaits it and calls `settle`. */
  checking: { field: number; answer: Answer; verdict: PromiseLike<string | undefined> } | undefined;
  /** Why the field cannot be accepted, or why the person was brought back to it. */
  problem: string | undefined;
};

export type State = Editing & {
  flow: Flow;
  phase: 'ask' | 'review' | 'running' | 'failed' | 'done';
  active: number;
  /** The first field that can still be edited. Fields before a finished step are locked. */
  floor: number;
  /** Tab: show more options, whole lists, or the log. */
  expanded: boolean;
  answers: (Answer | undefined)[];
  /** Unfinished input, kept when the person leaves a field without accepting it. */
  drafts: (Answer | undefined)[];
  sources: (string | undefined)[];
  problems: (string | undefined)[];
  /** Asynchronous validations of answers filled in advance. The review waits for them before going on. */
  verdicts: (Promise<string | undefined> | undefined)[];
};

const blank: Editing = {
  at: -1, before: '', after: '', picks: [], results: [], resultsFor: null,
  error: undefined, slow: false, queue: [], checking: undefined, problem: undefined,
};

export function valuesOf(s: Pick<State, 'flow' | 'answers'>): Answers {
  const out: Answers = {};
  s.flow.fields.forEach((f, i) => {
    if (s.answers[i] !== undefined) out[f.key] = valueOf(f, s.answers[i]!);
  });
  return out;
}

export function join(words: string[], whole = false): string {
  if (words.length > 3 && !whole) return `${words[0]}, ${words[1]} and ${words.length - 2} more`;
  if (words.length < 2) return words[0] ?? '';
  return `${words.slice(0, -1).join(', ')} and ${words.at(-1)}`;
}

/** How an answered field reads in the sentence. A password is only ever a mask of fixed length. */
export function wordFor(s: Pick<State, 'flow' | 'answers'>, i: number, whole = false): string {
  const f = s.flow.fields[i]!;
  const answer = s.answers[i];
  if (f.kind === 'password') return '••••••••';
  if (typeof answer === 'string') return clean(answer) || f.empty || '';
  return join((answer ?? []).map((a) => a.label), whole) || (f.empty ?? 'none');
}

/** The sentence as plain words, up to the first unanswered one. */
export function describe(s: Pick<State, 'flow' | 'answers'>, first: string | undefined, more: string, secret: string): string {
  const { texts, fields } = s.flow;
  let out = texts[0]!;
  if (first !== undefined) out = out ? out.replace(/^\S+/, () => first) : `${first} `;
  for (const [i, f] of fields.entries()) {
    if (i) out += texts[i]!;
    if (s.answers[i] === undefined) return out + more;
    out += f.kind === 'password' ? secret : wordFor(s, i);
  }
  return out + texts.at(-1)!;
}

/** Split text into plain parts and words in braces: `{key}` reads as that answer, anything else as itself. */
export function fill(s: Pick<State, 'flow' | 'answers'>, template: string): { text: string; isWord: boolean }[] {
  return template.split(/\{([^{}]*)\}/).map((text, n) => {
    const field = n % 2 ? s.flow.fields.findIndex((f) => f.key === text) : -1;
    return { text: field < 0 ? text : wordFor(s, field), isWord: n % 2 === 1 };
  });
}
/** Whether an ending is a whole line, and not just a new first word such as `Created`. */
export const isLine = (ending: string) => /\{[^{}]*\}/.test(ending);

export const fieldOf = (s: State) => s.flow.fields[s.active]!;
export const typed = (s: State) => s.before + s.after;
export const isStale = (s: State) => fieldOf(s).kind === 'search' && s.resultsFor !== typed(s);
/** What can go in the slot. Picked items live in the sentence instead. */
export const candidates = (s: State): Item[] =>
  s.picks.length ? s.results.filter((r) => !s.picks.some((p) => p.value === r.value)) : s.results;
export const slot = (s: State): Item | undefined => candidates(s)[s.at];
/** Typed text that leads nowhere. Enter refuses it, so that typing never vanishes silently. */
export const isDeadEnd = (s: State) => !isText(fieldOf(s)) && typed(s) !== '' && !isStale(s) && !slot(s);
/** Where enter leads: the next unanswered field, or the number of fields for the review. */
export function nextField(s: State): number {
  const i = s.answers.findIndex((a, f) => a === undefined && f !== s.active);
  return i < 0 ? s.flow.fields.length : i;
}

const put = <T>(list: T[], i: number, value: T) => list.map((x, j) => (j === i ? value : x));
const firstEnabled = (items: Item[]) => items.findIndex((i) => !i.disabled);
/** Dates for some typed text. With none, an optional field also offers no date, right above the chosen day or today. */
function datesFor(f: Spec, q: string, chosen?: string) {
  const results = suggest(f, q, chosen);
  if (q) return { results, at: firstEnabled(results) };
  const current = results.findIndex((o) => o.value === chosen && !o.disabled);
  const at = current < 0 ? restingAt(f, results) : current;
  if (f.empty === undefined) return { results, at };
  results.splice(Math.max(0, at), 0, { value: '', label: clean(f.empty), hint: '', disabled: false });
  return { results, at: current < 0 ? Math.max(0, at) : at + 1 };
}

export function initial(flow: Flow, given: Given[] = []): State {
  const none = flow.fields.map(() => undefined);
  const s: State = { ...blank, flow, phase: 'ask', active: 0, floor: 0, expanded: false, answers: [...none], drafts: [...none], sources: [...none], problems: [...none], verdicts: [...none] };
  flow.fields.forEach((f, i) => {
    const g = given[i] ?? {};
    s.problems[i] = g.problem;
    if (g.value === undefined) return;
    const answers = valuesOf(s);
    const parsed = parse(f, g.value, answers);
    const verdict = 'problem' in parsed ? parsed.problem : check(f, parsed.answer, answers);
    if (typeof verdict === 'object') s.verdicts[i] = verdict;
    if (typeof verdict === 'string' || 'problem' in parsed) s.problems[i] = g.source ? `${g.source}: ${verdict}` : String(verdict);
    else {
      s.answers[i] = parsed.answer;
      s.sources[i] = g.source && clean(g.source);
    }
  });
  const first = s.answers.indexOf(undefined);
  return open(s, first < 0 ? flow.fields.length : first);
}

export function open(s: State, i: number): State {
  if (i >= s.flow.fields.length) return { ...s, ...blank, phase: 'review' };
  const f = s.flow.fields[i]!;
  const next: State = { ...s, ...blank, phase: 'ask', active: i, problem: s.problems[i], problems: put(s.problems, i, undefined) };
  const base = s.answers[i] ?? s.drafts[i];
  if (isText(f)) return { ...next, before: typeof base === 'string' ? base : '' };
  if (f.multiple && Array.isArray(base)) next.picks = base;
  if (f.kind === 'search') return next;
  const chosen = Array.isArray(base) ? base[0]?.value : undefined;
  if (isDate(f)) return { ...next, ...datesFor(f, '', chosen as string | undefined) };
  next.results = optionsOf(f, valuesOf(s));
  if (f.multiple) return next;
  const current = next.results.findIndex((o) => o.value === chosen && !o.disabled);
  return { ...next, at: current >= 0 ? current : firstEnabled(next.results) };
}

function back(s: State): State {
  if (s.phase !== 'ask') return s.flow.fields.length > s.floor ? open(s, s.flow.fields.length - 1) : s;
  if (s.active <= s.floor) return s.floor ? { ...s, problem: 'finished steps cannot be undone' } : s;
  const f = fieldOf(s);
  let { answers, drafts } = s;
  if (f.multiple) {
    // Adding and removing words are deliberate steps, so they stay.
    const picks = s.picks.filter((p) => !p.pending);
    if (answers[s.active] && !check(f, picks, valuesOf(s))) answers = put(answers, s.active, picks);
    else drafts = put(drafts, s.active, picks);
  } else if (isText(f)) drafts = put(drafts, s.active, typed(s));
  return open({ ...s, answers, drafts }, s.active - 1);
}

/** Validate an answer, then record it. */
export function commit(s: State, i: number, answer: Answer): State {
  const verdict = check(s.flow.fields[i]!, answer, valuesOf(s));
  if (typeof verdict === 'object') return { ...s, problem: undefined, checking: { field: i, answer, verdict } };
  return verdict ? { ...s, problem: verdict } : record(s, i, answer);
}

/** The outcome of `checking`. */
export function settle(s: State, problem: string | undefined): State {
  const { field, answer } = s.checking!;
  const next: State = { ...s, checking: undefined, queue: [] };
  if (s.phase === 'review') {
    next.verdicts = put(s.verdicts, field, undefined);
    return problem ? open(reject(next, field, answer, problem), field) : confirm(next);
  }
  return problem ? { ...next, problem } : s.queue.reduce(press, record(next, field, answer));
}

/** Leave the review, once every answer has been validated. */
function confirm(s: State): State {
  const field = s.verdicts.findIndex((v) => v);
  if (field < 0) return { ...s, phase: 'running' };
  return { ...s, checking: { field, answer: s.answers[field]!, verdict: s.verdicts[field]! } };
}

/** Clear an answer that is no longer acceptable, keeping what can be kept as a draft. */
const reject = (s: State, i: number, kept: Answer, reason: string): State => ({
  ...s, answers: put(s.answers, i, undefined), drafts: put(s.drafts, i, kept),
  sources: put(s.sources, i, undefined), problems: put(s.problems, i, reason), verdicts: put(s.verdicts, i, undefined),
});

/** What is left of an answer after its choices changed, and why some of it is gone. */
export function refit(f: Spec, answer: Answer, answers: Answers): { kept: Answer; reason?: string } {
  if (typeof answer === 'string' || (f.kind !== 'select' && f.kind !== 'confirm')) return { kept: answer };
  const allowed = optionsOf(f, answers).filter((o) => !o.disabled);
  const kept = answer.flatMap((a) => allowed.find((o) => o.value === a.value) ?? []);
  const lost = answer.filter((a) => !kept.some((k) => k.value === a.value));
  return lost.length ? { kept, reason: `${join(lost.map((a) => a.label))} no longer fits` } : { kept };
}

/** Record an answer, clear later ones it made impossible, and go to what is needed next. */
function record(s: State, i: number, answer: Answer): State {
  let next: State = {
    ...s, active: i, answers: put(s.answers, i, answer), drafts: put(s.drafts, i, undefined),
    sources: put(s.sources, i, undefined), problems: put(s.problems, i, undefined),
    verdicts: put(s.verdicts, i, undefined),
  };
  // A flow finds out what comes next by running its code again.
  if (s.flow.list) return { ...next, ...blank, phase: 'running' };
  for (let j = i + 1; j < s.flow.fields.length; j++) {
    const f = s.flow.fields[j]!;
    const later = next.answers[j];
    if (later === undefined) continue;
    const values = valuesOf(next);
    const { kept, reason } = refit(f, later, values);
    const verdict = reason ?? check(f, later, values);
    if (typeof verdict === 'object') next.verdicts[j] = verdict;
    else if (verdict) next = reject(next, j, kept, verdict);
  }
  const to = nextField(next);
  if (to === s.flow.fields.length && !s.flow.review) return { ...next, ...blank, phase: 'running' };
  return open(next, to);
}

function accept(s: State): State {
  const f = fieldOf(s);
  if (isText(f)) return commit(s, s.active, tidy(f, typed(s)));
  if (isDeadEnd(s)) return s;
  if (f.multiple) {
    const all = add(s);
    return commit(all, s.active, all.picks);
  }
  const item = slot(s);
  if (item) return commit(s, s.active, isDate(f) && !item.value ? '' : [item]);
  const current = s.answers[s.active];
  return current ? commit(s, s.active, current) : { ...s, problem: 'pick one first' };
}

function retype(s: State, before: string, after: string): State {
  const f = fieldOf(s);
  const next: State = { ...s, before, after };
  // Validation waits for enter, but a shown problem goes away as soon as it is solved.
  if (isText(f)) {
    if (!s.problem) return next;
    const verdict = check(f, tidy(f, typed(next)), valuesOf(s));
    return { ...next, problem: typeof verdict === 'string' ? verdict : undefined };
  }
  const q = typed(next).toLowerCase();
  if (q === typed(s).toLowerCase()) return next;
  next.problem = undefined;
  if (isDate(f)) return { ...next, ...datesFor(f, q) };
  if (f.kind === 'select') {
    const rank = (o: Item) => (o.label.toLowerCase().startsWith(q) ? 0 : 1);
    next.results = optionsOf(f, valuesOf(s)).filter((o) => o.label.toLowerCase().includes(q)).sort((a, b) => rank(a) - rank(b));
    return { ...next, at: q ? firstEnabled(candidates(next)) : -1 };
  }
  // Until fresh results arrive, complete the word from the ones already here.
  return { ...next, at: q ? candidates(s).findIndex((o) => !o.disabled && o.label.toLowerCase().startsWith(q)) : -1 };
}

/** Move the slot's item into the sentence, leaving the slot empty for the next one. */
function add(s: State): State {
  const q = typed(s);
  let item = slot(s);
  // Fast typing: the word is promised a place now and resolved when its results arrive.
  if (!item && q && isStale(s)) item = { value: q, label: clean(q), hint: '', disabled: false, pending: true };
  if (!item) return s;
  if (item.pending && s.picks.some((p) => p.pending && p.value === q)) return retype(s, '', '');
  return { ...retype(s, '', ''), picks: [...s.picks, item], at: -1, problem: undefined };
}

function move(s: State, by: 1 | -1): State {
  const list = candidates(s);
  let to = s.at + by;
  while (list[to]?.disabled) to += by;
  if (to < 0 && isTyping(fieldOf(s)) && !isDate(fieldOf(s)) && !typed(s)) return { ...s, at: -1 };
  return list[to] ? { ...s, at: to, problem: undefined } : s;
}

export function press(s: State, key: Key): State {
  if (key.name === 'tab') return s.phase === 'done' ? s : { ...s, expanded: !s.expanded };
  if (s.checking) return pressWhileChecking(s, key);
  const isBack = key.name === 'escape' || key.name === 'left';
  switch (s.phase) {
    case 'ask':
      if (key.name === 'escape') return back(s);
      return isTyping(fieldOf(s)) ? pressTyping(s, key) : pressChoice(s, key);
    case 'review':
      return key.name === 'return' ? confirm(s) : isBack ? back(s) : s;
    case 'failed':
      return key.name === 'return' ? { ...s, phase: 'running' } : isBack ? { ...s, phase: 'review' } : s;
    case 'running':
      // Between two questions of a flow, typing waits for the next one.
      return s.flow.list ? enqueue(s, key) : s;
    case 'done':
      return s;
  }
}

const enqueue = (s: State, key: Key): State => ({ ...s, queue: [...s.queue, key] });

/** Going back drops the check. Other keys wait for its outcome. */
function pressWhileChecking(s: State, key: Key): State {
  const isReview = s.phase === 'review';
  if (key.name === 'escape' || (isReview && key.name === 'left')) return { ...s, checking: undefined, queue: [] };
  return s.phase === 'ask' ? enqueue(s, key) : s;
}

function pressChoice(s: State, key: Key): State {
  switch (key.name) {
    case 'up':
      return move(s, -1);
    case 'down':
      return move(s, 1);
    case 'left':
      return back(s);
    case 'return':
      return accept(s);
    case 'text':
      return jump(s, key.text!.toLowerCase());
  }
  return s;
}

/** A letter jumps to the next option starting with it. For yes/no, y and n. */
function jump(s: State, letter: string): State {
  if (fieldOf(s).kind === 'confirm') return letter === 'y' || letter === 'n' ? { ...s, at: letter === 'y' ? 0 : 1 } : s;
  const order = s.results.map((_, i) => (s.at + 1 + i) % s.results.length);
  const to = order.find((i) => !s.results[i]!.disabled && s.results[i]!.label.toLowerCase().startsWith(letter));
  return to === undefined ? s : { ...s, at: to, problem: undefined };
}

function pressTyping(s: State, key: Key): State {
  const f = fieldOf(s);
  if (key.name === 'space' && !f.multiple) key = { name: 'text', text: ' ' };
  const isWaiting = s.picks.some((p) => p.pending) || (!isText(f) && typed(s) !== '' && isStale(s) && !slot(s));
  if (s.queue.length || (key.name === 'return' && isWaiting)) return enqueue(s, key);
  return TYPING[key.name]?.(s, key.text ?? '') ?? s;
}

const lastOf = (text: string) => split(text).at(-1)?.g ?? '';
const firstOf = (text: string) => split(text)[0]?.g ?? '';
const withoutLast = (text: string) => text.slice(0, text.length - lastOf(text).length);
const withoutFirst = (text: string) => text.slice(firstOf(text).length);

/** What each key does where people type. */
const TYPING: Record<string, (s: State, text: string) => State> = {
  text: (s, text) => retype(s, s.before + text, s.after),
  space: add,
  return: accept,
  up: (s) => nudge(s, 1),
  down: (s) => nudge(s, -1),
  left: (s) => (s.before ? retype(s, withoutLast(s.before), lastOf(s.before) + s.after) : back(s)),
  right: (s) => retype(s, s.before + firstOf(s.after), withoutFirst(s.after)),
  home: (s) => retype(s, '', typed(s)),
  end: (s) => retype(s, typed(s), ''),
  backspace: erase,
  delete: (s) => retype(s, s.before, withoutFirst(s.after)),
  word: (s) => retype(s, s.before.replace(/\S*\s*$/, ''), s.after),
  clear: (s) => retype(s, '', ''),
  retry: (s) => (s.error ? { ...s, resultsFor: null, error: undefined } : s),
};

/** Up and down change a number, and move through options. */
function nudge(s: State, by: 1 | -1): State {
  const f = fieldOf(s);
  const change = KINDS[f.kind].nudge;
  if (change) return retype(s, change(f, typed(s), by), '');
  return isText(f) ? s : move(s, by > 0 ? -1 : 1);
}

function erase(s: State): State {
  const f = fieldOf(s);
  if (typed(s) || isText(f)) return s.before ? retype(s, withoutLast(s.before), s.after) : s;
  if (isDate(f)) return s;
  // Nothing typed: empty the slot first, then take words back out of the sentence.
  return s.at >= 0 ? { ...s, at: -1 } : { ...s, picks: s.picks.slice(0, -1), problem: undefined };
}

/** Every query the current state still needs an answer for. */
export function wanted(s: State): string[] {
  if (s.phase !== 'ask' || fieldOf(s).kind !== 'search') return [];
  const queries = s.picks.filter((p) => p.pending).map((p) => String(p.value));
  if (isStale(s)) queries.push(typed(s));
  return [...new Set(queries)];
}

/** Results, or an error message, for one query of the active field. */
export function receive(s: State, forQuery: string, found: readonly (Value | Option)[] | { error: string }): State {
  if (!wanted(s).includes(forQuery)) return s;
  const items = 'error' in found ? [] : found.map(toItem);
  let next: State = s;
  const promise = s.picks.findIndex((p) => p.pending && p.value === forQuery);
  if (promise >= 0) {
    const match = items.find((o) => !o.disabled && !s.picks.some((p) => p.value === o.value && !p.pending));
    const picks = match ? put(s.picks, promise, match) : s.picks.filter((_, i) => i !== promise);
    const why = 'error' in found ? `could not look up “${clean(forQuery)}”` : `nothing matches “${clean(forQuery)}”`;
    next = match ? { ...next, picks } : { ...next, picks, problem: why, queue: [] };
  }
  if (forQuery === typed(s)) {
    const seen = slot(next)?.value;
    next = { ...next, results: items, resultsFor: forQuery, slow: false, error: 'error' in found ? clean(found.error) : undefined };
    const list = candidates(next);
    const kept = seen === undefined ? -1 : list.findIndex((o) => o.value === seen && !o.disabled);
    next.at = kept < 0 && forQuery ? firstEnabled(list) : kept;
    if (next.error) next.queue = [];
  }
  if (!next.queue.length || next.picks.some((p) => p.pending) || (typed(next) && isStale(next))) return next;
  return next.queue.reduce(press, { ...next, queue: [] });
}
