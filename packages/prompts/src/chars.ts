// Measuring and cleaning text.
import { stripVTControlCharacters } from 'node:util';

const WIDE =
  /\p{Emoji_Presentation}|\p{sc=Han}|\p{sc=Hiragana}|\p{sc=Katakana}|\p{sc=Hangul}|[\u{3000}-\u{303e}\u{ff01}-\u{ff60}]|\u{fe0f}/u;
const segmenter = new Intl.Segmenter();

/** Split into what a person sees as characters, with the number of columns each takes. */
export const split = (text: string) =>
  [...segmenter.segment(text)].map(({ segment: g }) => ({ g, w: /^\p{M}/u.test(g) ? 0 : WIDE.test(g) ? 2 : 1 }));

export const widthOf = (text: string) =>
  /^[ -~]*$/.test(text) ? text.length : split(text).reduce((n, c) => n + c.w, 0);

export function clip(text: string, max: number, more = '…'): string {
  if (widthOf(text) <= max) return text;
  let out = '';
  let used = widthOf(more);
  if (used > max) return '';
  for (const { g, w } of split(text)) {
    if (used + w > max) break;
    out += g;
    used += w;
  }
  return out + more;
}

/** What went wrong, on one line. */
export const messageOf = (error: unknown) => clean(error instanceof Error ? error.message : String(error));
/** A log message as lines that are safe to print. */
export const linesOf = (message: unknown) =>
  stripVTControlCharacters(String(message)).split(/\r?\n/).map(clean).filter((line) => line.trim());

/** Make untrusted text safe to print on one line: no escape sequences, control characters or bidi overrides. */
export const clean = (text: string) =>
  stripVTControlCharacters(text).replace(/[\u{202a}-\u{202e}\u{2066}-\u{2069}]/gu, '').replace(/[\s\p{Cc}]+/gu, ' ');
