// The plain driver: numbered options, one question at a time, nothing redrawn.
// For screen readers and basic terminals. It shares its state and validation with the interactive driver.
import { clean } from './chars.ts';
import type { Job, Outcome } from './job.ts';
import { askField } from './plain-fields.ts';
import { BACK, PlainSession, type Finished } from './plain-session.ts';
import { fillFrom, Player } from './player.ts';
import { duration } from './scene.ts';
import { commit, describe, fill, initial, isLine, press, settle, valuesOf, wordFor, type Given, type State } from './state.ts';

const HIDDEN = '(hidden)';
const sentence = (s: State, first?: string) => describe(s, first, '...', HIDDEN);

export async function runPlain(job: Job, given: Given[]): Promise<Outcome> {
  const session = new PlainSession();
  session.print(`Type ${BACK} to go back, ctrl+c to quit.`);
  try {
    return await Promise.race([job.play ? playFlow(session, job, job.play) : askSentence(session, job, given), session.ended]);
  } finally {
    session.close();
  }
}

/** One sentence: ask, confirm, and do its work. */
async function askSentence(session: PlainSession, job: Job, given: Given[]): Promise<Outcome> {
  let { s } = await converse(session, initial(job.flow, given), !!job.work);
  for (;;) {
    const finished = await work(session, job, s);
    if (finished) return finish(session, job, s, finished);
    ({ s } = await converse(session, { ...s, phase: 'review' }, true));
  }
}

async function work(session: PlainSession, job: Job, s: State): Promise<Finished | undefined> {
  if (!job.work) return { result: undefined };
  return session.run(job.doing && sentence(s, job.doing), (context) => job.work!(valuesOf(s) as never, context));
}

/** A flow asks through the player, one question at a time. */
async function playFlow(session: PlainSession, job: Job, { body, given, completed }: NonNullable<Job['play']>): Promise<Outcome> {
  let state = initial(job.flow);
  const show = (next: State) => {
    converse(session, next, false).then(({ s, from }) => {
      state = s;
      player.resume(from);
    }).catch(session.fail);
  };
  const player = new Player(body, {
    get state() { return state; },
    set state(next) { state = next; },
    completed, show,
    fill: (f, _, answers) => fillFrom(f, given(f), answers),
    async attempt({ label, work }) {
      const finished = await session.run(`${label}...`, work);
      if (finished) session.print(`Done: ${label}${took(finished)}`);
      else show({ ...state, phase: 'review' });
      return finished;
    },
  });
  const result = await player.start();
  return finish(session, job, state, { result });
}

/** Talk until everything asked so far is answered and confirmed. Says which phase that ended in. */
async function converse(session: PlainSession, s: State, hasWork: boolean): Promise<{ s: State; from: State['phase'] }> {
  let from = s.phase;
  while (s.phase !== 'running') {
    from = s.phase;
    s = from === 'ask' ? await askNext(session, s) : await review(session, s, hasWork);
    // Asynchronous validation, if any is under way.
    while (s.checking) s = settle(s, await s.checking.verdict);
  }
  return { s, from };
}

async function askNext(session: PlainSession, s: State): Promise<State> {
  const { list } = s.flow;
  session.print(`\n${list ? list.labels[s.active] : sentence(s)}`);
  if (s.problem) session.print(`  ${s.problem}`);
  const answer = await askField(session, s);
  return answer === undefined ? press(s, { name: 'escape' }) : commit(s, s.active, answer);
}

async function review(session: PlainSession, s: State, hasWork: boolean): Promise<State> {
  const { list, fields } = s.flow;
  session.print(list ? '' : `\n${sentence(s)}`);
  list?.labels.forEach((label, i) => session.print(`  ${label}: ${fields[i]!.kind === 'password' ? HIDDEN : wordFor(s, i)}`));
  s.sources.forEach((source, i) => source && session.print(`  ${wordFor(s, i)}: ${source}`));
  const action = list?.current ? `run ${list.current.label}` : hasWork ? 'run' : 'confirm';
  const line = await session.ask(`Press enter to ${action}${list ? `, ${BACK} to edit` : ''}: `);
  return press(s, { name: line.trim() === BACK ? 'escape' : 'return' });
}

/** Print the last line, and hand back what the caller asked for. */
function finish(session: PlainSession, job: Job, s: State, finished: Finished): Outcome {
  const answers = valuesOf(s);
  const words = ending(job, s, finished.result);
  if (words !== undefined) session.print(`Done: ${words}${took(finished)}`);
  return { answers, result: finished.result };
}

function ending({ done, play }: Job, s: State, result: unknown): string | undefined {
  if (done === false || (play && done === undefined)) return undefined;
  const line = typeof done === 'function' ? done(valuesOf(s) as never, result as never) : done;
  const isWhole = line !== undefined && (play || typeof done === 'function' || isLine(line));
  return isWhole ? fill(s, clean(line)).map((part) => part.text).join('') : sentence(s, line);
}

const took = ({ ms }: Finished) => (ms === undefined ? '' : ` (${duration(ms)})`);
