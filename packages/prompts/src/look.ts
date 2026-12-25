// A style, ready to draw with: colours as escape codes, and the small pieces every part of the view shares.
import { clip, widthOf } from './chars.ts';
import { readable, type Rgb, type Style } from './style.ts';

export type Ink = { fg?: Rgb; bg?: Rgb; bold?: boolean; dim?: boolean };
export type Look = ReturnType<typeof createLook>;

export const INDENT = 2; // room for the final tick, so the sentence never shifts sideways to make space for it
export const PAD = ' '.repeat(INDENT);

export const clamp = (t: number) => Math.max(0, Math.min(1, t));
export const mix = (a: Rgb, b: Rgb, t: number) => a.map((x, i) => Math.round(x + (b[i]! - x) * clamp(t))) as Rgb;
/** Split a list wherever `isSame` says that two neighbours differ. */
export function groupWhile<T>(items: T[], isSame: (a: T, b: T) => boolean): T[][] {
  const groups: T[][] = [];
  for (const item of items) {
    const group = groups.at(-1);
    if (group && isSame(group[0]!, item)) group.push(item);
    else groups.push([item]);
  }
  return groups;
}
export const blank = (n: number) => Array<string>(Math.max(0, n)).fill('');

/** One colour as an escape code, in as many colours as the terminal has. `base` is 30 for text and 40 for its background. */
function code([r, g, b]: Rgb, base: number, depth: number): string {
  if (depth >= 24) return `${base + 8};2;${r};${g};${b}`;
  const isGrey = r === g && g === b;
  if (depth >= 8) {
    const c = (v: number) => Math.round((v / 255) * 5);
    return `${base + 8};5;${isGrey ? 232 + Math.min(23, Math.round(r / 11)) : 16 + 36 * c(r) + 6 * c(g) + c(b)}`;
  }
  const bits = (r > 128 ? 1 : 0) | (g > 128 ? 2 : 0) | (b > 128 ? 4 : 0);
  return String(isGrey ? base + 60 : base + bits);
}

export function createLook(style: Style) {
  const { symbols, light, depth } = style;
  /** Greys are written for a dark background and flipped for a light one. */
  const grey = (n: number): Rgb => {
    const v = light ? Math.round(Math.max(0, 240 - n * 1.15)) : n;
    return [v, v, v];
  };
  const codesFor = ({ fg, bg, bold, dim }: Ink) => {
    const colour = depth > 1;
    return [bold && '1', dim && !colour && '2', colour && fg && code(fg, 30, depth), colour && bg && code(bg, 40, depth)].filter(Boolean).join(';');
  };
  const wear = (text: string, codes: string) => (codes && text ? `\x1b[${codes}m${text}\x1b[0m` : text);
  const paint = (text: string, ink: Ink) => wear(text, codesFor(ink));
  const write = (pieces: { text: string; ink: Ink }[]) =>
    groupWhile(pieces.map(({ text, ink }) => ({ text, codes: codesFor(ink) })), (a, b) => a.codes === b.codes)
      .map((run) => wear(run.map((piece) => piece.text).join(''), run[0]!.codes)).join('');
  const faint = (text: string, level = 128) => paint(text, { fg: grey(level), dim: true });

  /** The accent colour at `t` along the sentence. */
  const accent = (t: number): Rgb => {
    const at = clamp(t) * (style.accent.length - 1);
    const from = style.accent[Math.floor(at)]!;
    return mix(from, style.accent[Math.ceil(at)] ?? from, at % 1);
  };
  /** Accent for letters on the terminal's own background. */
  const hueAt = (t: number) => readable(accent(t), light);

  return {
    style, symbols, grey, paint, write, faint, accent, hueAt,
    success: readable(style.success, light),
    danger: readable(style.error, light),
    surface: (light ? [218, 218, 218] : [62, 62, 62]) as Rgb,
    shine: (light ? [60, 20, 70] : [255, 255, 255]) as Rgb,
    cut: (text: string, max: number) => clip(text, max, symbols.more),
    mark: (symbol: string, fg: Rgb) => paint(symbol, { fg, bold: true }) + ' ',
    spinner: (now: number) =>
      paint(style.still ? symbols.mask : symbols.spin[Math.floor(now / 80) % symbols.spin.length]!, { fg: hueAt(0.5), bold: true }),
  };
}

/** A line that fills up, to half a column where the symbols allow it. */
export function bar({ symbols, paint, faint, hueAt }: Look, width: number, fraction: number): string {
  const halves = Math.round(fraction * width * 2);
  let out = '';
  for (let i = 0; i < width; i++) {
    const left = halves - i * 2;
    out += left > 0 ? paint(left > 1 ? symbols.bar : symbols.half, { fg: hueAt(i / width) }) : faint(symbols.rest, 75);
  }
  return out;
}

export type Hint = string | false | undefined;
/** Key hints, most important first. The least important are dropped when space is short. */
export function footer({ faint }: Look, hints: Hint[], cols: number): string {
  const keys = hints.filter((hint) => typeof hint === 'string');
  while (keys.length > 1 && widthOf(keys.join('   ')) >= cols - INDENT) keys.pop();
  return PAD + keys.map((hint) => {
    const [key, ...what] = hint.split(' ');
    return `${faint(key!, 165)} ${faint(what.join(' '), 115)}`;
  }).join('   ');
}
