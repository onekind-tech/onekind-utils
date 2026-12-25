// Turns state into lines of text. No I/O in this file.
//
// The sentence is the interface: options roll through the active word like a wheel, and while the work
// runs the sentence fills with colour as its own progress bar. Motion only ever changes colour, never
// layout, so nothing jumps and a terminal without colour simply has no motion.
import { clip, split, widthOf } from './chars.ts';
import { isDate } from './dates.ts';
import type { Job } from './job.ts';
import { luminance, readable, type Rgb, type Style } from './style.ts';
import {
  candidates, fieldOf, fill, isDeadEnd, isStale, isText, isTyping, nextField, slot, typed, wordFor, type State,
} from './state.ts';

/** What the driver knows and the state does not: time, progress and the ending. Times are in ms. */
export type Scene = {
  now: number;
  /** When the field opened, a word locked in, and the slot last changed. */
  opened: number;
  locked: number;
  lockedWord: string;
  rolled: number;
  started: number;
  ended: number;
  /** 0 to 1, or undefined while the work has not said. */
  progress: number | undefined;
  status: string;
  failure: string;
  log: string[];
  /** Rows still to fold away once the work is done. */
  fold: number;
  /** The last frame, which stays on screen: nothing may be caught halfway through an animation. */
  final: boolean;
  hasWork: boolean;
  /** In a list, where the row is in the run of accent colours. In a sentence the column decides. */
  tint?: number;
  /** Set for a spinner or progress bar. */
  task: Job['task'];
  /** Items finished, for a progress bar with a total. */
  count: number;
  /** When an asynchronous validation started. */
  checking: number;
  /** First word of the sentence while working and when done. */
  doing: string | undefined;
  done: string | undefined;
  /** Replaces the finished sentence, or goes below the rows of a flow. */
  receipt: string | undefined;
};

/** Before anything has happened. */
export const createScene = (now: number, job: Pick<Scene, 'hasWork' | 'task' | 'doing'>): Scene => ({
  ...job, now, opened: now, locked: 0, lockedWord: '', rolled: 0, started: now, ended: 0, progress: undefined, status: '',
  failure: '', log: [], fold: 0, final: false, count: 0, checking: 0, done: undefined, receipt: undefined,
});
/** Work starts, or starts again. */
export const startWork = (scene: Scene, now: number) =>
  Object.assign(scene, { started: now, progress: undefined, status: '', failure: '', log: [], count: 0 });
/** Start the animations that belong to a change. Says whether the person left the field. */
export function animate(scene: Scene, prev: State, next: State, now: number): boolean {
  const left = next.active !== prev.active || next.phase !== prev.phase;
  if (left) scene.opened = now;
  if (slot(next)?.value !== slot(prev)?.value) scene.rolled = now;
  let word: string | undefined;
  if (!left && next.picks.length > prev.picks.length) word = next.picks.at(-1)!.label;
  else if (left && prev.phase === 'ask' && next.answers[prev.active] !== undefined) word = wordFor(next, prev.active);
  if (word !== undefined) Object.assign(scene, { locked: now, lockedWord: word });
  return left;
}

type Spot = { row: number; col: number };
export type View = { lines: string[]; caret?: Spot | undefined };

type Ink = { fg?: Rgb; bg?: Rgb; bold?: boolean; dim?: boolean };
type Role = 'text' | 'word' | 'later' | 'edge' | 'typed' | 'ghost' | 'blank';
type Cell = { g: string; w: number; role: Role; field: number; word: string; empty?: boolean };

const INDENT = 2; // room for the final tick, so the sentence never shifts sideways to make space for it
const BELOW = 4; // most rows shown under the slot
const EXPANDED = 12; // and after tab, for a search or a filtered list, whose length keeps changing
const FADE = [180, 155, 136, 122];
export const FOLD = 3;
const INK: Rgb = [28, 18, 32];

const clamp = (t: number) => Math.max(0, Math.min(1, t));
const mix = (a: Rgb, b: Rgb, t: number) => a.map((x, i) => Math.round(x + (b[i]! - x) * clamp(t))) as Rgb;
/** Light passing over a word, left to right. 1 at its brightest. */
const glow = (i: number, head: number, reach: number) => clamp(1 - Math.abs(i - head) / reach);
const blank = (n: number) => Array<string>(Math.max(0, n)).fill('');

export function duration(ms: number): string {
  const s = ms / 1000;
  return s < 60 ? `${s.toFixed(1)}s` : `${Math.floor(s / 60)}m ${String(Math.floor(s % 60)).padStart(2, '0')}s`;
}

export function createPaint(style: Style) {
  /** Greys are written for a dark background and flipped for a light one. */
  const grey = (n: number): Rgb => {
    const v = style.light ? Math.round(Math.max(0, 240 - n * 1.15)) : n;
    return [v, v, v];
  };
  function code([r, g, b]: Rgb, base: number): string {
    if (style.depth >= 24) return `${base + 8};2;${r};${g};${b}`;
    const isGrey = r === g && g === b;
    if (style.depth >= 8) {
      const c = (v: number) => Math.round((v / 255) * 5);
      return `${base + 8};5;${isGrey ? 232 + Math.min(23, Math.round(r / 11)) : 16 + 36 * c(r) + 6 * c(g) + c(b)}`;
    }
    const bits = (r > 128 ? 1 : 0) | (g > 128 ? 2 : 0) | (b > 128 ? 4 : 0);
    return String(isGrey ? base + 60 : base + bits);
  }
  /** The escape codes for an ink, which is also how equal neighbours are recognised and merged. */
  const codesFor = ({ fg, bg, bold, dim }: Ink) => {
    const colour = style.depth > 1;
    return [bold && '1', dim && !colour && '2', colour && fg && code(fg, 30), colour && bg && code(bg, 40)].filter(Boolean).join(';');
  };
  const wear = (text: string, codes: string) => (codes && text ? `\x1b[${codes}m${text}\x1b[0m` : text);
  return {
    grey, codesFor, wear,
    paint: (text: string, ink: Ink) => wear(text, codesFor(ink)),
    faint: (text: string, level = 128) => wear(text, codesFor({ fg: grey(level), dim: true })),
  };
}

export function createView(style: Style) {
  const { grey, codesFor, wear, paint, faint } = createPaint(style);
  const { symbols } = style;
  const cut = (text: string, max: number) => clip(text, max, symbols.more);
  const pad = ' '.repeat(INDENT);
  /** The background of an empty slot. */
  const surface: Rgb = style.light ? [218, 218, 218] : [62, 62, 62];
  const shine = (): Rgb => (style.light ? [60, 20, 70] : [255, 255, 255]);

  /** The accent colour at `t` along the sentence. */
  function accent(t: number): Rgb {
    const at = clamp(t) * (style.accent.length - 1);
    const from = style.accent[Math.floor(at)]!;
    return mix(from, style.accent[Math.ceil(at)] ?? from, at % 1);
  }
  /** Accent for letters on the terminal's own background. */
  const hueAt = (t: number) => readable(accent(t), style.light);
  const success = readable(style.success, style.light);
  const danger = readable(style.error, style.light);

  const spinner = (now: number) =>
    paint(style.still ? symbols.mask : symbols.spin[Math.floor(now / 80) % symbols.spin.length]!, { fg: hueAt(0.5), bold: true });

  /** A line that fills up, to half a column where the symbols allow it. */
  function bar(width: number, fraction: number): string {
    const halves = Math.round(fraction * width * 2);
    let out = '';
    for (let i = 0; i < width; i++) {
      const left = halves - i * 2;
      out += left > 0 ? paint(left > 1 ? symbols.bar : symbols.half, { fg: hueAt(i / width) }) : faint(symbols.rest, 75);
    }
    return out;
  }

  // ── the sentence ───────────────────────────────────────────────────────────
  function compose(s: State, scene: Scene) {
    const cells: Cell[] = [];
    const out = { cells, slotAt: -1, caretAt: -1 };
    let field = -1;
    const put = (text: string, role: Role, empty = false) => {
      for (const c of split(text)) cells.push({ ...c, role, field, word: text, empty });
    };
    const line = s.phase === 'done' && scene.receipt !== undefined ? scene.receipt : scene.task && s.flow.texts[0]!;
    if (line !== undefined) {
      for (const { text, isWord } of fill(s, line)) put(text, isWord ? 'word' : 'text');
      return out;
    }
    const verb = s.phase === 'running' ? scene.doing : s.phase === 'done' ? scene.done : undefined;
    const { texts, fields } = s.flow;
    put(verb === undefined ? texts[0]! : texts[0] ? texts[0].replace(/^\S+/, () => verb) : `${verb} `, 'text');

    for (const [i, f] of fields.entries()) {
      const active = s.phase === 'ask' && s.active === i;
      field = i;
      if (i) put(texts[i]!, 'text');
      if (!active && s.answers[i] === undefined) {
        put(symbols.more, 'later');
        return out;
      }
      if (!active) {
        put(f.kind === 'password' ? symbols.mask.repeat(8) : wordFor(s, i, s.expanded && s.phase === 'review'), 'word');
        continue;
      }
      s.picks.forEach((p, n) => {
        if (n) put(', ', 'text');
        put(p.label, p.pending ? 'later' : 'word');
        if (p.pending) put(symbols.more, 'later');
      });
      if (s.picks.length) put(' and ', 'text');

      const show = (text: string) => (f.kind === 'password' ? symbols.mask.repeat(split(text).length) : text);
      const q = typed(s);
      const name = isText(f) ? undefined : slot(s)?.label;
      const empty = !q && !name;
      put(symbols.open, 'edge', empty);
      out.slotAt = cells.length;
      put(show(s.before), 'typed');
      if (isTyping(f)) out.caretAt = cells.length;
      put(show(s.after), 'typed');
      if (name && !q) put(name, 'typed');
      else if (name) put(name.toLowerCase().startsWith(q.toLowerCase()) ? name.slice(q.length) : ` ${symbols.into} ${name}`, 'ghost');
      if (empty) {
        const current = !f.multiple && !isText(f) && s.answers[i] !== undefined ? wordFor(s, i) : undefined;
        put(current ?? (s.picks.length ? `more${symbols.more}` : f.placeholder ?? (isText(f) ? f.empty : undefined) ?? `${f.key}${symbols.more}`), 'blank');
      }
      put(symbols.close, 'edge', empty);
      if (s.answers[i] === undefined) return out;
    }
    put(texts.at(-1)!, 'text');
    return out;
  }

  const along = (scene: Scene, i: number, total: number) => (scene.tint === undefined ? i / Math.max(56, total) : scene.tint + i / 300);

  function inkFor(s: State, scene: Scene, c: Cell, i: number, first: number, total: number): Ink {
    const { now } = scene;
    const hue = hueAt(along(scene, i, total));
    const isWord = c.role === 'word';
    if (scene.task && (scene.task.bar || s.phase === 'failed')) return isWord ? { fg: hue, bold: true } : {};
    if (s.phase === 'running' && scene.hasWork) {
      const idle: Ink = { fg: grey(105), bold: isWord };
      if (!style.motion && scene.progress === undefined) return isWord ? { fg: hue, bold: true } : {};
      if (scene.progress === undefined) {
        // Progress unknown: a band of colour keeps passing over the sentence.
        const head = (((now - scene.started) / 1600) % 1) * (total + 30) - 15;
        return { fg: mix(grey(105), hue, glow(i, head, 14) * 1.4), bold: isWord };
      }
      const head = scene.progress * (total + 6) - 3;
      if (!style.motion) return i > head ? idle : { fg: hue, bold: isWord };
      return { fg: mix(i > head ? grey(105) : hue, shine(), glow(i, head, i > head ? 4 : 6)), bold: isWord };
    }
    if (s.phase === 'done' || s.phase === 'running') {
      const light = style.motion && !scene.final ? glow(i, ((now - scene.ended) / 300) * (total + 16) - 8, 8) : 0;
      if (isWord) return { fg: mix(hue, shine(), light), bold: true };
      return light > 0 ? { fg: mix(hue, shine(), light) } : {};
    }

    // Newly revealed words fade in from left to right.
    const arriving = style.motion && s.phase === 'ask' && c.field === s.active && s.answers[s.active] === undefined;
    const age = arriving ? (now - scene.opened - (i - first) * 9) / 110 : 1;
    const roll = style.motion ? Math.min(age, (now - scene.rolled) / 130) : 1;
    const pill = mix(grey(70), accent(along(scene, i, total)), 0.35 + 0.65 * clamp(roll));
    const onPill: Rgb = luminance(pill) > 0.2 ? INK : [255, 255, 255];
    switch (c.role) {
      case 'text':
        return age >= 1 ? {} : { fg: grey(age > 0.4 ? 150 : 85) };
      case 'word': {
        const passing = style.motion && c.word === scene.lockedWord;
        return { fg: mix(hue, shine(), passing ? glow(i - first, ((now - scene.locked) / 320) * 24 - 4, 5) : 0), bold: true };
      }
      case 'later':
        return { fg: grey(110), dim: true };
      case 'edge':
        return { fg: c.empty ? surface : pill, bold: style.depth === 1 };
      case 'typed':
        return { fg: onPill, bg: pill, bold: true };
      case 'ghost':
        return { fg: mix(onPill, pill, 0.28), bg: pill, dim: true };
      case 'blank':
        return { fg: grey(175), bg: surface, dim: true };
    }
  }

  /** Colour the cells and wrap them at word boundaries. The slot is never split at a space. */
  function layout(cells: Cell[], cols: number, ink: (c: Cell, i: number, first: number) => Ink) {
    const width = Math.max(8, cols - INDENT - 1);
    const breaks = (c: Cell) => c.g === ' ' && c.role !== 'typed' && c.role !== 'ghost';
    const widths = [0]; // running total, so any span is one subtraction
    for (const c of cells) widths.push(widths.at(-1)! + c.w);
    const span = (from: number, to: number) => widths[to]! - widths[from]!;
    const starts = [0];
    let afterSpace = 0;
    cells.forEach((c, i) => {
      const start = starts.at(-1)!;
      if (!breaks(c) && span(start, i + 1) > width) starts.push(afterSpace > start && span(afterSpace, i + 1) <= width ? afterSpace : i);
      if (breaks(c)) afterSpace = i + 1;
    });

    const firsts = new Map<string, number>();
    const firstOf = (c: Cell, i: number) => {
      const key = c.role === 'word' ? `${c.field}/${c.word}` : String(c.field);
      if (!firsts.has(key)) firsts.set(key, i);
      return firsts.get(key)!;
    };
    const lines = starts.map((start, n) => {
      let end = starts[n + 1] ?? cells.length;
      while (end > start && breaks(cells[end - 1]!)) end--;
      let line = pad;
      let run = '';
      let codes = '';
      for (let i = start; i < end; i++) {
        const c = cells[i]!;
        const next = codesFor(ink(c, i, firstOf(c, i)));
        if (next !== codes) {
          line += wear(run, codes);
          run = '';
          codes = next;
        }
        run += c.g;
      }
      return line + wear(run, codes);
    });
    const locate = (i: number): Spot => {
      const row = starts.findLastIndex((start) => start <= i);
      return { row, col: INDENT + Math.min(width, span(starts[row]!, i)) };
    };
    return { lines, locate };
  }

  /** Key hints, most important first. The least important are dropped when space is short. */
  function footer(keys: string[], cols: number): string {
    while (keys.length > 1 && widthOf(keys.join('   ')) >= cols - INDENT) keys = keys.slice(0, -1);
    return pad + keys.map((k) => {
      const [key, ...what] = k.split(' ');
      return faint(key!, 165) + ' ' + faint(what.join(' '), 115);
    }).join('   ');
  }

  // ── the frame ──────────────────────────────────────────────────────────────
  function sentence(s: State, cols: number, screenRows: number, scene: Scene): View {
    const { cells, slotAt, caretAt } = compose(s, scene);
    const { lines, locate } = layout(cells, cols, (c, i, first) => inkFor(s, scene, c, i, first, cells.length));
    const end = locate(cells.length);
    const elapsed = duration((s.phase === 'done' ? scene.ended : scene.now) - scene.started);
    const mark = (symbol: string, fg: Rgb) => paint(symbol, { fg, bold: true }) + ' ' + lines[0]!.slice(INDENT);

    // One row above, for the previous option or as a margin. Below, only what the field needs: the height
    // is steady within a field, and the sentence keeps its row throughout.
    const spare = screenRows - lines.length - 3;
    const above = blank(spare > 1 ? 1 : 0);

    if (scene.task && s.phase !== 'done') {
      const failed = s.phase === 'failed';
      lines[0] = (failed ? paint(symbols.fail, { fg: danger, bold: true }) : spinner(scene.now)) + ' ' + lines[0]!.slice(INDENT);
      const { total, bar: hasBar } = scene.task;
      const facts = (scene.progress === undefined ? '' : `${Math.round(scene.progress * 100)}%  `)
        + (total === undefined ? '' : `${scene.count}/${total}  `) + elapsed;
      const beside = cols - end.col - facts.length - 6;
      const own = hasBar && beside < 8;
      const width = Math.min(28, own ? cols - facts.length - INDENT - 4 : beside);
      const measure = (hasBar && width > 0 ? bar(width, scene.progress ?? 0) + '  ' : '') + faint(facts);
      if (own || end.col + facts.length + 4 > cols) lines.push(pad + measure);
      else lines[lines.length - 1] += '  ' + measure;
      if (failed) {
        lines.push(pad + paint(cut(scene.failure, cols - INDENT - 1), { fg: danger }));
        lines.push(...scene.log.slice(-8).map((line) => pad + faint(cut(line, cols - INDENT - 1), 120)));
      } else if (scene.status) lines.push(pad + faint(cut(scene.status, cols - INDENT - 1), 120));
      return { lines };
    }
    if (s.phase === 'done' || (s.phase === 'running' && !scene.hasWork)) {
      lines[0] = mark(symbols.done, success);
      if (scene.hasWork) {
        if (end.col + 3 + elapsed.length < cols) lines[lines.length - 1] += '   ' + faint(elapsed);
        else lines.push(pad + faint(elapsed));
      }
      return { lines: [...(scene.fold ? above : []), ...lines, ...blank(scene.fold - 1)] };
    }
    if (s.phase === 'running') {
      const facts = (scene.progress === undefined ? '' : `${Math.round(scene.progress * 100)}%  `) + elapsed;
      const status = cut(scene.status, cols - facts.length - 7);
      let now = pad + (status ? faint(status, 150) + '   ' : '') + faint(facts, 105);
      const keys = ['ctrl+c stop', ...(scene.log.length > 1 ? [s.expanded ? 'tab less' : 'tab log'] : [])];
      const room = cols - widthOf(status) - facts.length - 6;
      if (room > 16) now += ' ' + footer(keys, room);
      const log = s.expanded ? scene.log.slice(0, -1).slice(-Math.max(0, Math.min(8, spare - 2))) : [];
      return { lines: [...above, ...lines, '', ...log.map((line) => pad + faint(cut(line, cols - INDENT - 1), 105)), now] };
    }
    if (s.phase === 'failed') {
      lines[0] = mark(symbols.fail, danger);
      const room = Math.max(0, Math.min(8, spare - 4));
      const log = room ? scene.log.slice(-room).map((line) => pad + faint(cut(line, cols - INDENT - 1), 120)) : [];
      const why = pad + paint(cut(scene.failure, cols - INDENT - 1), { fg: danger });
      const keys = ['enter retry', 'ctrl+c quit', `${symbols.left} edit`];
      return { lines: [...above, ...lines, '', why, ...log, '', footer(keys, cols)] };
    }
    // Only a check slow enough to notice is worth mentioning.
    const checking = s.checking && scene.now - scene.checking > 150 ? `${spinner(scene.now)} ${faint('checking')}` : '';
    if (s.phase === 'review') {
      const notes = s.sources.flatMap((source, i) => (source ? [pad + faint(cut(`${wordFor(s, i)}: ${source}`, cols - INDENT - 1), 120)] : []));
      const shown = notes.slice(0, Math.max(0, spare - 1));
      return {
        lines: [...above, ...lines, ...(shown.length ? ['', ...shown] : []), '',
          checking ? pad + checking : footer([scene.hasWork ? 'enter run' : 'enter confirm', `${symbols.left} edit`,
            ...(s.answers.some((a) => Array.isArray(a) && a.length > 3) ? [s.expanded ? 'tab less' : 'tab show all'] : [])], cols)],
      };
    }

    const f = fieldOf(s);
    const stale = isStale(s);
    const wheel = candidates(s);
    const wheelOnly = f.kind === 'date'; // days go on for ever, so there is no "all" to show
    const known = wheelOnly ? BELOW : Array.isArray(f.options) ? f.options.length : f.kind === 'select' && !f.multiple ? wheel.length : EXPANDED;
    const total = isText(f) ? 1 : Math.min(s.expanded ? Infinity : BELOW, isTyping(f) ? known : known - 1);
    const belowRows = Math.max(1, Math.min(total, spare - above.length));
    const hidden = wheel.length - Math.max(0, s.at) - (s.at < 0 ? 0 : 1) - belowRows;
    const more = isText(f) || wheelOnly ? [] : s.expanded && wheel.length > BELOW + 1 ? ['tab less'] : hidden > 0 && total <= BELOW ? [`tab show ${hidden} more`] : [];

    // The wheel: neighbours of the word in the slot, lined up with it and fading with distance.
    const nearby = wheel.slice(Math.max(0, s.at - 1), s.at + 1 + belowRows);
    const nameWidth = Math.min(cols - INDENT - 1, Math.max(0, ...nearby.map((p) => widthOf(p.label))));
    const x = Math.max(INDENT, Math.min(locate(slotAt).col, cols - 1 - nameWidth));
    const hintAt = Math.max(14, nameWidth + 3);
    const hintOf = (p: (typeof wheel)[number]) => (p.disabled ? `unavailable${p.hint && `: ${p.hint}`}` : p.hint);
    const row = (i: number) => {
      const p = wheel[i];
      if (!p) return '';
      const level = Math.round(FADE[Math.min(FADE.length, Math.abs(i - s.at)) - 1]! * (stale || p.disabled ? 0.7 : 1));
      const label = cut(p.label, cols - x - 1);
      const room = cols - x - hintAt - 2;
      const hint = room >= 8 ? cut(hintOf(p), room) : '';
      return ' '.repeat(x) + paint(label, { fg: grey(level), dim: stale || p.disabled })
        + (hint ? ' '.repeat(hintAt - widthOf(label)) + faint(hint, Math.round(level * 0.84)) : '');
    };
    const before = above.map(() => row(s.at - 1));
    const below = Array.from({ length: belowRows }, (_, i) => row(s.at + 1 + i));

    let note = '';
    // Messages may be longer than the space beside the slot, so they start further left if they need to.
    const say = (symbol: string, message: string) => {
      const from = Math.max(INDENT, Math.min(x, cols - 2 - widthOf(symbol) - widthOf(message)));
      const lead = symbol && paint(symbol, { fg: danger, bold: true });
      return ' '.repeat(from) + lead + faint(cut(message, cols - from - widthOf(symbol) - 1), 150);
    };
    const enter = s.flow.list ? 'enter next' : nextField(s) === s.flow.fields.length ? (s.flow.review ? 'enter review' : 'enter confirm') : 'enter next';
    const goBack = s.active > s.floor ? [s.before ? 'esc back' : `${symbols.left} back`] : [];
    const inSlot = slot(s);
    let keys: string[];
    if (isText(f)) {
      if (f.hint) below[0] = say('', f.hint);
      keys = [f.empty !== undefined && !typed(s) ? 'enter skip' : enter, ...(f.kind === 'number' ? [`${symbols.move} change`] : []), ...goBack];
    } else if (f.kind === 'confirm') {
      keys = [enter, 'y yes', 'n no', ...goBack];
    } else if (!isTyping(f)) {
      keys = [enter, `${symbols.move} change`, ...goBack, ...more];
    } else {
      if (s.error) below[0] = say('! ', s.error);
      else if (isDeadEnd(s) && !wheel.length) {
        const have = s.picks.some((p) => p.label.toLowerCase() === typed(s).toLowerCase());
        below[0] = say('', have ? 'already in the sentence' : f.kind === 'date' ? 'try 3 mar, next fri or 2027-03-03'
          : f.kind === 'range' ? 'try last 14 days, or 3 mar to 9 mar' : 'nothing matches');
      }
      if (s.slow) note = `${' '.repeat(x)}${spinner(scene.now)} ${faint('searching')}`;
      // With nothing after the slot, its hint sits in the same column as the others.
      const at = Math.max(x + hintAt, end.col + 2);
      if (inSlot?.hint && s.answers[s.active] === undefined && locate(slotAt).row === end.row && at + widthOf(inSlot.hint) < cols) {
        lines[end.row] += ' '.repeat(at - end.col) + faint(inSlot.hint, 150);
      }
      if (s.error) keys = ['ctrl+r retry', 'ctrl+u clear', ...goBack];
      else if (isDeadEnd(s)) keys = ['ctrl+u clear', ...goBack];
      else if (isDate(f) && !typed(s)) keys = [enter, `${symbols.move} change`, 'type a date', ...goBack, ...more];
      else if (inSlot || typed(s)) {
        keys = [enter, ...(f.multiple ? ['space add another'] : []), ...goBack, ...(wheel.length > 1 ? [`${symbols.move} change`] : []), ...more];
      } else {
        const has = f.multiple ? s.picks.length > 0 : s.answers[s.active] !== undefined;
        keys = [...(has ? [enter] : f.multiple ? ['enter skip'] : []), `${symbols.move} browse`, 'type to search',
          ...goBack, ...(s.picks.length ? [`${symbols.erase} remove`] : []), ...more];
      }
    }
    // On a single choice the wheel needs every row, so the reason goes on the spare one.
    if (s.problem) {
      if (isText(f)) below[0] = say('! ', s.problem);
      else note = say('! ', s.problem);
    }
    if (checking) note = ' '.repeat(x) + checking;
    const caret = caretAt < 0 ? undefined : locate(caretAt);
    return {
      lines: [...before, ...lines, ...below, note, footer(keys, cols)],
      caret: caret && { row: caret.row + before.length, col: caret.col },
    };
  }

  /** A flow: a row per question and step, with the active question drawn as a sentence of one word. */
  function rows(s: State, cols: number, screenRows: number, scene: Scene): View {
    const { fields } = s.flow;
    const { labels, steps, current } = s.flow.list!;
    const isDone = s.phase === 'done';

    // At least 12, so that the column rarely has to move when a longer label turns up.
    const width = Math.min(Math.floor(cols * 0.4), Math.max(12, ...labels.map(widthOf), ...steps.map((x) => (x.text === undefined ? widthOf(x.label) : 0))));
    const name = (text: string) => {
      const label = cut(text, width);
      return label + ' '.repeat(Math.max(0, width - widthOf(label)) + 3);
    };
    const tint = (i: number) => i / 8;
    const room = Math.max(4, cols - INDENT - width - 4);
    const stepsAt = (at: number) => steps.filter((x) => x.at === at).map(({ label, text, ms }) => {
      const parts = fill(s, text ?? '');
      const tooLong = parts.reduce((n, p) => n + widthOf(p.text), 0) > cols - 14;
      const what = text === undefined ? faint(name(label), 165)
        : tooLong ? cut(parts.map((p) => p.text).join(''), cols - 14) + '   '
          : parts.map((p) => (p.isWord ? paint(p.text, { fg: hueAt(tint(at)), bold: true }) : p.text)).join('') + '   ';
      return paint(symbols.done, { fg: success, bold: true }) + ' ' + what + (ms === undefined ? '' : faint(duration(ms)));
    });
    const answered = (i: number) => {
      if (s.answers[i] === undefined) return [];
      const word = wordFor(s, i, isDone || s.expanded);
      const value = isDone ? word : cut(word, room);
      const left = room - widthOf(value) - 3;
      const source = s.phase === 'review' && s.sources[i] && left > 8 ? '   ' + faint(cut(s.sources[i]!, left), 120) : '';
      return [pad + faint(name(labels[i]!), 165) + paint(value, { fg: hueAt(tint(i)), bold: true }) + source];
    };
    const asking = s.phase === 'ask';
    const at = asking ? s.active : fields.length;
    // A step ends the group of answers that it used.
    const before = [...fields.slice(0, at).flatMap((_, i) => {
      const done = stepsAt(i);
      const answer = answered(i);
      return [...done, ...(done.length && answer.length ? [''] : []), ...answer];
    }), ...stepsAt(at)];
    const after = fields.slice(at + 1).flatMap((_, i) => answered(at + 1 + i));
    if (isDone) {
      if (scene.receipt === undefined) return { lines: before };
      const ending = sentence(s, cols, screenRows, { ...scene, hasWork: false }).lines;
      return { lines: [...before, ...(before.length ? [''] : []), ...ending] };
    }

    let body: string[];
    let caret: Spot | undefined;
    if (asking) {
      const one: State = {
        ...s, flow: { ...s.flow, texts: [s.picks.length ? name(labels[at]!) : name(labels[at]!).slice(0, -1), ''], fields: [fields[at]!] }, active: 0, floor: at > s.floor ? -1 : 0,
        answers: [s.answers[at]], sources: [undefined],
      };
      ({ lines: body, caret } = sentence(one, cols, screenRows - Math.min(3, before.length), { ...scene, tint: tint(at) }));
    } else if (s.phase === 'review') {
      body = ['', footer([current ? 'enter run' : 'enter confirm', ...(fields.length > s.floor ? [`${symbols.left} edit`] : [])], cols)];
    } else if (current) {
      const step: State = { ...s, flow: { ...s.flow, texts: [current.label], fields: [] } };
      const task = { bar: scene.progress !== undefined };
      const keys = s.phase === 'failed' ? ['enter retry', 'ctrl+c quit', ...(fields.length > s.floor ? [`${symbols.left} edit`] : [])] : ['ctrl+c stop'];
      body = [...sentence(step, cols, screenRows, { ...scene, task, tint: tint(at) }).lines, '', footer(keys, cols)];
    } else body = [`${spinner(scene.now)} ${faint(`one moment${symbols.more}`)}`];

    // The active row and what belongs to it come first. Then the rows nearest to it, as far as there is room.
    const margin = blank(before.length || !asking ? 1 : 0);
    const free = Math.max(0, screenRows - 1 - margin.length - body.length);
    const kept = before.length <= free ? before
      : free ? [pad + faint(`${symbols.more} ${before.length - free + 1} more`), ...before.slice(before.length - free + 1)] : [];
    // Set apart from the options above them.
    const rest = after.length ? ['', ...after].slice(0, free - kept.length) : [];
    const top = [...margin, ...kept];
    return {
      lines: asking ? [...top, ...body.slice(0, -2), ...rest, ...body.slice(-2)] : [...top, ...body],
      caret: caret && { row: caret.row + top.length, col: caret.col },
    };
  }

  return (s: State, cols: number, screenRows: number, scene: Scene): View =>
    (s.flow.list ? rows : sentence)(s, cols, screenRows, scene);
}
