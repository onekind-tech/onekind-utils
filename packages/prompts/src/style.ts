// Colours and symbols: what the author chose, limited to what this terminal can show.
export type Rgb = [number, number, number];

/** The ready-made themes: `Theme.Ocean`, or simply `'ocean'`. */
export const Theme = {
  /** Peach, pink, violet. The default. */
  Sunset: 'sunset',
  /** Teal, blue, indigo. */
  Ocean: 'ocean',
  /** Lime, green, teal. */
  Forest: 'forest',
  /** Pink, lilac, sky. */
  Candy: 'candy',
  /** Mint, sky, violet. */
  Aurora: 'aurora',
  /** Yellow, amber, orange. */
  Honey: 'honey',
  /** Blush, rose, raspberry. */
  Rose: 'rose',
  /** Lavender, violet, indigo. */
  Grape: 'grape',
  /** Lime, aqua, blue. */
  Neon: 'neon',
  /** Grey. */
  Mono: 'mono',
} as const;
export type Theme = (typeof Theme)[keyof typeof Theme];

/** Their colours, which run along the sentence from first to last. */
export const ACCENTS: Record<Theme, string[]> = {
  sunset: ['#ff9e64', '#ff6188', '#ab78ff'],
  ocean: ['#4fd6be', '#41b6ff', '#8a8fff'],
  forest: ['#d3dc5a', '#6fd68a', '#35c2b0'],
  candy: ['#ff8ad4', '#c792ff', '#7cc4ff'],
  aurora: ['#6ef3a5', '#4cc9f0', '#b388ff'],
  honey: ['#ffe27a', '#ffc145', '#ff9838'],
  rose: ['#ffc2d1', '#ff8fab', '#f2609a'],
  grape: ['#dccbff', '#b18cff', '#7f78ff'],
  neon: ['#cff56a', '#5ce1c6', '#6e8bff'],
  mono: ['#c8c8d0'],
};
/** A colour such as `#ff9e64`. */
export type Hex = `#${string}`;

/** Your own colours and motion. */
export type ThemeOptions = {
  /** A ready-made accent, or one to three hex colours that run along the sentence, such as `['#ff9e64', '#ab78ff']`. */
  accent?: Theme | Hex | readonly [Hex] | readonly [Hex, Hex] | readonly [Hex, Hex, Hex];
  success?: Hex;
  error?: Hex;
  /** Set to false to switch off all animation. */
  motion?: boolean;
};

export type Style = {
  /** Bits of colour: 1 is none, then 4, 8 and 24. */
  depth: number;
  light: boolean;
  motion: boolean;
  /** The author asked for no animation at all, not even a spinner. */
  still: boolean;
  accent: Rgb[];
  success: Rgb;
  error: Rgb;
  symbols: Record<'open' | 'close' | 'done' | 'fail' | 'more' | 'mask' | 'into' | 'move' | 'left' | 'erase' | 'spin' | 'bar' | 'half' | 'rest', string>;
};

const UNICODE: Style['symbols'] = {
  open: '▐', close: '▌', done: '✓', fail: '✗', more: '…', mask: '•', into: '→', move: '↑↓', left: '←', erase: '⌫',
  spin: '⠋⠙⠹⠸⠼⠴⠦⠧⠇⠏', bar: '━', half: '╸', rest: '─',
};
const ASCII: Style['symbols'] = {
  open: '[', close: ']', done: '+', fail: 'x', more: '...', mask: '*', into: '->', move: 'up/down', left: 'left',
  erase: 'backspace', spin: '|/-', bar: '#', half: '-', rest: '-',
};

/** Not `NodeJS.ProcessEnv`, so that the published types work without `@types/node`. */
type Env = Record<string, string | undefined>;
function hasUnicode(env: Env): boolean {
  if (process.platform === 'win32') return !!env.WT_SESSION || env.TERM_PROGRAM === 'vscode' || /xterm|alacritty/.test(env.TERM ?? '');
  if (env.TERM === 'linux') return false;
  const locale = env.LC_ALL || env.LC_CTYPE || env.LANG;
  return !locale || /utf-?8/i.test(locale);
}

function hex(value: string): Rgb {
  const m = /^#([0-9a-f]{2})([0-9a-f]{2})([0-9a-f]{2})$/i.exec(value);
  if (!m) throw new TypeError(`Theme colours must look like #ff9e64, or be one of ${Object.keys(ACCENTS).join(', ')}, but got "${value}"`);
  return [parseInt(m[1]!, 16), parseInt(m[2]!, 16), parseInt(m[3]!, 16)];
}

/** How bright a colour looks, from 0 to 1. */
export const luminance = (rgb: Rgb) => {
  const [r, g, b] = rgb.map((v) => ((v / 255 + 0.055) / 1.055) ** 2.4) as Rgb;
  return 0.2126 * r + 0.7152 * g + 0.0722 * b;
};

/** The same hue, moved away from the background until text in it is easy to read (about 4.5 to 1). */
export function readable(rgb: Rgb, light: boolean): Rgb {
  const goal = light ? 0 : 255;
  let out = rgb;
  while (light ? luminance(out) > 0.18 : luminance(out) < 0.2) out = out.map((v) => Math.round(v + (goal - v) * 0.1)) as Rgb;
  return out;
}

export function styleFor(theme: ThemeOptions, depth: number, env: Env = process.env): Style {
  const colours = env.NO_COLOR ? 1 : depth;
  const symbols = hasUnicode(env) ? { ...UNICODE } : { ...ASCII };
  // Without colour, the word being edited needs a mark that stands out by shape.
  if (colours === 1 && symbols.open === '▐') Object.assign(symbols, { open: '‹', close: '›' });
  const chosen = theme.accent ?? 'sunset';
  const accent = [typeof chosen === 'string' && Object.hasOwn(ACCENTS, chosen) ? ACCENTS[chosen as Theme] : chosen].flat().map(hex);
  if (!accent.length) throw new TypeError('A theme needs at least one accent colour');
  // COLORFGBG ends with the background's colour number: 7 and 15 are light.
  const light = /;(7|15)$/.test(env.COLORFGBG ?? '');
  return {
    depth: colours, light, symbols, accent, motion: theme.motion !== false && colours > 1, still: theme.motion === false,
    success: hex(theme.success ?? '#5cc882'), error: hex(theme.error ?? '#f05a5a'),
  };
}
