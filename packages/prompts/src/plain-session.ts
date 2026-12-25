// The terminal as plain lines: print, ask, do some work. Ctrl+c ends the session at any point.
import { createInterface, type Interface } from 'node:readline';
import { Writable } from 'node:stream';
import { messageOf } from './chars.ts';
import { CancelError, quietContext, type CountContext } from './job.ts';

export const BACK = '<';

/** Work that succeeded, and how long it took. */
export type Finished = { result: unknown; ms?: number };

export class PlainSession {
  /** Rejects when the session is cancelled, or when `fail` is called. Never resolves. */
  readonly ended: Promise<never>;
  fail!: (error: unknown) => void;
  #lines: Interface;
  #muted = false;
  #closed = false;
  #work: AbortController | undefined;
  #failure: unknown;

  constructor() {
    this.ended = new Promise((_, reject) => {
      this.fail = reject;
    });
    const output = new Writable({
      write: (chunk, _, next) => {
        if (!this.#muted) process.stdout.write(chunk);
        next();
      },
    });
    this.#lines = createInterface({ input: process.stdin, output, terminal: true });
    this.#lines.on('SIGINT', () => this.#cancel());
    this.#lines.on('close', () => this.#cancel()); // ctrl+d
  }

  print(line = '') {
    process.stdout.write(`${line}\n`);
  }

  ask(text: string, secret = false): Promise<string> {
    return new Promise((answer) => {
      this.#lines.question(text, (line) => {
        if (secret) this.print();
        this.#muted = false;
        answer(line);
      });
      this.#muted = secret;
    });
  }

  /** Do some work, again as often as people ask to. Nothing means that they want to edit their answers instead. */
  async run(heading: string | undefined, perform: (context: CountContext) => unknown): Promise<Finished | undefined> {
    for (;;) {
      const started = Date.now();
      if (heading) this.print(heading);
      this.#work = new AbortController();
      try {
        const result = await perform(quietContext((line) => this.print(`  ${line}`), this.#work.signal));
        return { result, ms: Date.now() - started };
      } catch (error) {
        if (this.#closed) throw error;
        this.#failure = error;
        this.print(`Failed: ${messageOf(error)}`);
      } finally {
        this.#work = undefined;
      }
      const reply = await this.ask(`Press enter to retry, ${BACK} to edit, ctrl+c to quit: `);
      if (reply.trim() === BACK) return undefined;
    }
  }

  close() {
    this.#closed = true;
    this.#lines.close();
  }

  #cancel() {
    if (this.#closed) return;
    const what = this.#work ? 'Stopped' : 'Cancelled';
    this.#work?.abort();
    this.close();
    this.print(`\n${what}`);
    this.fail(new CancelError(what, this.#failure === undefined ? undefined : { cause: this.#failure }));
  }
}
