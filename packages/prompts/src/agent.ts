// The agent driver: no terminal UI. Each run checks the answers it was given, prints one JSON object, and exits.
import { writeSync } from 'node:fs';
import { basename, relative } from 'node:path';
import { parseArgs } from 'node:util';
import { clean, messageOf } from './chars.ts';
import { isDate, toISO } from './dates.ts';
import type { Answers, Spec, Value } from './fields.ts';
import { flagName } from './flags.ts';
import { quietContext, type Job, type Outcome, type WorkContext } from './job.ts';
import { createPlayer } from './player.ts';
import { check, describe, initial, isOptional, matching, optionsOf, parse, toItem, valuesOf, type Answer, type Given, type Item, type State } from './state.ts';

export type AgentOptions = {
  /** How a person runs this program, such as `npx my-cli`. Guessed from `process.argv` if not set. */
  command?: string;
};

type AgentInput = {
  agent: boolean;
  yes: boolean;
  /** Raw JSON, checked when it is used. */
  answers: string | undefined;
  query: string | undefined;
  completed: string | undefined;
};

const FLAGS = {
  agent: { type: 'boolean' }, yes: { type: 'boolean' }, answers: { type: 'string' }, query: { type: 'string' }, completed: { type: 'string' },
} as const;

export function readAgentArgs(args: string[]): AgentInput {
  const { values } = parseArgs({ args, options: FLAGS, strict: false, allowPositionals: true });
  const text = (value: unknown) => (value === undefined ? undefined : typeof value === 'string' ? value : '');
  // Looked up directly, because in `--answers --agent` the parser takes `--agent` to be the answers.
  const end = args.indexOf('--');
  return { agent: (end < 0 ? args : args.slice(0, end)).includes('--agent'), yes: values.yes === true, answers: text(values.answers), query: text(values.query), completed: text(values.completed) };
}

// ── output ───────────────────────────────────────────────────────────────────
/** `waiting` is a finished `ask` without work: its result is printed when the program ends. */
let session: { printed: boolean; asked: boolean; waiting?: object; crash?: string } | undefined;
export const isAgent = () => session !== undefined;

/** From here on stdout is reserved for the JSON object. Everything else that prints goes to stderr. */
export function reserveStdout() {
  if (session) return;
  session = { printed: false, asked: false };
  process.stdout.write = process.stderr.write.bind(process.stderr) as typeof process.stdout.write;
  process.on('uncaughtExceptionMonitor', (error) => {
    session!.crash = messageOf(error);
  });
  process.on('exit', (code) => {
    if (session!.printed || !session!.asked) return;
    if (code === 0 && session!.waiting) print(session!.waiting);
    else {
      print({ ...session!.waiting, status: 'failed', error: session!.crash ?? `The program exited with code ${code}` });
      process.exitCode = code || 1;
    }
  });
}

function print(body: object) {
  if (session!.printed) return;
  session!.printed = true;
  const bytes = Buffer.from(`${JSON.stringify({ version: 1, ...body })}\n`);
  // Written in full before the process can exit, even when a slow reader has filled the pipe.
  for (let sent = 0; sent < bytes.length;) {
    try {
      sent += writeSync(1, bytes, sent);
    } catch (error) {
      if ((error as NodeJS.ErrnoException).code !== 'EAGAIN') return;
    }
  }
}

function leave(body: { status: string; [key: string]: unknown }): never {
  print(body);
  process.exit(body.status === 'invalid' || body.status === 'failed' ? 1 : 0);
}

// ── reading ──────────────────────────────────────────────────────────────────
class Invalid extends Error {
  readonly key: string | null;
  readonly allowed: unknown[] | undefined;
  constructor(key: string | null, reason: string, allowed?: unknown[]) {
    super(reason);
    this.key = key;
    this.allowed = allowed;
  }
}

function readObject(flag: string, json: string | undefined, keys?: string[]): Record<string, unknown> {
  if (json === undefined) return {};
  let value: unknown;
  try {
    value = JSON.parse(json);
  } catch {
    throw new Invalid(null, `${flag} is not valid JSON`);
  }
  if (typeof value !== 'object' || value === null || Array.isArray(value)) throw new Invalid(null, `${flag} must be a JSON object`);
  // A flow finds out as it goes which questions there are, so it has no list to check against.
  if (keys) for (const key of Object.keys(value)) if (!keys.includes(key)) throw new Invalid(key, 'there is no such field', keys);
  return value as Record<string, unknown>;
}

/** Only a person may fill these in. A password from the environment needs nobody. */
const isHuman = (f: Spec) => f.by === 'human' || f.kind === 'password';

type Strict = Given & { strict: boolean };
/** An answer from `--answers`, laid over the one from a flag or default. */
function merge(f: Spec, given: Given, answers: Record<string, unknown>): Strict {
  if (!Object.hasOwn(answers, f.key)) return { ...given, strict: !!given.problem || given.value !== f.default };
  if (f.kind === 'password') throw new Invalid(f.key, `passwords are not accepted here${f.env ? `. Set ${f.env} in the environment instead` : ''}`);
  return { value: answers[f.key], source: '--answers', strict: true };
}

/** For an interactive run: `--answers` fills fields in advance, like flags do, and `--completed` skips steps. */
export function prefill(input: AgentInput, fields?: Spec[]) {
  const orExit = <T>(read: () => T): T => {
    try {
      return read();
    } catch (error) {
      if (!(error instanceof Invalid)) throw error;
      process.stderr.write(`${error.key ? `${error.key}: ` : ''}${error.message}\n`);
      process.exit(1);
    }
  };
  const answers = orExit(() => readObject('--answers', input.answers, fields?.map((f) => f.key)));
  const completed = orExit(() => readObject('--completed', input.completed));
  return { completed, over: (f: Spec, given: Given): Given => orExit(() => merge(f, given, answers)) };
}

// ── describing ───────────────────────────────────────────────────────────────
const offer = ({ value, label, hint, disabled }: Item) => ({
  value, ...(label !== String(value) && { label }), ...(hint && { hint }), ...(disabled && { disabled }),
});

type Found = { query: string; items: Item[] };
function describeField(f: Spec, answers: Answers, label?: string, found?: Found) {
  const { min, max } = f.days ?? {};
  return {
    key: f.key,
    type: f.kind === 'range' ? 'dateRange' : f.kind,
    ...(label !== undefined && label !== f.key && { label }),
    ...(f.multiple && { multiple: true }),
    ...(f.hint && { hint: clean(f.hint) }),
    ...(isOptional(f) && { optional: true }),
    ...(isDate(f) && { format: f.kind === 'range' ? { from: 'YYYY-MM-DD', to: 'YYYY-MM-DD' } : 'YYYY-MM-DD' }),
    ...f.bounds,
    ...(min !== undefined && { min: toISO(min) }),
    ...(max !== undefined && { max: toISO(max) }),
    ...(found && { query: found.query }),
    ...(found ? { options: found.items.map(offer) } : f.options && { options: optionsOf(f, answers).map(offer) }),
  };
}

const quote = (arg: string) => (/^[\w@%+=:,./-]+$/.test(arg) ? arg : `'${arg.replaceAll("'", "'\\''")}'`);

/** A command that opens the prompt for a person, with the answers so far filled in. */
function commandFor(fields: Spec[], answers: Answers, completed: Answers, args: string[], command: string | undefined): string {
  // Keep the program's own arguments, but not the ones that this command replaces.
  const own = new Set(Object.keys(FLAGS));
  const options: Record<string, { type: 'string' | 'boolean' }> = { ...FLAGS };
  for (const f of fields) {
    const name = flagName(f.key);
    own.add(name).add(`no-${name}`);
    options[name] = { type: f.kind === 'confirm' ? 'boolean' : 'string' };
    if (f.kind === 'confirm') options[`no-${name}`] = { type: 'boolean' };
  }
  const { tokens } = parseArgs({ args, options, strict: false, allowPositionals: true, tokens: true });
  const drop = new Set<number>();
  for (const t of tokens) {
    if (t.kind !== 'option' || !own.has(t.name)) continue;
    drop.add(t.index);
    if (t.value !== undefined && !t.inlineValue) drop.add(t.index + 1);
  }
  const script = process.argv[1] ?? '';
  const path = relative(process.cwd(), script);
  const guess = /\.[cm]?[jt]s$/.test(script) ? `node ${quote(path.startsWith('..') ? script : path)}` : quote(basename(script));
  const filled = Object.entries({ answers, completed }).flatMap(([flag, value]) => (Object.keys(value).length ? [`--${flag}`, JSON.stringify(value)] : []));
  return [command ?? guess, ...[...args.filter((_, i) => !drop.has(i)), ...filled].map(quote)].join(' ');
}

// ── deciding ─────────────────────────────────────────────────────────────────
async function lookUp(f: Spec, query: string, answers: Answers): Promise<Item[]> {
  try {
    return (await f.find!(query, { signal: new AbortController().signal, answers })).map(toItem);
  } catch (error) {
    throw new Invalid(f.key, `could not look up “${clean(query)}”: ${messageOf(error)}`);
  }
}

/** Search answers must be real results, because an agent may have made them up. */
async function verify(f: Spec, picks: Item[], answers: Answers): Promise<Item[]> {
  return Promise.all(picks.map(async (pick) => {
    const items = await lookUp(f, String(pick.value), answers);
    const match = matching(items, pick.value);
    if (!match || match.disabled) {
      throw new Invalid(f.key, `“${clean(String(pick.value))}” ${match ? 'is not available' : 'was not found'}`, items.filter((o) => !o.disabled).map((o) => o.value));
    }
    return match;
  }));
}

function allowedFor(f: Spec, answers: Answers): Value[] | undefined {
  return f.options ? optionsOf(f, answers).filter((o) => !o.disabled).map((o) => o.value) : undefined;
}

/** What a value looks like once it has been through JSON, or nothing if it cannot be. */
function asJson(what: string, value: unknown): unknown {
  if (value === undefined) return undefined;
  try {
    return JSON.parse(JSON.stringify(value) ?? 'null') as unknown;
  } catch {
    process.stderr.write(`${what} cannot be written as JSON, so it was left out\n`);
    return undefined;
  }
}

export async function runAgent(job: Job, given: (f: Spec) => Given, input: AgentInput, args: string[], options: AgentOptions): Promise<Outcome> {
  reserveStdout();
  if (session!.asked) throw new Error('In agent mode a program can ask only once, because each run prints one result');
  session!.asked = true;
  const { play } = job;
  let state: State = initial(job.flow);
  let completed: Answers = {};
  let sent: Record<string, unknown> = {};
  let queries: Record<string, unknown> = {};

  /** What every reply includes. Passwords are never part of it. */
  const shared = (current?: string) => {
    const { fields } = state.flow;
    const answers = valuesOf(state);
    for (const f of fields) {
      if (f.kind === 'password') delete answers[f.key];
      // Skipped, which JSON would leave out as if it had not been asked yet.
      else if (f.key in answers) answers[f.key] ??= null;
    }
    if (!play) return { answers, sentence: describe(state, undefined, '…', '••••••••') };
    const unused = Object.keys(sent).filter((key) => key !== current && !fields.some((f) => f.key === key));
    return { answers, ...(Object.keys(completed).length && { completed }), ...(unused.length && { unused }) };
  };
  const refuse = (error: unknown): never => {
    if (!(error instanceof Invalid)) return leave({ status: 'failed', error: messageOf(error), ...shared() });
    const { key, message: reason, allowed } = error;
    return leave({ status: 'invalid', key, reason, ...(allowed && { allowed }), ...shared(key ?? undefined) });
  };

  /** The answer to a field. Without a good one, this prints what is needed and exits. */
  async function settle(f: Spec, { value, problem, strict }: Strict, label?: string): Promise<Answer> {
    const answers = valuesOf(state);
    if (Object.hasOwn(queries, f.key)) {
      const query = queries[f.key];
      if (typeof query !== 'string') throw new Invalid(f.key, '--query needs text to search for');
      if (f.kind !== 'search') throw new Invalid(f.key, '--query is only for search fields');
      const items = await lookUp(f, query, answers);
      leave({ status: 'needs_input', field: describeField(f, answers, label, { query, items }), ...shared(f.key) });
    }
    if (isHuman(f) && !(f.kind === 'password' && value !== undefined)) {
      if (strict && f.kind !== 'password') throw new Invalid(f.key, 'only a person can answer this. Leave it out to get a command for them');
      const reply = shared();
      const fields = play ? [...state.flow.fields, f] : state.flow.fields;
      leave({ status: 'needs_human', field: describeField(f, answers, label), command: commandFor(fields, reply.answers, completed, args, options.command), ...reply });
    }
    if (problem) throw new Invalid(f.key, problem, allowedFor(f, answers));
    if (value !== undefined) {
      const parsed = parse(f, value, answers);
      let reason = 'problem' in parsed ? parsed.problem : undefined;
      if ('answer' in parsed) {
        const answer = f.kind === 'search' ? await verify(f, parsed.answer as Item[], answers) : parsed.answer;
        reason = await check(f, answer, answers);
        if (!reason) return answer;
      }
      // A default that does not fit is a question still to ask, and not the agent's mistake.
      if (strict) throw new Invalid(f.key, reason!, allowedFor(f, answers));
    }
    const found = f.kind === 'search' ? { query: '', items: await lookUp(f, '', answers) } : undefined;
    return leave({ status: 'needs_input', field: describeField(f, answers, label, found), ...shared() });
  }

  async function perform(work: (context: WorkContext & { advance: () => void }) => unknown, step?: string): Promise<unknown> {
    const log: string[] = [];
    try {
      return await work(quietContext((line) => {
        log.push(line);
        process.stderr.write(`${line}\n`);
      }));
    } catch (error) {
      return leave({ status: 'failed', ...(step !== undefined && { step }), error: messageOf(error), log: log.slice(-20), ...shared() });
    }
  }

  try {
    const { fields } = job.flow;
    sent = readObject('--answers', input.answers, play ? undefined : fields.map((f) => f.key));
    queries = readObject('--query', input.query, play ? undefined : fields.filter((f) => f.kind === 'search').map((f) => f.key));
    if (Object.keys(queries).length > 1) throw new Invalid(null, '--query takes one field at a time');
    if (play) completed = readObject('--completed', input.completed);
    // All of them first, so that a password in `--answers` is refused before anything else happens.
    const values = fields.map((f) => merge(f, given(f), sent));
    for (const [i, f] of fields.entries()) {
      const answer = await settle(f, values[i]!);
      state = { ...state, answers: state.answers.map((a, j) => (j === i ? answer : a)) };
    }
  } catch (error) {
    refuse(error);
  }

  if (play) {
    const ready = (step?: string) => leave({ status: 'ready', ...(step !== undefined && { step }), ...shared() });
    const player = createPlayer(play.body, {
      get state() { return state; },
      set state(next) { state = next; },
      get completed() { return completed; },
      fill: async (f, label) => {
        try {
          return { answer: await settle(f, merge(f, given(f), sent), label) };
        } catch (error) {
          return refuse(error);
        }
      },
      // Every question was answered or has ended the process, so this can only be a review.
      show(next) {
        if (!input.yes) ready(next.flow.list!.current?.key);
        state = { ...next, phase: 'running' };
        player.resume('review');
      },
      async attempt({ key, work }) {
        if (!input.yes) ready(key);
        const result = await perform(work, key);
        completed = { ...completed, [key]: asJson(`The result of ${key}`, result) ?? null };
        return { result };
      },
    });
    const result = await player.start().catch(refuse);
    print({ status: 'done', result: asJson('The result', result), ...shared() });
    return { answers: valuesOf(state), result };
  }

  if (!input.yes) leave({ status: 'ready', ...shared() });
  const answers = valuesOf(state);
  if (!job.work) {
    session!.waiting = { status: 'done', ...shared() };
    return { answers, result: undefined };
  }
  const result = await perform((context) => job.work!(answers as never, context));
  print({ status: 'done', result: asJson('The result', result), ...shared() });
  return { answers, result };
}
