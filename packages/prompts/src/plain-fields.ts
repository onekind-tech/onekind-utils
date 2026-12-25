// How plain mode asks for each kind of field. Every function here returns the answer, or undefined to go back.
import { clean, messageOf } from './chars.ts';
import { isDate } from './dates.ts';
import type { Spec } from './fields.ts';
import { isOptional, isText, KINDS, optionsOf, parse, tidy, toItem, type Answer, type Item } from './kinds.ts';
import { BACK, type PlainSession } from './plain-session.ts';
import { fieldOf, valuesOf, wordFor, type State } from './state.ts';

type Question = {
  session: PlainSession;
  s: State;
  f: Spec;
  name: string;
  /** The answer it has already, which an empty line keeps. */
  had: Answer | undefined;
  /** Says what an empty line does. */
  keep: string;
};

export function askField(session: PlainSession, s: State): Promise<Answer | undefined> {
  const f = fieldOf(s);
  const q: Question = { session, s, f, name: clean(f.key), had: s.answers[s.active], keep: keepNote(s, f) };
  if (f.hint) session.print(`  ${f.hint}`);
  if (isText(f)) return askText(q);
  if (isDate(f)) return askDate(q);
  return f.kind === 'search' ? askSearch(q) : askChoice(q);
}

function keepNote(s: State, f: Spec): string {
  if (s.answers[s.active] === undefined) return isOptional(f) ? ` [enter for ${clean(f.empty!)}]` : '';
  return ` [enter keeps ${f.kind === 'password' ? 'the current one' : wordFor(s, s.active)}]`;
}

async function askText({ session, f, name, had, keep }: Question): Promise<Answer | undefined> {
  const line = await session.ask(`${name}${keep}: `, f.kind === 'password');
  if (line === BACK) return undefined;
  return !line && had !== undefined ? had : tidy(f, line);
}

/** Ask again until `read` makes an answer of the line. */
async function askUntil({ session, had }: Question, prompt: string, read: (line: string) => { answer: Answer } | { problem: string }) {
  for (;;) {
    const line = (await session.ask(prompt)).trim();
    if (line === BACK) return undefined;
    if (!line && had !== undefined) return had;
    const outcome = read(line);
    if ('answer' in outcome) return outcome.answer;
    if (outcome.problem) session.print(`  ${outcome.problem}`);
  }
}

function askDate(q: Question): Promise<Answer | undefined> {
  return askUntil(q, `${q.name}, such as ${KINDS[q.f.kind].example}${q.keep}: `, (line) => {
    const parsed = parse(q.f, line, {});
    return line || 'answer' in parsed ? parsed : { problem: 'A date is needed' };
  });
}

function askChoice(q: Question): Promise<Answer | undefined> {
  const multiple = !!q.f.multiple;
  const items = optionsOf(q.f, valuesOf(q.s));
  printList(q.session, items);
  return askUntil(q, `${q.name}, ${multiple ? 'numbers separated by commas, or nothing' : 'number'}${q.keep}: `, (line) => {
    const picked = pick(line, items, multiple);
    if (typeof picked === 'string') return { problem: picked };
    return picked.length || multiple ? { answer: picked } : { problem: '' };
  });
}

async function askSearch(q: Question): Promise<Answer | undefined> {
  const { session, name, had, keep } = q;
  const multiple = !!q.f.multiple;
  const picks: Item[] = [];
  for (;;) {
    if (picks.length) session.print(`  Chosen: ${picks.map((p) => p.label).join(', ')}`);
    const query = (await session.ask(`Search ${name}${multiple ? ', or enter to finish' : ''}${picks.length ? '' : keep}: `)).trim();
    if (query === BACK) return undefined;
    if (!query && !picks.length && had !== undefined) return had;
    if (!query && multiple) return picks;

    const items = await find(q, query);
    if (!items.length) continue;
    printList(session, items);
    const picked = pick(await session.ask(`${multiple ? 'Numbers separated by commas' : 'Number'}, or enter to search again: `), items, multiple);
    if (typeof picked === 'string') session.print(`  ${picked}`);
    else if (!multiple && picked.length) return picked;
    else picks.push(...picked.filter((p) => !picks.some((other) => other.value === p.value)));
  }
}

/** Search results. If there are none, says why. */
async function find({ session, s, f }: Question, query: string): Promise<Item[]> {
  try {
    const found = await f.find!(query, { signal: new AbortController().signal, answers: valuesOf(s) });
    if (!found.length) session.print('  Nothing matches');
    return found.map(toItem);
  } catch (error) {
    session.print(`  Search failed: ${messageOf(error)}`);
    return [];
  }
}

function printList(session: PlainSession, items: Item[]) {
  items.forEach((item, i) => {
    const hint = [item.disabled && 'unavailable', item.hint].filter(Boolean).join(', ');
    session.print(`  ${i + 1}. ${item.label}${hint && ` (${hint})`}`);
  });
}

/** Reads numbers or names, separated by commas. Returns the items, or what is wrong. */
function pick(line: string, items: Item[], multiple: boolean): Item[] | string {
  const picked: Item[] = [];
  const parts = (multiple ? line.split(',') : [line]).map((part) => part.trim()).filter(Boolean);
  for (const part of parts) {
    const item = items[Number(part) - 1] ?? items.find((o) => o.label.toLowerCase() === part.toLowerCase());
    if (!item) return `"${part}" is not in the list`;
    if (item.disabled) return `${item.label} is unavailable`;
    if (!picked.includes(item)) picked.push(item);
  }
  return picked;
}
