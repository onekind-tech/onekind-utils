// The agent driver: no terminal UI. Each run checks the answers it was given, prints one JSON object, and exits.
import { writeSync } from 'node:fs';
import { basename, relative } from 'node:path';
import { parseArgs } from 'node:util';
import { clean, messageOf } from './chars.ts';
import { toISO } from './dates.ts';
import type { Answers, Spec, Value } from './fields.ts';
import { flagName } from './flags.ts';
import { quietContext, type CountContext, type Job, type Outcome } from './job.ts';
import { Player } from './player.ts';
import { check, isOptional, KINDS, matching, optionsOf, parse, toItem, type Answer, type Item } from './kinds.ts';
import { describe, initial, valuesOf, type Given, type State } from './state.ts';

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

const offer = ({ value, label, hint, disabled }: Item) => ({
  value, ...(label !== String(value) && { label }), ...(hint && { hint }), ...(disabled && { disabled }),
});

type Found = { query: string; items: Item[] };
function describeField(f: Spec, answers: Answers, label?: string, found?: Found) {
  const { min, max } = f.days ?? {};
  return {
    key: f.key,
    type: f.kind,
    ...(label !== undefined && label !== f.key && { label }),
    ...(f.multiple && { multiple: true }),
    ...(f.hint && { hint: clean(f.hint) }),
    ...(isOptional(f) && { optional: true }),
    format: KINDS[f.kind].format,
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

export function runAgent(job: Job, given: (f: Spec) => Given, input: AgentInput, args: string[], options: AgentOptions): Promise<Outcome> {
  reserveStdout();
  if (session!.asked) throw new Error('In agent mode a program can ask only once, because each run prints one result');
  session!.asked = true;
  const run = new AgentRun(job, given, input, args, options);
  return job.play ? run.playFlow(job.play) : run.askSentence();
}

/** One call by an agent. Whatever is missing or wrong is printed, and ends the process. */
class AgentRun {
  #job: Job;
  #given: (f: Spec) => Given;
  #input: AgentInput;
  #args: string[];
  #options: AgentOptions;
  #state: State;
  /** What the agent sent, as objects. */
  #answers: Record<string, unknown> = {};
  #queries: Record<string, unknown> = {};
  #completed: Answers = {};

  constructor(job: Job, given: (f: Spec) => Given, input: AgentInput, args: string[], options: AgentOptions) {
    this.#job = job;
    this.#given = given;
    this.#input = input;
    this.#args = args;
    this.#options = options;
    this.#state = initial(job.flow);
  }

  async askSentence(): Promise<Outcome> {
    const { flow: { fields }, work } = this.#job;
    await this.#orRefuse(async () => {
      this.#read(fields);
      // All of them first, so that a password in `--answers` is refused before anything else happens.
      const values = fields.map((f) => merge(f, this.#given(f), this.#answers));
      for (const [i, f] of fields.entries()) {
        const answer = await this.#settle(f, values[i]!);
        this.#state = { ...this.#state, answers: this.#state.answers.with(i, answer) };
      }
    });
    if (!this.#input.yes) this.#ready();
    const answers = valuesOf(this.#state);
    if (!work) {
      session!.waiting = { status: 'done', ...this.#shared() };
      return { answers, result: undefined };
    }
    return this.#done(await this.#perform((context) => work(answers as never, context)));
  }

  async playFlow({ body }: NonNullable<Job['play']>): Promise<Outcome> {
    await this.#orRefuse(() => this.#read());
    const getState = () => this.#state;
    const setState = (next: State) => { this.#state = next; };
    const player = new Player(body, {
      get state() { return getState(); },
      set state(next) { setState(next); },
      completed: this.#completed,
      fill: async (f, label) => ({ answer: await this.#orRefuse(() => this.#settle(f, merge(f, this.#given(f), this.#answers), label)) }),
      // Every question was answered or has ended the process, so this can only be a review.
      show: (next) => {
        if (!this.#input.yes) this.#ready(next.flow.list!.current?.key);
        setState({ ...next, phase: 'running' });
        player.resume('review');
      },
      attempt: async ({ key, work }) => {
        if (!this.#input.yes) this.#ready(key);
        const result = await this.#perform(work, key);
        this.#completed[key] = asJson(`The result of ${key}`, result) ?? null;
        return { result };
      },
    });
    return this.#done(await this.#orRefuse(() => player.start()));
  }

  /** A flow has no `fields`: it finds out as it goes which questions there are. */
  #read(fields?: Spec[]) {
    const { answers, query, completed } = this.#input;
    this.#answers = readObject('--answers', answers, fields?.map((f) => f.key));
    this.#queries = readObject('--query', query, fields?.filter((f) => f.kind === 'search').map((f) => f.key));
    if (Object.keys(this.#queries).length > 1) throw new Invalid(null, '--query takes one field at a time');
    if (!fields) this.#completed = readObject('--completed', completed);
  }

  /** The answer to a field. Without a good one, this prints what is needed and exits. */
  async #settle(f: Spec, given: Strict, label?: string): Promise<Answer> {
    if (Object.hasOwn(this.#queries, f.key)) return this.#lookUp(f, this.#queries[f.key], label);
    if (isHuman(f) && !(f.kind === 'password' && given.value !== undefined)) return this.#askHuman(f, given, label);
    const answers = valuesOf(this.#state);
    const { answer, problem } = await accept(f, given, answers);
    if (answer !== undefined) return answer;
    // A default that does not fit is a question still to ask, and not the agent's mistake.
    if (problem !== undefined && given.strict) throw new Invalid(f.key, problem, allowedFor(f, answers));
    const found = f.kind === 'search' ? { query: '', items: await lookUp(f, '', answers) } : undefined;
    return leave({ status: 'needs_input', field: describeField(f, answers, label, found), ...this.#shared() });
  }

  async #lookUp(f: Spec, query: unknown, label?: string): Promise<never> {
    if (typeof query !== 'string') throw new Invalid(f.key, '--query needs text to search for');
    if (f.kind !== 'search') throw new Invalid(f.key, '--query is only for search fields');
    const answers = valuesOf(this.#state);
    const items = await lookUp(f, query, answers);
    return leave({ status: 'needs_input', field: describeField(f, answers, label, { query, items }), ...this.#shared(f.key) });
  }

  #askHuman(f: Spec, { strict }: Strict, label?: string): never {
    if (strict && f.kind !== 'password') throw new Invalid(f.key, 'only a person can answer this. Leave it out to get a command for them');
    const reply = this.#shared();
    const { fields } = this.#state.flow;
    const command = commandFor(this.#job.play ? [...fields, f] : fields, reply.answers, this.#completed, this.#args, this.#options.command);
    return leave({ status: 'needs_human', field: describeField(f, valuesOf(this.#state), label), command, ...reply });
  }

  async #perform(work: (context: CountContext) => unknown, step?: string): Promise<unknown> {
    const log: string[] = [];
    const print = (line: string) => {
      log.push(line);
      process.stderr.write(`${line}\n`);
    };
    try {
      return await work(quietContext(print));
    } catch (error) {
      return leave({ status: 'failed', ...(step !== undefined && { step }), error: messageOf(error), log: log.slice(-20), ...this.#shared() });
    }
  }

  /** What every reply includes. Passwords are never part of it. */
  #shared(current?: string) {
    const { fields } = this.#state.flow;
    const answers = valuesOf(this.#state);
    for (const f of fields) {
      if (f.kind === 'password') delete answers[f.key];
      // Skipped, which JSON would leave out as if it had not been asked yet.
      else if (f.key in answers) answers[f.key] ??= null;
    }
    if (!this.#job.play) return { answers, sentence: describe(this.#state, undefined, '…', '••••••••') };
    const completed = this.#completed;
    const unused = Object.keys(this.#answers).filter((key) => key !== current && !fields.some((f) => f.key === key));
    return { answers, ...(Object.keys(completed).length && { completed }), ...(unused.length && { unused }) };
  }

  #ready = (step?: string): never => leave({ status: 'ready', ...(step !== undefined && { step }), ...this.#shared() });

  #done(result: unknown): Outcome {
    print({ status: 'done', result: asJson('The result', result), ...this.#shared() });
    return { answers: valuesOf(this.#state), result };
  }

  /** Errors end the process with a reply that says what was wrong. */
  async #orRefuse<T>(read: () => T | Promise<T>): Promise<T> {
    try {
      return await read();
    } catch (error) {
      if (!(error instanceof Invalid)) return leave({ status: 'failed', error: messageOf(error), ...this.#shared() });
      const { key, message: reason, allowed } = error;
      return leave({ status: 'invalid', key, reason, ...(allowed && { allowed }), ...this.#shared(key ?? undefined) });
    }
  }
}

/** Reads and validates an answer. With neither an answer nor a problem, there was nothing to read. */
async function accept(f: Spec, { value, problem }: Strict, answers: Answers): Promise<{ answer?: Answer; problem?: string }> {
  if (problem) throw new Invalid(f.key, problem, allowedFor(f, answers));
  if (value === undefined) return {};
  const parsed = parse(f, value, answers);
  if ('problem' in parsed) return parsed;
  const answer = f.kind === 'search' ? await verify(f, parsed.answer as Item[], answers) : parsed.answer;
  const reason = await check(f, answer, answers);
  return reason ? { problem: reason } : { answer };
}
