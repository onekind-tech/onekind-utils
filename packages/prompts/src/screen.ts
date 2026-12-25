// The part of the terminal the prompt draws in. Only what changed is written.
import { stripVTControlCharacters } from 'node:util';
import { widthOf } from './chars.ts';
import type { View } from './frame.ts';

const { stdout, stderr } = process;
const up = (n: number) => (n > 0 ? `\x1b[${n}A` : '');
const down = (n: number) => (n > 0 ? `\x1b[${n}B` : '');
const right = (n: number) => (n > 0 ? `\x1b[${n}C` : '');
const CLEAR_LINE = '\x1b[K';
const CLEAR_BELOW = '\x1b[J';

export class Screen {
  /** Kept from before anything captured stdout. */
  #write = stdout.write;
  #lines: string[] = [];
  #cursor = { row: 0, col: 0 };
  #cols = stdout.columns;
  #isCaretShown = true;

  write(text: string) {
    this.#write.call(stdout, text);
  }

  draw({ lines: all, caret: wanted }: View) {
    // On a tiny screen keep the sentence and drop rows from the bottom.
    const lines = all.slice(0, Math.max(1, stdout.rows - 1));
    const caret = wanted && wanted.row < lines.length ? wanted : undefined;
    const cursor = caret ?? { row: lines.length - 1, col: 0 };

    let out = this.#toTop();
    if (stdout.columns !== this.#cols) {
      out += CLEAR_BELOW;
      this.#lines = [];
    } else if (this.#isShowing(lines, cursor, !!caret)) return;

    out += this.#changes(lines) + up(lines.length - 1 - cursor.row) + '\r' + right(cursor.col);
    // Synchronized output (mode 2026) makes the redraw atomic where the terminal supports it.
    this.write(`\x1b[?2026h\x1b[?25l${out}${caret ? '\x1b[?25h' : ''}\x1b[?2026l`);
    this.#lines = lines;
    this.#cursor = cursor;
    this.#cols = stdout.columns;
    this.#isCaretShown = !!caret;
  }

  /** Put text where the frame was. The next frame goes below it. */
  replace(text: string) {
    this.write(this.#toTop() + CLEAR_BELOW + text);
    this.#lines = [];
    this.#cursor = { row: 0, col: 0 };
  }

  leave() {
    if (this.#lines.length) this.write(down(this.#lines.length - 1 - this.#cursor.row) + '\r\n');
    this.#lines = [];
  }

  #isShowing(lines: string[], cursor: { row: number; col: number }, hasCaret: boolean): boolean {
    return lines.length === this.#lines.length && lines.every((line, i) => line === this.#lines[i])
      && cursor.row === this.#cursor.row && cursor.col === this.#cursor.col && hasCaret === this.#isCaretShown;
  }

  /** From the first row to the last, rewriting the lines that differ. */
  #changes(lines: string[]): string {
    const isShorter = lines.length < this.#lines.length;
    return lines.map((line, i) => {
      const isLast = i === lines.length - 1;
      const isChanged = line !== this.#lines[i] || (isLast && isShorter);
      return isChanged ? line + (isLast ? CLEAR_BELOW : CLEAR_LINE) : '';
    }).join('\r\n');
  }

  /** Move to the frame's first row, allowing for lines the terminal re-wrapped after a resize. */
  #toTop(): string {
    const cols = stdout.columns;
    const { row, col } = this.#cursor;
    if (cols >= this.#cols) return up(row) + '\r';
    const rowsOf = (line: string) => Math.max(1, Math.ceil(widthOf(stripVTControlCharacters(line)) / cols));
    const above = this.#lines.slice(0, row).reduce((sum, line) => sum + rowsOf(line), 0);
    return up(above + Math.floor(col / cols)) + '\r';
  }
}

/** Hands over everything else that is printed, such as console.log, in whole lines. Returns a function that stops it. */
export function captureOutput(onLines: (text: string) => void): () => void {
  const streams = stderr.isTTY ? [stdout, stderr] : [stdout];
  const originals = streams.map((stream) => stream.write);
  let unfinished = '';
  const print = (chunk: string | Uint8Array, encoding?: unknown, done?: unknown) => {
    unfinished += typeof chunk === 'string' ? chunk : Buffer.from(chunk).toString();
    const end = unfinished.lastIndexOf('\n') + 1;
    if (end) onLines(unfinished.slice(0, end));
    unfinished = unfinished.slice(end);
    const callback = typeof encoding === 'function' ? encoding : done;
    if (typeof callback === 'function') callback();
    return true;
  };
  for (const stream of streams) stream.write = print as typeof stream.write;
  return () => {
    streams.forEach((stream, i) => { stream.write = originals[i]!; });
    if (unfinished) onLines(`${unfinished}\n`);
  };
}
