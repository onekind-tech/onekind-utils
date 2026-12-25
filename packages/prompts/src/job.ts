// What a driver is asked to do, and what it gives back.
import { linesOf } from './chars.ts';
import type { Answers, Spec } from './fields.ts';
import type { FlowContext } from './player.ts';
import type { Flow, Given } from './state.ts';

export type WorkContext = {
  /** Shows a line while working. The log is kept and shown if the work fails. */
  log: (message: string) => void;
  /** Report progress from 0 to 1. The sentence fills with colour to match. */
  progress: (fraction: number) => void;
  /** Aborted on ctrl+c. */
  signal: AbortSignal;
};
/** For `progress` with a `total`. */
export type CountContext = WorkContext & {
  /** Count items as finished, one by default. */
  advance: (items?: number) => void;
};

export type Job = {
  flow: Flow;
  /** A spinner or progress bar: a label with work and no questions. */
  task?: { bar: boolean; total?: number | undefined } | undefined;
  /** For `flow`: its code, what is known in advance, and the steps an earlier process finished. */
  play?: { body: (f: FlowContext) => unknown; given: (f: Spec) => Given; completed: Answers } | undefined;
  work?: ((answers: never, context: CountContext) => unknown) | undefined;
  doing?: string | undefined;
  done?: string | false | ((answers: never, result: never) => string) | undefined;
};

/** For work whose progress is not drawn: it only prints its log, line by line. */
export const quietContext = (print: (line: string) => void, signal: AbortSignal = new AbortController().signal): CountContext => ({
  signal, progress: () => {}, advance: () => {}, log: (message) => linesOf(message).forEach((line) => print(line)),
});

export type Outcome = { answers: Answers; result: unknown };

/** Thrown on ctrl+c when `onCancel` is `'throw'`. If the work had failed, `cause` is its error. */
export class CancelError extends Error {
  override name = 'CancelError';
}
