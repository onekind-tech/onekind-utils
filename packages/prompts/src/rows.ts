// A flow: a row per question and step, with the active question drawn as a sentence of one word.
import { widthOf } from './chars.ts';
import type { Frame, View } from './frame.ts';
import { blank, footer, INDENT, PAD, type Look } from './look.ts';
import { sentenceView } from './phases.ts';
import { duration } from './scene.ts';
import { fill, wordFor, type List, type State } from './state.ts';

/** `width` is that of the column of names, and `room` what is left beside it. */
type Table = Frame & { list: List; width: number; room: number };

export function rowsView(frame: Frame, list: List): View {
  const { s, screenRows } = frame;
  const table = tableFor(frame, list);
  const isAsking = s.phase === 'ask';
  const at = isAsking ? s.active : s.flow.fields.length;
  const before = rowsUntil(table, at);
  if (s.phase === 'done') return { lines: [...before, ...endingFor(frame, before.length > 0)] };

  const { lines: body, caret } = isAsking ? activeQuestion(table, at, before.length) : currentStep(table, at);
  // The active row and what belongs to it come first. Then the rows nearest to it, as far as there is room.
  const margin = blank(before.length || !isAsking ? 1 : 0);
  const free = Math.max(0, screenRows - 1 - margin.length - body.length);
  const kept = nearest(frame.look, before, free);
  const top = [...margin, ...kept];
  if (!isAsking) return { lines: [...top, ...body] };

  // Later answers go between the options and the last two lines, set apart from the options.
  const later = s.flow.fields.slice(at + 1).flatMap((_, i) => answerRow(table, at + 1 + i));
  const after = later.length ? ['', ...later].slice(0, free - kept.length) : [];
  return {
    lines: [...top, ...body.slice(0, -2), ...after, ...body.slice(-2)],
    caret: caret && { row: caret.row + top.length, col: caret.col },
  };
}

function tableFor(frame: Frame, list: List): Table {
  const names = [...list.labels, ...list.steps.filter((step) => step.text === undefined).map((step) => step.label)];
  // At least 12, so that the column rarely has to move when a longer label turns up.
  const width = Math.min(Math.floor(frame.cols * 0.4), Math.max(12, ...names.map(widthOf)));
  return { ...frame, list, width, room: Math.max(4, frame.cols - INDENT - width - 4) };
}

/** Where a row is in the run of accent colours. */
const tint = (i: number) => i / 8;

function column({ look, width }: Table, name: string): string {
  const text = look.cut(name, width);
  return text + ' '.repeat(Math.max(0, width - widthOf(text)) + 3);
}

/** The last rows that fit, and how many do not. */
function nearest(look: Look, rows: string[], free: number): string[] {
  if (rows.length <= free) return rows;
  if (!free) return [];
  const hidden = rows.length - free + 1;
  return [PAD + look.faint(`${look.symbols.more} ${hidden} more`), ...rows.slice(hidden)];
}

/** Answers and steps before question `at`. A step ends the group of answers that it used. */
function rowsUntil(table: Table, at: number): string[] {
  const rows: string[] = [];
  for (let i = 0; i < at; i++) {
    const steps = stepRows(table, i);
    const answer = answerRow(table, i);
    rows.push(...steps, ...(steps.length && answer.length ? [''] : []), ...answer);
  }
  return [...rows, ...stepRows(table, at)];
}

function answerRow(table: Table, i: number): string[] {
  const { look, s, list, room } = table;
  if (s.answers[i] === undefined) return [];
  const isDone = s.phase === 'done';
  const word = wordFor(s, i, isDone || s.expanded);
  const value = isDone ? word : look.cut(word, room);
  const left = room - widthOf(value) - 3;
  const source = s.phase === 'review' && left > 8 && s.sources[i];
  return [
    PAD + look.faint(column(table, list.labels[i]!), 165) + look.paint(value, { fg: look.hueAt(tint(i)), bold: true })
    + (source ? `   ${look.faint(look.cut(source, left), 120)}` : ''),
  ];
}

const stepRows = (table: Table, at: number) => table.list.steps.filter((step) => step.at === at).map((step) => stepRow(table, step));

function stepRow(table: Table, { at, label, text, ms }: List['steps'][number]): string {
  const { look } = table;
  const what = text === undefined ? look.faint(column(table, label), 165) : `${stepText(table, text, at)}   `;
  return look.mark(look.symbols.done, look.success) + what + (ms === undefined ? '' : look.faint(duration(ms)));
}

/** The line an author gave a finished step. Words in braces are coloured, unless the line has to be cut. */
function stepText({ look, s, cols }: Table, template: string, at: number): string {
  const parts = fill(s, template);
  const plain = parts.map((part) => part.text).join('');
  if (widthOf(plain) > cols - 14) return look.cut(plain, cols - 14);
  return parts.map(({ text, isWord }) => (isWord ? look.paint(text, { fg: look.hueAt(tint(at)), bold: true }) : text)).join('');
}

function endingFor(frame: Frame, hasRows: boolean): string[] {
  if (frame.scene.receipt === undefined) return [];
  const { lines } = sentenceView({ ...frame, scene: { ...frame.scene, hasWork: false } });
  return hasRows ? ['', ...lines] : lines;
}

function activeQuestion(table: Table, at: number, rowsBefore: number): View {
  const { s, scene, list, screenRows } = table;
  const name = column(table, list.labels[at]!);
  const one: State = {
    ...s, active: 0, floor: at > s.floor ? -1 : 0, answers: [s.answers[at]], sources: [undefined],
    // The slot's own edge takes the place of one space.
    flow: { ...s.flow, texts: [s.picks.length ? name : name.slice(0, -1), ''], fields: [s.flow.fields[at]!] },
  };
  return sentenceView({ ...table, s: one, screenRows: screenRows - Math.min(3, rowsBefore), scene: { ...scene, tint: tint(at) } });
}

/** The review, a running or failed step, or a moment between two questions. */
function currentStep({ look, s, scene, cols, screenRows, list: { current } }: Table, at: number): View {
  const edit = s.flow.fields.length > s.floor && `${look.symbols.left} edit`;
  if (s.phase === 'review') return { lines: ['', footer(look, [current ? 'enter run' : 'enter confirm', edit], cols)] };
  if (!current) return { lines: [`${look.spinner(scene.now)} ${look.faint(`one moment${look.symbols.more}`)}`] };

  const step: State = { ...s, flow: { ...s.flow, texts: [current.label], fields: [] } };
  const task = { bar: scene.progress !== undefined };
  const { lines } = sentenceView({ look, s: step, cols, screenRows, scene: { ...scene, task, tint: tint(at) } });
  return { lines: [...lines, '', footer(look, s.phase === 'failed' ? ['enter retry', 'ctrl+c quit', edit] : ['ctrl+c stop'], cols)] };
}
