import assert from 'node:assert/strict';
import { test } from 'node:test';
import { spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { ask, confirm, date, dateRange, number, password, search, text, type FieldInput } from '../src/index.ts';
import { fromISO, suggest } from '../src/dates.ts';
import { specOf, type Spec } from '../src/fields.ts';
import { givenFrom } from '../src/flags.ts';
import { initial, join, press, receive, slot, valuesOf, type State } from '../src/state.ts';

const specs = (fields: Record<string, FieldInput>) => Object.entries(fields).map(([key, input]) => specOf(key, input));
const begin = (fields: Record<string, FieldInput>) => {
  const list = specs(fields);
  return initial({ texts: ['Do ', ...list.map(() => ' ')], fields: list, review: true });
};
const keys = (s: State, ...names: string[]) => names.reduce((x, name) => press(x, { name }), s);
const type = (s: State, value: string) => press(s, { name: 'text', text: value });
const list = () => begin({ p: search(() => [] as string[], { multiple: true }) });

test('an old response never replaces a newer one', () => {
  let s = type(type(list(), 'z'), 'o');
  s = receive(s, 'zo', ['zod']);
  assert.equal(receive(s, 'z', ['zebra']), s);
});

test('fresh results do not swap the word already completed in the slot', () => {
  const s = type(receive(list(), '', ['zod']), 'z');
  assert.equal(slot(s)?.label, 'zod');
  assert.equal(slot(receive(s, 'z', ['zebra', 'zod']))?.label, 'zod');
});

test('backspace takes words back out only when nothing is typed', () => {
  let s = keys(receive(list(), '', ['hono', 'zod']), 'down', 'space');
  s = keys(type(s, 'z'), 'backspace');
  assert.deepEqual(s.picks.map((p) => p.label), ['hono']);
  assert.deepEqual(keys(s, 'backspace').picks, []);
});

test('two fast picks for the same query do not duplicate a word', () => {
  let s = keys(type(list(), 'zod'), 'space');
  s = keys(type(s, 'zod'), 'space');
  s = receive(s, 'zod', ['zod']);
  assert.equal(s.picks.filter((p) => p.label === 'zod').length, 1);
});

test('leaving an edited answer without enter: text keeps its answer', () => {
  let s = keys(type(begin({ a: ['x', 'y'], b: text() }), 'x'), 'return');
  s = keys(type(s, 'hi'), 'return', 'left');
  s = keys(type(s, '!'), 'escape');
  assert.equal(valuesOf(s).b, 'hi');
});

test('lists read naturally', () => {
  assert.deepEqual(
    [[], ['a'], ['a', 'b'], ['a', 'b', 'c'], ['a', 'b', 'c', 'd', 'e', 'f']].map((words) => join(words)),
    ['', 'a', 'a and b', 'a, b and c', 'a, b and 4 more'],
  );
});

test('flags', () => {
  const fields = specs({ appLang: ['ts'], packages: search(() => [] as string[], { multiple: true }), git: confirm('y', 'n'), token: password() });
  const given = givenFrom(fields, ['build', '--app-lang=ts', '--packages', 'a, b', '--packages=c', '--no-git', '--token', 'x', '--port', '80']);
  assert.deepEqual(given.map((g) => g.value), ['ts', ['a', 'b', 'c'], false, undefined]);
  assert.match(given[3]!.problem!, /not read from flags/);
  assert.match(givenFrom(fields, ['--app-lang'])[0]!.problem!, /needs a value/);
});

test('numbers: typed, changed with the arrows, and kept within bounds', () => {
  const one = (options = {}) => begin({ n: number(options), z: text() });
  const answer = (s: State) => valuesOf(keys(s, 'return')).n;
  const problem = (s: State) => keys(s, 'return').problem;
  assert.equal(answer(type(one(), ' 007 ')), 7);
  assert.equal(answer(type(one(), '-5')), -5);
  assert.equal(problem(one()), 'needs an answer');
  for (const words of ['abc', '1,000', '1e', '0x10', '-']) assert.equal(problem(type(one(), words)), 'use a number', words);
  for (const words of ['1.5', '12345678901234567890', '1' + '0'.repeat(22)]) assert.equal(problem(type(one(), words)), 'use a whole number', words);
  assert.equal(problem(type(one({ min: 1, max: 10 }), '11')), 'use 1 to 10');
  assert.equal(problem(type(one({ min: 1 }), '0')), 'use 1 or more');
  assert.equal(problem(type(one({ max: 9 }), '10')), 'use 9 or less');

  assert.equal(answer(keys(one({ min: 3 }), 'up')), 3); // starts at the nearest one allowed
  assert.equal(answer(keys(one({ min: 3 }), 'up', 'up', 'up', 'down')), 4);
  assert.equal(answer(keys(type(one({ max: 10 }), '10'), 'up')), 10);
  assert.equal(answer(keys(type(one({ step: 0.1 }), '0.1'), 'up', 'up')), 0.3);
  assert.equal(answer(type(one({ step: 1e-7 }), '0.0000001')), 1e-7);
  assert.equal(problem(keys(type(one(), 'abc'), 'up')), 'use a number'); // typing never vanishes

  const given = givenFrom(specs({ n: number(), m: number({ default: 0 }) }), ['--n=-5']);
  const s = initial({ texts: ['', ' ', ''], fields: specs({ n: number(), m: number({ default: 0 }) }), review: true }, given);
  assert.deepEqual([s.phase, valuesOf(s)], ['review', { n: -5, m: 0 }]);
});

test('optional numbers and dates', () => {
  const fields = { n: number({ min: 1, empty: 'all' }), r: dateRange({ empty: 'ever' }), d: date({ empty: 'whenever' }) };
  const skipped = keys(begin(fields), 'return', 'return', 'return');
  assert.equal(skipped.phase, 'review');
  assert.deepEqual(valuesOf(skipped), { n: undefined, r: undefined, d: undefined });
  assert.equal(slot(keys(skipped, 'left'))?.label, 'whenever'); // still the choice when edited

  const day = keys(begin(fields), 'return', 'return', 'down');
  assert.match(slot(day)!.hint, /today/);
  const picked = keys(day, 'return', 'left');
  assert.match(slot(picked)!.hint, /today/);
  assert.equal(slot(keys(picked, 'up'))?.label, 'whenever');
  assert.equal(slot(keys(type(picked, 'tom'), 'clear'))?.label, 'whenever');
  assert.equal(valuesOf(keys(type(begin(fields), '5'), 'return')).n, 5);

  const list = specs(fields);
  const given = givenFrom(list, ['--n=', '--r=', '--d', '2026-12-25']);
  assert.deepEqual(valuesOf(initial({ texts: ['', '', '', ''], fields: list, review: true }, given)), { n: undefined, r: undefined, d: '2026-12-25' });
  assert.equal(slot(begin({ d: date({ min: '2090-01-01', empty: 'whenever' }) }))?.label, 'whenever');
});

test('text from flags is trimmed, as when it is typed', () => {
  const fields = specs({ a: text(), b: text() });
  const s = initial({ texts: ['', ' ', ''], fields, review: true }, givenFrom(fields, ['--a', ' hi ', '--b', '   ']));
  assert.deepEqual(valuesOf(s), { a: 'hi' });
  assert.equal(s.problem, '--b: needs an answer');
});

test('mistakes by authors are clear errors', () => {
  const loose = ask as (sentence: string, fields: object) => unknown;
  assert.throws(() => loose('{a} and {a}', { a: text() }), /{a} appears twice/);
  assert.throws(() => loose('Hello {nme}', { name: text() }), /there is no field called "nme"/);
  assert.throws(() => loose('Hello {a}', { a: text(), b: text() }), /"b" is not in the sentence/);
  assert.throws(() => loose('Hello', {}), /at least one word/);
});

test('without a terminal: questions explain in one line, tasks print plainly to stderr', () => {
  const run = (name: string) => spawnSync(process.execPath, ['--import', 'tsx', fileURLToPath(new URL('./fixtures.ts', import.meta.url)), name], { encoding: 'utf8' });
  const asked = run('one');
  assert.equal(asked.status, 1);
  assert.match(asked.stderr, /^This command asks questions.*\n$/);
  const task = run('spinner');
  assert.equal(task.status, 0);
  assert.equal(task.stdout, 'GOT 3\n');
  assert.match(task.stderr, /^Installing\.\.\.\n  fetching hono\nDone: Installed 3 packages \(0\.\ds\)\n$/);
});

// Friday 25 December 2026
const now = fromISO('2026-12-25')!;
const read = (kind: 'date' | 'dateRange', words: string) => suggest({ key: 'x', kind, days: { now } } as Spec, words).map((i) => i.value);

test('dates as people write them', () => {
  const cases: [string, ...string[]][] = [
    ['tod', '2026-12-25'], ['tomorrow', '2026-12-26'], ['+3', '2026-12-28'], ['2 weeks ago', '2026-12-11'],
    ['in 2 months', '2027-02-25'], ['fri', '2026-12-25', '2026-12-18'], ['next fri', '2027-01-01'], ['last fri', '2026-12-18'],
    ['3 mar', '2027-03-03', '2026-03-03'], ['mar 3 2028', '2028-03-03'], ['3rd', '2027-01-03', '2026-12-03'],
    ['31', '2026-12-31', '2026-10-31'], ['3/4/2027', '2027-04-03', '2027-03-04'], ['2027-02-29'], ['30 feb'], ['hello'], ['29 feb 2028', '2028-02-29'],
  ];
  for (const [words, ...days] of cases) assert.deepEqual(read('date', words), days, words);
});

test('ranges as people write them', () => {
  assert.equal(read('dateRange', 'last 14 days')[0], '2026-12-12/2026-12-25');
  assert.equal(read('dateRange', 'next 7 days')[0], '2026-12-26/2027-01-01');
  assert.equal(read('dateRange', 'this week')[0], '2026-12-21/2026-12-27');
  assert.equal(read('dateRange', 'last month')[0], '2026-11-01/2026-11-30');
  assert.equal(read('dateRange', 'since 1 dec')[0], '2026-12-01/2026-12-25');
  assert.equal(read('dateRange', '3 to 12 dec')[0], '2026-12-03/2026-12-12');
  assert.equal(read('dateRange', '28 dec to 3 jan')[0], '2026-12-28/2027-01-03');
  assert.equal(read('dateRange', '2026-12-01..2026-12-25')[0], '2026-12-01/2026-12-25');
  assert.deepEqual(read('dateRange', 'whenever'), []);
});
