// The question being asked: the wheel of options around the slot, a message if there is one, and the keys that work.
import { widthOf } from './chars.ts';
import { isDate } from './dates.ts';
import type { Spec } from './fields.ts';
import { checkingNote, type Drawn, type Frame, type View } from './frame.ts';
import { isText, isTyping, KINDS, type Item } from './kinds.ts';
import { footer, INDENT, type Hint } from './look.ts';
import { candidates, fieldOf, isDeadEnd, isStale, nextField, slot, typed, type State } from './state.ts';

const BELOW = 4; // most rows shown under the slot
const EXPANDED = 12; // and after tab, for a search or a filtered list, whose length keeps changing
const FADE = [180, 155, 136, 122];

export function questionView(frame: Frame, drawn: Drawn): View {
  const { look, s, scene, cols } = frame;
  const f = fieldOf(s);
  const wheel = wheelFor(frame, drawn);
  const before = drawn.above.map(() => wheelRow(frame, wheel, s.at - 1));
  const below = Array.from({ length: wheel.rows }, (_, i) => wheelRow(frame, wheel, s.at + 1 + i));
  const lines = slotHint(frame, drawn, wheel);

  let last = s.slow ? `${' '.repeat(wheel.x)}${look.spinner(scene.now)} ${look.faint('searching')}` : '';
  const message = messageFor(s, f);
  if (message) below[0] = say(frame, wheel.x, ...message);
  // On a single choice the wheel needs every row, so the reason goes on the spare one.
  if (s.problem && isText(f)) below[0] = say(frame, wheel.x, '! ', s.problem);
  else if (s.problem) last = say(frame, wheel.x, '! ', s.problem);
  const checking = checkingNote(frame);
  if (checking) last = ' '.repeat(wheel.x) + checking;

  return {
    lines: [...before, ...lines, ...below, last, footer(look, hintsFor(frame, wheel), cols)],
    caret: drawn.caret && { row: drawn.caret.row + before.length, col: drawn.caret.col },
  };
}

type Wheel = {
  items: Item[];
  rows: number;
  /** The column of the options, lined up with the slot, and how far from it their hints are. */
  x: number;
  hintAt: number;
  /** The hint for tab, if there is more to show. */
  more: Hint;
};

function wheelFor({ s, cols }: Frame, { slot: at, above, spare }: Drawn): Wheel {
  const f = fieldOf(s);
  const items = candidates(s);
  const most = rowsWanted(s, f, items);
  const rows = Math.max(1, Math.min(most, spare - above.length));
  const nearby = items.slice(Math.max(0, s.at - 1), s.at + 1 + rows);
  const nameWidth = Math.min(cols - INDENT - 1, Math.max(0, ...nearby.map((p) => widthOf(p.label))));
  return {
    items, rows,
    x: Math.max(INDENT, Math.min(at.col, cols - 1 - nameWidth)),
    hintAt: Math.max(14, nameWidth + 3),
    more: moreHint(s, f, items, rows, most),
  };
}

/** Only what the field needs, so that the height is steady within a field. */
function rowsWanted(s: State, f: Spec, items: Item[]): number {
  if (isText(f)) return 1;
  let known = EXPANDED;
  if (f.kind === 'date') known = BELOW;
  else if (Array.isArray(f.options)) known = f.options.length;
  else if (f.kind === 'select' && !f.multiple) known = items.length;
  return Math.min(s.expanded ? Infinity : BELOW, isTyping(f) ? known : known - 1);
}

function moreHint(s: State, f: Spec, items: Item[], rows: number, most: number): Hint {
  if (isText(f) || f.kind === 'date') return undefined; // days go on for ever, so there is no "all" to show
  if (s.expanded && items.length > BELOW + 1) return 'tab less';
  const hidden = items.length - (s.at + 1) - rows;
  return hidden > 0 && most <= BELOW && `tab show ${hidden} more`;
}

/** An option near the slot, fading with its distance. */
function wheelRow({ look, s, cols }: Frame, { items, x, hintAt }: Wheel, i: number): string {
  const item = items[i];
  if (!item) return '';
  const isDim = isStale(s) || item.disabled;
  const level = Math.round(FADE[Math.min(FADE.length, Math.abs(i - s.at)) - 1]! * (isDim ? 0.7 : 1));
  const label = look.cut(item.label, cols - x - 1);
  const room = cols - x - hintAt - 2;
  const hint = room >= 8 ? look.cut(hintOf(item), room) : '';
  return ' '.repeat(x) + look.paint(label, { fg: look.grey(level), dim: isDim })
    + (hint && ' '.repeat(hintAt - widthOf(label)) + look.faint(hint, Math.round(level * 0.84)));
}

function hintOf({ disabled, hint }: Item): string {
  if (!disabled) return hint;
  return hint ? `unavailable: ${hint}` : 'unavailable';
}

/** With nothing after the slot, its hint sits in the same column as the others. */
function slotHint({ look, s, cols }: Frame, { lines, slot: at, end }: Drawn, { x, hintAt }: Wheel): string[] {
  const hint = isTyping(fieldOf(s)) && slot(s)?.hint;
  const col = Math.max(x + hintAt, end.col + 2);
  if (!hint || s.answers[s.active] !== undefined || at.row !== end.row || col + widthOf(hint) >= cols) return lines;
  return lines.map((line, row) => (row === end.row ? line + ' '.repeat(col - end.col) + look.faint(hint, 150) : line));
}

/** What to say under the slot, and the sign before it. */
function messageFor(s: State, f: Spec): [sign: string, text: string] | undefined {
  if (isText(f)) return f.hint ? ['', f.hint] : undefined;
  if (s.error) return ['! ', s.error];
  if (!isTyping(f) || !isDeadEnd(s) || candidates(s).length) return undefined;
  const isPicked = s.picks.some((p) => p.label.toLowerCase() === typed(s).toLowerCase());
  return ['', isPicked ? 'already in the sentence' : KINDS[f.kind].tip ?? 'nothing matches'];
}

/** Messages may be longer than the space beside the slot, so they start further left if they need to. */
function say({ look, cols }: Frame, x: number, sign: string, text: string): string {
  const from = Math.max(INDENT, Math.min(x, cols - 2 - widthOf(sign) - widthOf(text)));
  return ' '.repeat(from) + look.paint(sign, { fg: look.danger, bold: true }) + look.faint(look.cut(text, cols - from - widthOf(sign) - 1), 150);
}

function enterHint(s: State): string {
  if (s.flow.list || nextField(s) < s.flow.fields.length) return 'enter next';
  return s.flow.review ? 'enter review' : 'enter confirm';
}

function hintsFor({ look: { symbols }, s }: Frame, { items, more }: Wheel): Hint[] {
  const f = fieldOf(s);
  const enter = enterHint(s);
  const change = `${symbols.move} change`;
  const back = s.active > s.floor && (s.before ? 'esc back' : `${symbols.left} back`);
  const isEmpty = !typed(s);

  if (isText(f)) return [f.empty !== undefined && isEmpty ? 'enter skip' : enter, KINDS[f.kind].nudge && change, back];
  if (f.kind === 'confirm') return [enter, 'y yes', 'n no', back];
  if (!isTyping(f)) return [enter, change, back, more];
  if (s.error) return ['ctrl+r retry', 'ctrl+u clear', back];
  if (isDeadEnd(s)) return ['ctrl+u clear', back];
  if (isDate(f) && isEmpty) return [enter, change, 'type a date', back, more];
  if (slot(s) || !isEmpty) return [enter, f.multiple && 'space add another', back, items.length > 1 && change, more];

  const hasAnswer = f.multiple ? s.picks.length > 0 : s.answers[s.active] !== undefined;
  const leave = hasAnswer ? enter : f.multiple && 'enter skip';
  return [leave, `${symbols.move} browse`, 'type to search', back, s.picks.length > 0 && `${symbols.erase} remove`, more];
}
