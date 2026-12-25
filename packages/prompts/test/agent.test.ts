import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { test } from 'node:test';
import { fileURLToPath } from 'node:url';

const fixture = fileURLToPath(new URL('agent-fixture.ts', import.meta.url));

/** Runs the program without a terminal. Whatever happens, stdout must be exactly one line of JSON. */
function agent(args: string[], env: Record<string, string> = {}) {
  const run = spawnSync(process.execPath, ['--import', 'tsx', fixture, ...args, '--agent'], { encoding: 'utf8', env: { ...process.env, ...env } });
  assert.match(run.stdout, /^[^\n]+\n$/, `stdout: ${run.stdout}\nstderr: ${run.stderr}`);
  const reply = JSON.parse(run.stdout);
  assert.equal(reply.version, 1);
  return { ...reply, code: run.status, stderr: run.stderr, raw: run.stdout + run.stderr };
}
const answers = (value: object) => ['--answers', JSON.stringify(value)];
const all = { lang: 'TypeScript', packages: ['zod'], git: true };

test('needs_input: the next field and its options', () => {
  const r = agent(['create']);
  assert.deepEqual([r.status, r.code], ['needs_input', 0]);
  assert.deepEqual(r.field, { key: 'lang', type: 'select', options: [{ value: 'TypeScript' }, { value: 'JavaScript' }] });
  assert.deepEqual(r.answers, {});
  assert.equal(r.sentence, 'Create a …');
  assert.match(r.stderr, /a banner/);
});

test('needs_input: --query looks up search options', () => {
  const r = agent(['create', ...answers({ lang: 'TypeScript' }), '--query', '{"packages":"zo"}']);
  assert.deepEqual([r.status, r.code], ['needs_input', 0]);
  assert.equal(r.field.query, 'zo');
  assert.deepEqual(r.field.options, [{ value: 'zod' }]);
  assert.deepEqual(r.answers, { lang: 'TypeScript' });
  const failed = agent(['create', ...answers({ lang: 'TypeScript' }), '--query', '{"packages":"offline"}']);
  assert.equal(failed.code, 1);
  assert.match(failed.raw, /no network/);
});

test('ready: everything is answered, and nothing ran', () => {
  const r = agent(['create', ...answers(all)]);
  assert.deepEqual([r.status, r.code], ['ready', 0]);
  assert.deepEqual(r.answers, all);
  assert.equal(r.sentence, 'Create a TypeScript app with zod, with git');
  assert.doesNotMatch(r.stderr, /printed during work/);
});

test('done: --yes runs the work, and its output goes to stderr', () => {
  const r = agent(['create', ...answers(all), '--yes']);
  assert.deepEqual([r.status, r.code], ['done', 0]);
  assert.deepEqual(r.result, { path: './TypeScript' });
  for (const line of ['printed during work', 'writing files', 'next: cd']) assert.ok(r.stderr.includes(line), line);
});

test('failed: the work threw', () => {
  const r = agent(['create', ...answers(all), '--yes'], { FAIL: '1' });
  assert.deepEqual([r.status, r.code, r.error], ['failed', 1, 'disk full']);
  assert.deepEqual(r.log, ['writing files']);
});

test('without work: done when the program ends, failed when it throws', () => {
  const ok = agent(['plain', ...answers({ size: 's' }), '--yes']);
  assert.deepEqual([ok.status, ok.code], ['done', 0]);
  const bad = agent(['plain', ...answers({ size: 's' }), '--yes'], { FAIL: '1' });
  assert.deepEqual([bad.status, bad.code, bad.error], ['failed', 1, 'cannot use s']);
});

test('invalid: the key, the reason and what is allowed', () => {
  const wrong = agent(['create', ...answers({ lang: 'Ruby' })]);
  assert.deepEqual([wrong.status, wrong.code, wrong.key], ['invalid', 1, 'lang']);
  assert.deepEqual(wrong.allowed, ['TypeScript', 'JavaScript']);
  assert.ok(wrong.reason);

  const madeUp = agent(['create', ...answers({ ...all, packages: ['zodd'] })]);
  assert.deepEqual([madeUp.status, madeUp.key], ['invalid', 'packages']);
  const unknown = agent(['create', ...answers({ language: 'TypeScript' })]);
  assert.deepEqual([unknown.status, unknown.key], ['invalid', 'language']);
  assert.equal(agent(['create', '--answers', '{oops']).status, 'invalid');
  assert.equal(agent(['create', '--answers']).status, 'invalid');
  assert.equal(agent(['create', ...answers({ ...all, git: 'maybe' })]).key, 'git');

  const taken = agent(['publish', ...answers({ name: 'taken' })]);
  assert.deepEqual([taken.key, taken.reason], ['name', 'that name is taken']);
  assert.equal(agent(['publish', ...answers({ name: 'x', day: '2025-01-01' })]).key, 'day');
});

test('needs_human: a command for a person, with the answers filled in', () => {
  const given = { name: "it's mine", day: '2026-12-25' };
  const r = agent(['publish', ...answers(given)]);
  assert.deepEqual([r.status, r.code, r.field.key], ['needs_human', 0, 'token']);
  assert.equal(r.command, `my-cli publish --answers '${JSON.stringify(given).replaceAll("'", "'\\''")}'`);

  const sure = agent(['publish', ...answers(given)], { TEST_TOKEN: 'hunter2' });
  assert.deepEqual([sure.status, sure.field.key], ['needs_human', 'sure']);
  assert.doesNotMatch(sure.raw, /hunter2/);
  const cheat = agent(['publish', ...answers({ ...given, sure: true })], { TEST_TOKEN: 'hunter2' });
  assert.deepEqual([cheat.status, cheat.key], ['invalid', 'sure']);
  assert.equal(agent(['publish', ...answers(given), '--sure'], { TEST_TOKEN: 'hunter2' }).status, 'invalid');
});

test('passwords: only from the environment, and never printed', () => {
  const sent = agent(['secret', ...answers({ token: 'hunter2' })]);
  assert.deepEqual([sent.status, sent.key], ['invalid', 'token']);
  assert.match(sent.reason, /TEST_TOKEN/);
  const done = agent(['secret', '--yes'], { TEST_TOKEN: 'hunter2' });
  assert.deepEqual([done.status, done.answers], ['done', {}]);
  for (const r of [sent, done]) assert.doesNotMatch(r.raw, /hunter2/);
});

test('numbers: the bounds are described, and answers are real numbers', () => {
  assert.deepEqual(agent(['port']).field, { key: 'port', type: 'number', hint: '1 to 65535', min: 1, max: 65535, step: 1 });
  assert.deepEqual(agent(['port', ...answers({ port: 3000 }), '--yes']).answers, { port: 3000 });
  assert.deepEqual(agent(['port', '--port', '3000', '--yes']).answers, { port: 3000 });
  assert.equal(agent(['port', ...answers({ port: 70000 })]).reason, 'use 1 to 65535');
  assert.equal(agent(['port', ...answers({ port: [1] })]).reason, 'needs a number');
});

test('optional: null skips a field, and stays in the answers', () => {
  assert.equal(agent(['optional']).field.optional, true);
  const r = agent(['optional', ...answers({ limit: null, due: null })]);
  assert.deepEqual([r.status, r.answers], ['needs_human', { limit: null, due: null }]);
  assert.match(r.command, /"due":null/); // the person is not asked again
  assert.match(r.sentence, /all orders, due whenever/);
  assert.equal(agent(['port', ...answers({ port: null })]).status, 'invalid');
});

test('a single choice cannot be skipped', () => {
  assert.equal(agent(['required']).field.optional, undefined);
  assert.equal(agent(['required', ...answers({ size: null })]).status, 'invalid');
});

test('without --agent and without a terminal, the message mentions --agent', () => {
  const run = spawnSync(process.execPath, ['--import', 'tsx', fixture, 'create'], { encoding: 'utf8' });
  assert.equal(run.status, 1);
  assert.match(run.stderr, /--agent/);
});

test('flow: one question at a time, and steps only with --yes', () => {
  const first = agent(['flow']);
  assert.deepEqual([first.status, first.field.key], ['needs_input', 'lang']);
  const branch = agent(['flow', ...answers({ lang: 'ts' })]);
  assert.deepEqual([branch.field.key, branch.field.label], ['strict', 'Strict mode?']);
  const ready = agent(['flow', ...answers({ lang: 'js', strict: true })]);
  assert.deepEqual([ready.status, ready.step, ready.unused], ['ready', 'create', ['strict']]);
  assert.doesNotMatch(ready.stderr, /creating/);
  assert.deepEqual([agent(['flow', ...answers({ lang: 'go' })]).status], ['invalid']);
});

test('flow: finished steps are handed back, and do not run again', () => {
  const next = agent(['flow', ...answers({ lang: 'js' }), '--yes']);
  assert.deepEqual([next.status, next.field.key, next.completed], ['needs_input', 'name', { create: { path: './js' } }]);
  assert.match(next.stderr, /creating/);

  const sent = [...answers({ lang: 'js', name: 'x' }), '--completed', JSON.stringify(next.completed)];
  const failed = agent(['flow', ...sent, '--yes'], { FAIL: '1' });
  assert.deepEqual([failed.status, failed.code, failed.step, failed.error], ['failed', 1, 'publish', 'disk full']);
  assert.deepEqual(failed.completed, next.completed);
  assert.doesNotMatch(failed.stderr, /creating/);

  const human = agent(['flow', ...sent, '--yes']);
  assert.equal(human.status, 'needs_human');
  assert.equal(human.command, `my-cli flow --answers '{"lang":"js","name":"x"}' --completed '{"create":{"path":"./js"},"publish":null}'`);

  const done = agent(['flow', ...sent, '--yes'], { TEST_TOKEN: 'hunter2' });
  assert.deepEqual([done.status, done.result], ['done', { path: './js', name: 'x' }]);
  assert.match(done.stderr, /after \.\/js/);
  assert.doesNotMatch(done.raw, /hunter2/);
});
