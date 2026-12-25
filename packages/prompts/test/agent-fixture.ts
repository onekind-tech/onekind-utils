// A program for agent.test.ts to drive.
import { confirm, createPrompts, date, number, password, search, select, text } from '../src/index.ts';

const { ask, flow, spinner } = createPrompts({ agent: { command: 'my-cli' } });
const PACKAGES = ['hono', 'zod', 'zustand'];
const find = async (query: string) => {
  if (query === 'offline') throw new Error('no network');
  return PACKAGES.filter((name) => name.includes(query));
};
console.log('a banner');

const program = process.argv[2];
if (program === 'create') {
  const { result } = await ask('Create a {lang} app with {packages}, {git}', {
    lang: ['TypeScript', 'JavaScript'],
    packages: search(find, { multiple: true }),
    git: confirm('with git', 'without git', { default: true }),
  }).run(async ({ lang }, { log }) => {
    console.log('printed during work');
    log('writing files');
    await spinner('Installing', async () => {});
    if (process.env.FAIL) throw new Error('disk full');
    return { path: `./${lang}` };
  });
  console.log('next: cd', result.path);
} else if (program === 'publish') {
  await ask('Publish {name} on {day} using {token}, {sure}', {
    name: text({ validate: async (value) => (value === 'taken' ? 'that name is taken' : undefined) }),
    day: date({ min: '2026-01-01' }),
    token: password({ env: 'TEST_TOKEN' }),
    sure: confirm('for real', 'as a dry run', { by: 'human' }),
  }).run(async () => {});
} else if (program === 'secret') {
  await ask('Log in with {token}', { token: password({ env: 'TEST_TOKEN' }) }).run(async () => {});
} else if (program === 'flow') {
  const out = await flow(async (f) => {
    const lang = await f.select('lang', ['ts', 'js']);
    if (lang === 'ts') await f.confirm('strict', 'Strict mode?');
    const { path } = await f.step('create', () => {
      console.log('creating');
      return { path: `./${lang}` };
    });
    const name = await f.text('name');
    await f.step('publish', () => { if (process.env.FAIL) throw new Error('disk full'); });
    await f.password('token', 'Token', { env: 'TEST_TOKEN' });
    return { path, name };
  });
  console.log('after', out.path);
} else if (program === 'port') {
  await ask('Start on port {port}', { port: number({ min: 1, max: 65535 }) });
} else if (program === 'required') {
  // Not allowed by the types, but JavaScript programs can still write it.
  await ask('Pick {size}', { size: select(['s', 'm'], { empty: 'none' } as object) });
} else if (program === 'optional') {
  await ask('Export {limit} orders, due {due}, {sure}', { limit: number({ empty: 'all' }), due: date({ empty: 'whenever' }), sure: confirm('really', 'not', { by: 'human' }) });
} else if (program === 'plain') {
  const { size } = await ask('Pick {size}', { size: select(['s', 'm']) });
  if (process.env.FAIL) throw new Error(`cannot use ${size}`);
}
