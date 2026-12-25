// Checked by the type checker, never run.
import { ask, confirm, createPrompts, date, dateRange, number, password, progress, search, select, spinner, text, Theme, flow } from '../src/index.ts';

type Same<A, B> = (<T>() => T extends A ? 1 : 2) extends (<T>() => T extends B ? 1 : 2) ? true : false;
const same = <A, B>(_: Same<A, B>) => {};
const find = async (_: string) => ['a'];

const answers = await ask('A {lang} {packages} {name} {token} {git} {port} {extras} {one} {target} {due} {period} {strict} {size}', {
  lang: ['TypeScript', 'JavaScript'],
  packages: search(find, { multiple: true, empty: 'none' }),
  name: text(),
  token: password(),
  git: confirm('yes', 'no'),
  port: [{ value: 80, label: 'web' }, { value: 22 }],
  extras: select(['x', 'y'], { multiple: true }),
  one: search(find),
  target: { vercel: 'to Vercel', none: 'nowhere' },
  due: date({ min: '2026-01-01' }),
  period: dateRange({ default: { from: '2026-01-01', to: '2026-01-31' } }),
  size: number({ min: 1, default: 3, validate: (n) => (n.toFixed() ? undefined : 'no') }),
  strict: select(['on', 'off'], { default: 'on', validate: async (v) => (v === 'on' ? undefined : 'no') }),
});
same<typeof answers.lang, 'TypeScript' | 'JavaScript'>(true);
same<typeof answers.packages, string[]>(true);
same<typeof answers.name, string>(true);
same<typeof answers.token, string>(true);
same<typeof answers.git, boolean>(true);
same<typeof answers.port, 80 | 22>(true);
same<typeof answers.extras, ('x' | 'y')[]>(true);
same<typeof answers.one, string>(true);
same<typeof answers.target, 'vercel' | 'none'>(true);
same<typeof answers.due, string>(true);
same<typeof answers.period, { from: string; to: string }>(true);
same<typeof answers.size, number>(true);
const skippable = await ask('{limit} {day} {days} {plain}', { limit: number({ empty: 'all' }), day: date({ empty: 'whenever' }), days: dateRange({ empty: 'ever' }), plain: date() });
same<typeof skippable, { limit: number | undefined; day: string | undefined; days: { from: string; to: string } | undefined; plain: string }>(true);
// @ts-expect-error a default must be a number
number({ default: '3' });
same<typeof answers.strict, 'on' | 'off'>(true);
// @ts-expect-error unknown keys are not answers
answers.nope;
// @ts-expect-error a default must be one of the choices
select(['ts', 'js'], { default: 'py' });
// @ts-expect-error a single choice cannot be skipped
select(['ts', 'js'], { empty: 'none' });
// @ts-expect-error nor can a single result
search(find, { empty: 'none' });
// @ts-expect-error a word without a field
ask('Hello {name} from {place}', { name: text() });
// @ts-expect-error a field without a word
ask('Hello {name}', { name: text(), place: text() });
// @ts-expect-error a typo in the sentence
ask('Hello {nme}', { name: text() });
// A sentence only known at run time, such as a translation, is checked at run time.
const translated: string = 'Hallo {name}';
same<Awaited<ReturnType<typeof hello>>['name'], string>(true);
async function hello() { return await ask(translated, { name: text() }); }

const outcome = await ask('Go {lang}', { lang: ['ts', 'js'] }).run(async ({ lang }) => ({ id: 1, lang }), {
  done: (a, result) => `${a.lang} ${result.id}`,
});
same<typeof outcome.result, { id: number; lang: 'ts' | 'js' }>(true);
const count = await spinner('Counting', async () => 3, { done: (n) => `${n.toFixed()} found` });
same<typeof count, number>(true);
await progress('Copying', ({ advance }) => advance(), { total: 3 });

const mine = createPrompts({ theme: 'ocean' });
const themed = await mine.ask('Go {lang}', { lang: ['ts', 'js'] });
same<typeof themed.lang, 'ts' | 'js'>(true);
// @ts-expect-error not a theme
createPrompts({ theme: 'oceon' });
createPrompts({ theme: { accent: ['#ffb86c', '#ff5555'], success: '#50fa7b' } });
// @ts-expect-error not a theme, and not a colour
createPrompts({ theme: { accent: 'oceon' } });
// @ts-expect-error colours start with #
createPrompts({ theme: { success: 'green' } });
createPrompts({ theme: Theme.Ocean });
createPrompts({ theme: { accent: Theme.Mono, motion: false } });
// @ts-expect-error no such theme
createPrompts({ theme: Theme.Oceon });

const flowed = await flow(async (f) => {
  const lang = await f.select('lang', ['ts', 'js']);
  same<typeof lang, 'ts' | 'js'>(true);
  const many = await f.select('many', [1, 2], { multiple: true });
  same<typeof many, (1 | 2)[]>(true);
  const target = await f.select('target', { vercel: 'to Vercel', none: 'nowhere' }, { label: 'Deploy' });
  same<typeof target, 'vercel' | 'none'>(true);
  const found = await f.search('found', async (): Promise<string[]> => [], { multiple: true });
  same<typeof found, string[]>(true);
  const age = await f.number('age', 'Your age', { min: 0 });
  same<typeof age, number>(true);
  const day = await f.date('day', 'Day', { empty: 'whenever' });
  same<typeof day, string | undefined>(true);
  const size = await f.step('size', async () => 3, { done: (n) => n.toFixed() });
  same<typeof size, number>(true);
  // @ts-expect-error the default must be one of the choices
  await f.select('x', ['ts', 'js'], { default: 'go' });
  return { lang, strict: await f.confirm('strict', 'Strict mode?') };
});
same<typeof flowed, { lang: 'ts' | 'js'; strict: boolean }>(true);
