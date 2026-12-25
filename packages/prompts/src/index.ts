import { isAgent, prefill, readAgentArgs, reserveStdout, runAgent, type AgentOptions } from './agent.ts';
import { clean } from './chars.ts';
import { specOf, type AnswersOf, type FieldInput, type Matching, type Spec } from './fields.ts';
import { flagName, givenFrom } from './flags.ts';
import { CancelError, type CountContext, type Job, type Outcome, type WorkContext } from './job.ts';
import { runPlain } from './plain.ts';
import { emptyList, type FlowContext } from './player.ts';
import type { Flow, Given } from './state.ts';
import { styleFor, type Theme, type ThemeOptions } from './style.ts';
import { runQuiet } from './task.ts';
import { runTerminal } from './terminal.ts';

export { confirm, date, dateRange, number, password, search, select, text } from './fields.ts';
export type { Answers, AnswersOf, DateRange, Field, FieldInput, Option, Value } from './fields.ts';
export type { AgentOptions } from './agent.ts';
export { CancelError } from './job.ts';
export type { CountContext, WorkContext } from './job.ts';
export type { FlowContext, StepOptions } from './player.ts';
export { Theme } from './style.ts';
export type { Hex, ThemeOptions } from './style.ts';

type CommonOptions = {
  /** On ctrl+c: `'exit'` (the default) ends the process with code 130, `'throw'` rejects with a `CancelError`. */
  onCancel?: 'exit' | 'throw';
  /** No redrawing, and numbered choices. On by default when `ACCESSIBLE` is set or `TERM` is `dumb`. */
  plain?: boolean;
  /** `Theme.Ocean`, `'ocean'`, or your own colours and motion. */
  theme?: Theme | ThemeOptions;
};
export type AskOptions = CommonOptions & {
  /** Fill fields from command-line flags named after them. On by default, reading `process.argv`.
   *  Pass your own list of arguments, or false to turn it off. */
  flags?: boolean | string[];
  /** Let AI agents and scripts drive this program with `--agent`, `--answers`, `--query` and `--yes`. Off by default. */
  agent?: boolean | AgentOptions;
};
const argsOf = (flags: AskOptions['flags']) => (Array.isArray(flags) ? flags : process.argv.slice(2));
export type RunOptions<A, R> = {
  /** Replaces the first word of the sentence while working: `Creating`. */
  doing?: string;
  /** The ending. `'Created'` replaces the first word of the sentence. `'Published {name}'`, or a function that
   *  returns such a line, replaces all of it: words in braces are coloured. False prints nothing. */
  done?: string | false | ((answers: A, result: R) => string);
};
export type TaskOptions<R> = CommonOptions & {
  /** The finished line, instead of the label. Words in braces are coloured. False prints nothing. */
  done?: string | false | ((result: R) => string);
};

export type FlowOptions<R> = AskOptions & {
  /** A line below the answers at the end. Words in braces are coloured, and `{key}` reads as that answer.
   *  False leaves nothing on screen, not even the answers. */
  done?: string | false | ((result: R) => string);
};

/** A sentence waiting to be answered. It starts when awaited, or when `run` is called. */
export type Ask<A> = PromiseLike<A> & {
  /** Attach work. It starts only after the person confirms the whole sentence. */
  run<R>(work: (answers: A, context: WorkContext) => R | PromiseLike<R>, options?: RunOptions<A, R>): Promise<{ answers: A; result: R }>;
};

function flowOf(sentence: string, inputs: Record<string, FieldInput>): Flow {
  // Splitting on a captured group alternates text and key: ['Create a ', 'lang', ' app'].
  const pieces = sentence.split(/\{([^{}]*)\}/);
  const keys = pieces.filter((_, i) => i % 2);
  if (!keys.length) throw new TypeError('The sentence needs at least one word to fill in, such as {name}');
  const seen = new Set<string>();
  for (const key of keys) {
    if (!Object.hasOwn(inputs, key)) throw new TypeError(`The sentence has {${key}}, but there is no field called "${key}"`);
    // Keys that share a flag, such as appName and app-name, would be just as ambiguous.
    const name = flagName(key);
    if (seen.has(name)) throw new TypeError(`{${key}} appears twice in the sentence. Every word needs its own key`);
    seen.add(name);
  }
  const unused = Object.keys(inputs).find((key) => !keys.includes(key));
  if (unused !== undefined) throw new TypeError(`The field "${unused}" is not in the sentence. Add {${unused}} to it`);

  const texts = pieces.filter((_, i) => i % 2 === 0).map(clean);
  texts[0] = texts[0]!.trimStart();
  texts[texts.length - 1] = texts.at(-1)!.trimEnd();
  return { texts, fields: keys.map((key) => specOf(key, inputs[key]!)), review: true };
}

async function launch(job: Job, given: Given[], options: CommonOptions & Pick<AskOptions, 'agent'>): Promise<Outcome> {
  const { env, stdin, stdout } = process;
  const exits = options.onCancel !== 'throw';
  const plain = options.plain ?? (env.TERM === 'dumb' || (!!env.ACCESSIBLE && env.ACCESSIBLE !== '0'));
  if (job.task ? plain || isAgent() || !stdout.isTTY : !stdin.isTTY || !stdout.isTTY) {
    if (job.task) return runQuiet(job);
    const message = 'This command asks questions, so it needs an interactive terminal. Run it directly, without pipes or redirects.'
      + (options.agent ? ' Scripts and AI agents can add --agent.' : '');
    if (!exits) throw new Error(message);
    process.stderr.write(`${message}\n`);
    process.exit(1);
  }
  try {
    return plain ? await runPlain(job, given) : await runTerminal(job, given, styleFor(typeof options.theme === 'string' ? { accent: options.theme } : options.theme ?? {}, stdout.getColorDepth()));
  } catch (error) {
    if (error instanceof CancelError && exits) process.exit(130);
    throw error;
  }
}

async function start(job: Job, { flags = true, ...options }: AskOptions): Promise<Outcome> {
  const { fields } = job.flow;
  const { play } = job;
  const args = argsOf(flags);
  let given = (f: Spec): Given => {
    if (f.env && process.env[f.env]) return { value: process.env[f.env], source: `from ${f.env}` };
    return flags === false ? { value: f.default, source: f.source } : givenFrom([f], args)[0]!;
  };
  if (options.agent) {
    const own = given;
    const reserved = (f: Spec) => {
      if (!['agent', 'answers', 'query', 'yes', ...(play ? ['completed'] : [])].includes(flagName(f.key))) return own(f);
      throw new TypeError(`With agent mode on, a field cannot be called "${f.key}", because --${f.key} has a meaning of its own`);
    };
    fields.forEach(reserved);
    const input = readAgentArgs(args);
    if (input.agent) return runAgent(job, reserved, input, args, options.agent === true ? {} : options.agent);
    const { over, completed } = prefill(input, play ? undefined : fields);
    given = (f) => over(f, reserved(f));
    if (play) play.completed = completed;
  }
  if (play) {
    play.given = given;
    return launch(job, [], options);
  }
  const all = fields.map(given);
  // One question with nothing to run and nothing filled in has nothing to review.
  job.flow.review = !!job.work || fields.length > 1 || all.some((g) => g.value !== undefined);
  return launch(job, all, options);
}

/**
 * Ask a sentence. Each `{word}` in it is filled in by the field with that name.
 *
 *     const { lang } = await ask('Create a {lang} app', { lang: ['TypeScript', 'JavaScript'] });
 */
export function ask<const S extends string, const F extends Record<string, FieldInput>>(
  sentence: S,
  fields: F & Matching<S, F>,
  options: AskOptions = {},
): Ask<AnswersOf<F>> {
  type A = AnswersOf<F>;
  const flow = flowOf(sentence, fields);
  let answers: Promise<A> | undefined;
  return {
    then(onAnswers, onError) {
      answers ??= start({ flow }, options).then((outcome) => outcome.answers as A);
      return answers.then(onAnswers, onError);
    },
    async run(work, { doing, done } = {}) {
      return (await start({ flow, work, doing, done } as Job, options)) as { answers: A; result: never };
    },
  };
}

/**
 * For wizards that branch, are long, or do work between questions. Ordinary code that asks as it goes:
 *
 *     await flow(async (f) => {
 *       const lang = await f.select('lang', ['ts', 'js']);
 *       if (lang === 'ts') await f.confirm('strict', 'Strict mode?');
 *       await f.step('install', () => install(lang));
 *     });
 *
 * When the person changes an earlier answer, the code runs again from the top and gets the answers it already
 * had. Side effects belong in `f.step`, which runs once. Resolves to what the code returns.
 */
export async function flow<R>(body: (f: FlowContext) => R | PromiseLike<R>, { done, ...options }: FlowOptions<R> = {}): Promise<R> {
  const job: Job = {
    flow: emptyList(), play: { body, given: () => ({}), completed: {} },
    done: typeof done === 'function' ? (_: never, result: never) => done(result) : done,
  };
  return (await start(job, options)).result as R;
}

async function runTask<R, C>(
  task: Job['task'], label: string, work: (context: C) => R | PromiseLike<R>, { done, ...options }: TaskOptions<R>,
): Promise<R> {
  const job = {
    task, flow: { texts: [clean(label).trim()], fields: [], review: false },
    work: (_: never, context: CountContext) => work(context as C),
    done: typeof done === 'function' ? (_: never, result: never) => done(result) : done ?? clean(label).trim(),
  };
  return (await launch(job, [], options)).result as R;
}

/** Show that something is happening while `work` runs. Resolves to what `work` returns. */
export function spinner<R>(label: string, work: (context: Pick<WorkContext, 'log' | 'signal'>) => R | PromiseLike<R>, options: TaskOptions<R> = {}): Promise<R> {
  return runTask({ bar: false }, label, work, options);
}

/** Show how far `work` has come. Call `advance()` per item when there is a `total`, or `progress(0 to 1)`. */
export function progress<R>(
  label: string, work: (context: CountContext) => R | PromiseLike<R>, { total, ...options }: TaskOptions<R> & { total?: number } = {},
): Promise<R> {
  return runTask({ bar: true, total }, label, work, options);
}

/**
 * The same functions with options already filled in, so that a program sets its look once.
 *
 *     export const { ask, flow, spinner, progress } = createPrompts({ theme: Theme.Ocean });
 */
export function createPrompts(defaults: AskOptions): { ask: typeof ask; flow: typeof flow; spinner: typeof spinner; progress: typeof progress } {
  // As early as possible, so that a banner printed before the first question does not end up in the JSON.
  if (defaults.agent && readAgentArgs(argsOf(defaults.flags)).agent) reserveStdout();
  return {
    ask: (sentence, fields, options) => ask(sentence, fields, { ...defaults, ...options }),
    flow: (body, options) => flow(body, { ...defaults, ...options }),
    spinner: (label, work, options) => spinner(label, work, { ...defaults, ...options }),
    progress: (label, work, options) => progress(label, work, { ...defaults, ...options }),
  };
}
