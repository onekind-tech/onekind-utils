// Small programs that the terminal tests run: node fixtures.ts <name> [flags]
import { setTimeout as sleep } from 'node:timers/promises';
import { ask, CancelError, confirm, date, dateRange, flow, number, password, progress, search, select, spinner, text } from '../src/index.ts';

const NAMES = ['hono', 'zod', 'drizzle', 'vitest', 'react', 'tailwindcss', 'stripe', 'prisma', 'pino'];
let failures = 0;
async function find(query: string, { signal }: { signal: AbortSignal }) {
  await sleep(query === 'z' ? 500 : 150, undefined, { signal });
  if (query === 'error' && failures++ === 0) throw new Error('the registry did not respond');
  return NAMES.filter((n) => n.includes(query)).slice(0, query ? 99 : 8).map((value) => ({ value, hint: `about ${value}` }));
}
const flags = process.argv.slice(3);
const app = (options = {}) => ask(`Create a {lang} app
  with   {packages}, deployed {target}`, {
  lang: ['TypeScript', 'JavaScript'],
  packages: search(find, { multiple: true, empty: 'no packages' }),
  target: { vercel: 'to Vercel', none: 'nowhere' },
}, { flags, ...options });
const print = (value: unknown) => console.log(`GOT ${JSON.stringify(value)}`);
/** Slow to answer, like a request. Accepts anything but "taken" and "offline". */
const isFree = async (name: string) => {
  await sleep(300);
  if (name === 'offline') throw new Error('no connection');
  return name === 'taken' ? 'that name is taken' : undefined;
};

const fixtures: Record<string, () => Promise<unknown>> = {
  app: async () => print(await app()),
  work: async () => app().run(async (_, { log, progress }) => {
    log('first line'); log('\x1b[31msecond\x1b[2J line\x07'); progress(0.5);
    await sleep(700);
  }, { doing: 'Creating', done: 'Created' }),
  fail: async () => {
    let tries = 0;
    await app().run(async (_, { log }) => {
      log('contacting server');
      await sleep(100);
      if (tries++ === 0) throw new Error('disk full');
    }, { done: () => 'Made a {lang} app {v2}' });
  },
  noisy: async () => {
    const { result } = await app().run(async () => {
      console.log('from a library');
      await sleep(150);
      console.error('a warning');
      process.stdout.write('no newline');
      await sleep(150);
      return 7;
    });
    console.log(`after ${result}`);
  },
  silent: async () => { await app().run(() => {}, { done: false }); console.log('MINE'); },
  inputs: async () => print(await ask('Publish {name} {tag} using {token}', {
    name: text({ hint: 'lowercase', validate: (v) => (/^[a-z-]+$/.test(v) ? undefined : 'use lowercase') }),
    tag: confirm('tagged', 'untagged'),
    token: password(),
  }, { flags })),
  one: async () => print(await ask('Hello {name}!', { name: text() }, { flags })),
  slowcheck: async () => print(await ask('Claim {name} as {role}', { name: text({ validate: isFree }), role: ['owner', 'guest'] }, { flags })),
  branch: async () => print(await ask('Use {lang} with {tool} in {dir}', {
    lang: ['ts', 'js'],
    tool: select((a) => (a.lang === 'ts' ? ['tsc', 'esbuild'] : ['esbuild', 'babel'])),
    dir: text(),
  }, { flags })),
  long: async () => print(await ask('Pick {n}', { n: [...Array(30).keys()].map((n) => ({ value: n, label: `item ${n}`, disabled: n === 1 })) }, { flags })),
  sourced: async () => print(await ask('Create a {lang} app', { lang: select(['ts', 'js'], { default: 'ts', source: 'found tsconfig.json' }) }, { flags })),
  hostile: async () => print(await ask('Pick {x}', { x: [{ value: 'a', label: 'sa\x1b[2Jfe', hint: 'o\x1b]0;title\x07k' }, 'b'] }, { flags })),
  dates: async () => print(await ask('Export orders from {period}, due {due}', { period: dateRange(), due: date() }, { flags })),
  limited: async () => print(await ask('Due {due}', { due: date({ min: '2030-05-10', max: '2030-05-12' }) }, { flags })),
  port: async () => print(await ask('Start on port {port} with {ratio}', { port: number({ min: 1, max: 65535 }), ratio: number({ step: 0.1 }) }, { flags })),
  optional: async () => print(await ask('Export {limit} orders {when} due {due}', { limit: number({ min: 1, empty: 'all' }), when: dateRange({ empty: 'ever' }), due: date({ empty: 'whenever' }) }, { flags })),
  cancel: async () => app({ onCancel: 'throw' }).then(print, (e) => console.log(`CAUGHT ${e instanceof CancelError}`)),
  crash: async () => { setTimeout(() => { throw new Error('boom'); }, 700); await app(); },
  badvalidate: async () => ask('Hello {name}', { name: text({ validate: () => { throw new Error('author bug'); } }) }),
  twice: async () => { print(await ask('First {a}', { a: text() })); print(await ask('Second {b}', { b: text() })); },
  spinner: async () => print(await spinner('Installing', async ({ log }) => { log('fetching hono'); await sleep(600); return 3; }, { done: (n) => `Installed {${n}} packages` })),
  progress: async () => {
    await progress('Uploading', async ({ advance }) => { for (let i = 0; i < 4; i++) { await sleep(200); advance(); } }, { total: 4, done: 'Uploaded' });
  },
  setup: async () => {
    let installs = 0;
    let tries = 0;
    print(await flow(async (f) => {
      const lang = await f.select('lang', ['ts', 'js', 'go']);
      const strict = lang === 'ts' ? await f.confirm('strict', 'Strict mode?') : undefined;
      const tool = await f.select('tool', lang === 'go' ? ['make'] : ['esbuild', 'rollup'], { label: 'build with' });
      const got = await f.step('tool', async ({ log }) => {
        log('fetching');
        await sleep(300);
        if (process.env.FAIL && tries++ === 0) throw new Error('disk full');
        return ++installs;
      }, { done: (n) => `Installed {${n}} time` });
      const name = await f.text('name', 'Project name', { validate: (v) => (v === 'bad' ? 'not that' : undefined) });
      const git = await f.confirm('git');
      return { lang, strict, tool, got, name, git };
    }, { flags, ...(process.env.DONE && { done: process.env.DONE }) }));
  },
  rows: async () => print(await flow(async (f) => {
    const out: string[] = [];
    for (let i = 0; i < 20; i++) out.push(await f.select(`q${i}`, ['a', 'b']));
    return out.length;
  }, { flags })),
  forgot: async () => flow(async (f) => { void f.text('a'); }).catch((e) => console.log(`CAUGHT ${e.message}`)),
  slowcode: async () => print(await flow(async (f) => {
    const a = await f.text('a');
    await sleep(400);
    return { a, b: await f.text('b') };
  }, { flags })),
  failing: async () => spinner('Installing', async ({ log }) => { log('step one\nstep two'); await sleep(50); throw new Error('disk full'); })
    .catch((e) => console.log(`CAUGHT ${e.message}`)),
};
await fixtures[process.argv[2]!]!();
