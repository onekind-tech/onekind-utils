// The sentence as data: segments of text that each play a role, turned into cells, and wrapped into lines.
import { split } from './chars.ts';
import type { Spec } from './fields.ts';
import { inkFor } from './ink.ts';
import { isText, isTyping } from './kinds.ts';
import { INDENT, PAD, type Look } from './look.ts';
import type { Scene } from './scene.ts';
import { fill, slot, typed, wordFor, type State } from './state.ts';
import type { Style } from './style.ts';

type Role =
  | 'text' | 'word' | 'later'
  /** In the slot: its ends, what is typed or chosen, what that would complete to, and what an empty slot says. */
  | 'edge' | 'typed' | 'ghost' | 'blankEdge' | 'blank'
  /** Where the text cursor is. It has no text. */
  | 'caret';
type Segment = { role: Role; text: string; field: number };
/** One character on screen. `first` is where its word or field begins. */
export type Cell = { g: string; w: number; role: Role; field: number; word: string; i: number; first: number };

export type Spot = { row: number; col: number };
type Sentence = { lines: string[]; end: Spot; slot: Spot; caret: Spot | undefined };

export function drawSentence(look: Look, s: State, scene: Scene, cols: number): Sentence {
  const segments = segmentsOf(look.symbols, s, scene);
  const cells = toCells(segments);
  const width = Math.max(8, cols - INDENT - 1);
  const lines = wrap(cells, width);

  const spotOf = (i: number): Spot => {
    const row = Math.max(0, lines.findLastIndex((line) => line[0]!.i <= i));
    return { row, col: INDENT + Math.min(width, widthOfCells(lines[row]!.filter((cell) => cell.i < i))) };
  };
  const startOf = (...roles: Role[]) => {
    const at = segments.findIndex((segment) => roles.includes(segment.role));
    return at < 0 ? undefined : spotOf(toCells(segments.slice(0, at)).length);
  };
  const end = spotOf(cells.length);
  return {
    lines: lines.map((line) => PAD + look.write(trimEnd(line).map((cell) => ({ text: cell.g, ink: inkFor(look, s, scene, cell, cells.length) })))),
    end,
    slot: startOf('typed', 'caret', 'blank') ?? end,
    caret: startOf('caret'),
  };
}

function segmentsOf(symbols: Style['symbols'], s: State, scene: Scene): Segment[] {
  const line = wholeLine(s, scene);
  if (line !== undefined) return fill(s, line).map(({ text, isWord }) => ({ role: isWord ? 'word' : 'text', text, field: -1 }));

  const { texts, fields } = s.flow;
  // The sentence ends at the first question without an answer.
  const open = s.answers.indexOf(undefined);
  const shown = open < 0 ? fields : fields.slice(0, open + 1);
  return [
    { role: 'text', text: opening(s, scene), field: -1 },
    ...shown.flatMap((f, i): Segment[] => [
      { role: 'text', text: i ? texts[i]! : '', field: i },
      ...(s.phase === 'ask' && s.active === i ? activeField(symbols, s, f) : [answerSegment(symbols, s, f, i)]),
    ]),
    { role: 'text', text: open < 0 ? texts.at(-1)! : '', field: fields.length - 1 },
  ];
}

/** A line that replaces the sentence: the author's own ending, or the label of a task. */
function wholeLine(s: State, scene: Scene): string | undefined {
  if (s.phase === 'done' && scene.receipt !== undefined) return scene.receipt;
  return scene.task && s.flow.texts[0]!;
}

/** The text before the first field. While working and when done, its first word is another verb. */
function opening(s: State, scene: Scene): string {
  const text = s.flow.texts[0]!;
  const verb = s.phase === 'running' ? scene.doing : s.phase === 'done' ? scene.done : undefined;
  if (verb === undefined) return text;
  return text ? text.replace(/^\S+/, () => verb) : `${verb} `;
}

function answerSegment(symbols: Style['symbols'], s: State, f: Spec, field: number): Segment {
  if (s.answers[field] === undefined) return { role: 'later', text: symbols.more, field };
  const isWhole = s.expanded && s.phase === 'review';
  return { role: 'word', text: f.kind === 'password' ? symbols.mask.repeat(8) : wordFor(s, field, isWhole), field };
}

/** The question being asked: the words picked so far, then the slot. */
function activeField(symbols: Style['symbols'], s: State, f: Spec): Segment[] {
  const field = s.active;
  const picks = s.picks.flatMap((pick, i): Segment[] => [
    { role: 'text', text: i ? ', ' : '', field },
    { role: pick.pending ? 'later' : 'word', text: pick.label, field },
    { role: 'later', text: pick.pending ? symbols.more : '', field },
  ]);
  return [...picks, { role: 'text', text: picks.length ? ' and ' : '', field }, ...slotSegments(symbols, s, f)];
}

function slotSegments(symbols: Style['symbols'], s: State, f: Spec): Segment[] {
  const field = s.active;
  const completion = completionOf(symbols, s, f);
  const edge = completion.role === 'blank' ? 'blankEdge' : 'edge';
  const mask = (text: string) => (f.kind === 'password' ? symbols.mask.repeat(split(text).length) : text);
  return [
    { role: edge, text: symbols.open, field },
    { role: 'typed', text: mask(s.before), field },
    ...(isTyping(f) ? [{ role: 'caret', text: '', field } as const] : []),
    { role: 'typed', text: mask(s.after), field },
    { ...completion, field },
    { role: edge, text: symbols.close, field },
  ];
}

/** What follows the typed text: the option it leads to, or a placeholder if there is nothing at all. */
function completionOf(symbols: Style['symbols'], s: State, f: Spec): Omit<Segment, 'field'> {
  const query = typed(s);
  const option = isText(f) ? undefined : slot(s)?.label;
  if (option === undefined || option === '') return query ? { role: 'ghost', text: '' } : { role: 'blank', text: placeholder(s, f, symbols.more) };
  if (!query) return { role: 'typed', text: option };
  const isPrefix = option.toLowerCase().startsWith(query.toLowerCase());
  return { role: 'ghost', text: isPrefix ? option.slice(query.length) : ` ${symbols.into} ${option}` };
}

function placeholder(s: State, f: Spec, more: string): string {
  const hasAnswer = s.answers[s.active] !== undefined;
  if (hasAnswer && !f.multiple && !isText(f)) return wordFor(s, s.active);
  if (s.picks.length) return `more${more}`;
  return f.placeholder ?? (isText(f) ? f.empty : undefined) ?? `${f.key}${more}`;
}

function toCells(segments: Segment[]): Cell[] {
  const cells: Cell[] = [];
  const fieldStarts = new Map<number, number>();
  for (const { role, text, field } of segments) {
    const start = cells.length;
    if (role !== 'word' && text && !fieldStarts.has(field)) fieldStarts.set(field, start);
    const first = role === 'word' ? start : fieldStarts.get(field)!;
    cells.push(...split(text).map((c, n) => ({ ...c, role, field, word: text, i: start + n, first })));
  }
  return cells;
}

const widthOfCells = (cells: Cell[]) => cells.reduce((sum, cell) => sum + cell.w, 0);
/** Lines break at spaces, but never inside the slot. */
const isBreak = (cell: Cell) => cell.g === ' ' && cell.role !== 'typed' && cell.role !== 'ghost';
const trimEnd = (line: Cell[]) => line.slice(0, line.findLastIndex((cell) => !isBreak(cell)) + 1);

function wrap(cells: Cell[], width: number): Cell[][] {
  const length = lineLength(cells, width);
  return length < cells.length ? [cells.slice(0, length), ...wrap(cells.slice(length), width)] : [cells];
}

/** How many cells go on the first line: up to the last space that fits, or as many as fit if there is none. */
function lineLength(cells: Cell[], width: number): number {
  let used = 0;
  const over = cells.findIndex((cell) => (used += cell.w) > width && !isBreak(cell));
  if (over < 0) return cells.length;
  return cells.slice(0, over).findLastIndex(isBreak) + 1 || over;
}
