// What the driver knows and the state does not: time, progress and the ending. No I/O in this file.
import { linesOf } from './chars.ts';
import type { CountContext, Job } from './job.ts';
import { slot, wordFor, type State } from './state.ts';

/** Times are in ms. */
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

export const createScene = (now: number, job: Pick<Scene, 'hasWork' | 'task' | 'doing'>): Scene => ({
  ...job, now, opened: now, locked: 0, lockedWord: '', rolled: 0, started: now, ended: 0, progress: undefined, status: '',
  failure: '', log: [], fold: 0, final: false, count: 0, checking: 0, done: undefined, receipt: undefined,
});
export const startWork = (scene: Scene, now: number) =>
  Object.assign(scene, { started: now, progress: undefined, status: '', failure: '', log: [], count: 0 });
function setProgress(scene: Scene, fraction: number) {
  scene.progress = Math.max(0, Math.min(1, fraction));
}

/** What work reports, shown as it comes in. */
export const trackWork = (scene: Scene, signal: AbortSignal): CountContext => ({
  signal,
  log(message) {
    const lines = linesOf(message);
    scene.log = [...scene.log, ...lines].slice(-200);
    scene.status = lines.at(-1) ?? scene.status;
  },
  progress: (fraction) => setProgress(scene, fraction),
  advance(items = 1) {
    scene.count += items;
    if (scene.task?.total) setProgress(scene, scene.count / scene.task.total);
  },
});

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

/** Rows that fold away when the work is done. */
export const FOLD = 3;

export function duration(ms: number): string {
  const s = ms / 1000;
  return s < 60 ? `${s.toFixed(1)}s` : `${Math.floor(s / 60)}m ${String(Math.floor(s % 60)).padStart(2, '0')}s`;
}
