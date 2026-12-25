// Keys, pasted text, and the terminal's reply about its background colour.
import { emitKeypressEvents, type Interface } from 'node:readline';
import { PassThrough } from 'node:stream';
import { clean } from './chars.ts';
import type { Key } from './state.ts';

const { stdin } = process;
type RawKey = { name?: string; ctrl?: boolean; meta?: boolean; shift?: boolean; sequence?: string };
type Listener = { onKey: (key: Key) => void; onInterrupt: () => void; onBackground: (isLight: boolean) => void };

const CTRL: Record<string, string> = { a: 'home', e: 'end', u: 'clear', w: 'word', r: 'retry', h: 'backspace' };
const BACKGROUND = /\x1b\]11;rgb:([0-9a-f]+)\/([0-9a-f]+)\/([0-9a-f]+)(?:\x07|\x1b\\)/i;
export const BACKGROUND_QUERY = '\x1b]11;?\x07';

export class Keyboard {
  // Keys are parsed from a private stream, so that no listener outlives the prompt on stdin, and so that
  // the reply about the background can be taken out first.
  #keys = new PassThrough();
  #listener: Listener;
  #wasRaw = !!stdin.isRaw;
  /** The start of a reply whose end has not arrived. */
  #held = '';
  #paste: string | undefined;

  constructor(listener: Listener) {
    this.#listener = listener;
    this.#keys.on('keypress', this.#onKeypress);
    // A lone esc is told apart from an arrow key by a 40 ms pause. Node reads only this one property.
    emitKeypressEvents(this.#keys, { escapeCodeTimeout: 40 } as unknown as Interface);
    if (!stdin.isTTY) return;
    stdin.setRawMode(true);
    stdin.on('data', this.#onData);
    stdin.resume();
  }

  close() {
    stdin.off('data', this.#onData);
    this.#keys.removeAllListeners();
    if (!stdin.isTTY) return;
    stdin.setRawMode(this.#wasRaw);
    stdin.pause();
  }

  #onData = (data: Buffer | string) => {
    const input = (this.#held + data.toString()).replace(BACKGROUND, (_, ...rgb: string[]) => {
      this.#listener.onBackground(isLight(rgb.slice(0, 3)));
      return '';
    });
    const partial = input.lastIndexOf('\x1b]11;');
    const end = partial >= 0 && input.length - partial < 40 ? partial : input.length;
    this.#held = input.slice(end);
    if (end) this.#keys.write(input.slice(0, end));
  };

  #onKeypress = (char: string | undefined, raw: RawKey) => {
    if (raw.ctrl && raw.name === 'c') return this.#listener.onInterrupt();
    if (raw.name === 'paste-start') this.#paste = '';
    else if (raw.name === 'paste-end') this.#endPaste();
    else if (this.#paste !== undefined) this.#paste += raw.sequence ?? char ?? '';
    else {
      const key = toKey(char, raw);
      if (key) this.#listener.onKey(key);
    }
  };

  #endPaste() {
    const text = clean(this.#paste ?? '').trim();
    this.#paste = undefined;
    if (text) this.#listener.onKey({ name: 'text', text });
  }
}

function toKey(char: string | undefined, raw: RawKey): Key | undefined {
  if (raw.ctrl) return raw.name && CTRL[raw.name] ? { name: CTRL[raw.name]! } : undefined;
  if (raw.name === 'tab') return { name: raw.shift ? 'escape' : 'tab' };
  if (raw.name === 'enter') return { name: 'return' };
  if (raw.name === 'escape') return { name: 'escape' };
  if (raw.meta) return raw.name === 'backspace' ? { name: 'word' } : undefined;
  if (char && char !== ' ' && !/\p{Cc}/u.test(char)) return { name: 'text', text: char };
  return raw.name ? { name: raw.name } : undefined;
}

/** From hexadecimal numbers of any length, as terminals write them. */
function isLight(rgb: string[]): boolean {
  const [red, green, blue] = rgb.map((v) => parseInt(v, 16) / (16 ** v.length - 1));
  return 0.3 * red! + 0.59 * green! + 0.11 * blue! > 0.5;
}
