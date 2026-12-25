import assert from 'node:assert/strict';
import { afterEach, test } from 'node:test';
import { KEY, start } from './terminal.ts';

let t: Awaited<ReturnType<typeof start>>;
afterEach(() => t?.kill());

test('branches, runs a step once, and returns what the code returns', async () => {
  t = await start('setup', { cols: 100 });
  assert.match(t.screen(), /lang +▐ts▌/);
  await t.type(KEY.enter);
  assert.match(t.screen(), /Strict mode\? +▐yes▌/);
  await t.type(KEY.enter, KEY.enter);
  await t.until('enter run');
  assert.match(t.screen(), /lang +ts\n +Strict mode\? +yes\n +build with +esbuild/);
  await t.type(KEY.enter);
  await t.until('fetching');
  await t.until(/✓ Installed 1 time/);
  await t.type('app', KEY.enter, 'n', KEY.enter);
  await t.until('enter confirm');
  await t.type(KEY.enter);
  assert.equal(await t.exit(), 0);
  assert.match(t.screen(), /^ {2}lang +ts\n/); // no blank row above
  assert.match(t.screen(), /✓ Installed 1 time +0\.\ds\n\n +Project name +app\n +git +no\nGOT /);
  assert.match(t.screen(), /GOT {"lang":"ts","strict":true,"tool":"esbuild","got":1,"name":"app","git":false}/);
});

test('changing an earlier answer replays: the branch goes, later answers stay', async () => {
  t = await start('setup');
  await t.type(KEY.enter, 'n', KEY.enter, KEY.down, KEY.enter);
  await t.until('enter run');
  await t.type(KEY.left, KEY.left, KEY.left);
  assert.match(t.screen(), /lang +▐ts▌[^]*Strict mode\? +no\n +build with +rollup/); // later rows stay in sight
  await t.type(KEY.down, KEY.enter);
  await t.until('enter run');
  assert.match(t.screen(), /lang +js\n +build with +rollup/);
  assert.doesNotMatch(t.screen(), /Strict/);

  await t.type(KEY.left, KEY.left, KEY.down, KEY.enter); // go: rollup is no longer a choice
  await t.until('rollup no longer fits');
  assert.match(t.screen(), /build with +▐make▌/);
  await t.type(KEY.left, KEY.up, KEY.up, KEY.enter); // back to ts, whose own answer was remembered
  await t.until(/Strict mode\? +no/);
});

test('a finished step locks what came before it, and does not run again', async () => {
  t = await start('setup', { args: ['--lang', 'js', '--tool', 'esbuild'] });
  assert.match(t.screen(), /lang +js +--lang/);
  await t.type(KEY.enter);
  await t.until('Installed 1 time');
  await t.type(KEY.left);
  assert.match(t.screen(), /finished steps cannot be undone/);
  await t.type('app', KEY.enter, KEY.left, '2', KEY.enter); // edits name, so the code runs again
  await t.until(/Project name +app2/);
  await t.type(KEY.enter, KEY.enter);
  assert.equal(await t.exit(), 0);
  assert.match(t.screen(), /"got":1,"name":"app2"/);
});

test('a failed step can be retried, or its answers edited', async () => {
  t = await start('setup', { args: ['--lang', 'js', '--tool', 'esbuild'], env: { FAIL: '1' } });
  await t.type(KEY.enter);
  await t.until('disk full');
  assert.match(t.screen(), /enter retry +ctrl\+c quit +← edit/);
  await t.type(KEY.left, KEY.left);
  assert.match(t.screen(), /build with +▐esbuild▌/);
  await t.type(KEY.enter, KEY.enter);
  await t.until('Installed 1 time');
});

test('cancelling keeps the finished steps on screen', async () => {
  t = await start('setup', { args: ['--lang', 'js', '--tool', 'esbuild'] });
  await t.type(KEY.enter);
  await t.until('Installed 1 time');
  await t.type(KEY.ctrlC);
  assert.equal(await t.exit(), 130);
  assert.match(t.screen(), /✓ Installed 1 time[^\n]*\n✗ Cancelled$/);
});

test('typing ahead reaches the next questions, but never confirms a review', async () => {
  t = await start('setup');
  t.child.write('\r\r\r\r\r');
  await t.until('enter run');
  await t.kill();
  t = await start('slowcode');
  t.child.write('one\rtwo');
  await t.until(/b +▐two▌/);
});

test('a finishing line goes below the rows', async () => {
  t = await start('setup', { args: ['--lang=js', '--tool=esbuild', '--name=app', '--git'], env: { DONE: 'Created {name} in {lang}' } });
  await t.type(KEY.enter);
  await t.until('enter confirm');
  await t.type(KEY.enter);
  await t.exit();
  assert.match(t.screen(), /^ {2}lang +js\n[^]*✓ Installed 1 time[^\n]*\n\n +Project name +app\n +git +yes\n\n✓ Created app in js\nGOT /);
});

test('a flow longer than the screen shows the rows nearest to the question', async () => {
  t = await start('rows', { rows: 12, cols: 40 });
  for (let i = 0; i < 15; i++) await t.type(KEY.enter);
  assert.match(t.screen(), /… \d+ more\n/);
  assert.match(t.screen(), /q14 +a\n[^]*q15 +▐a▌/);
  assert.ok(t.term.buffer.active.length <= 12, 'nothing scrolled');
  for (let i = 0; i < 5; i++) await t.type(KEY.enter);
  await t.type(KEY.enter);
  await t.exit();
  for (let i = 0; i < 20; i++) assert.match(t.screen(), new RegExp(`q${i} +a`)); // the end shows all of them
});

test('answers line up with the word in the slot', async () => {
  t = await start('setup');
  const column = (word: string) => t.screen().split('\n').find((line) => line.includes(word))!.indexOf(word);
  const first = column('ts');
  await t.type(KEY.enter);
  assert.equal(column('ts'), first);
  assert.equal(column('yes'), first);
});

test('a forgotten await is reported', async () => {
  t = await start('forgot', { until: 'CAUGHT' });
  assert.match(t.screen(), /Await every call/);
});

test('plain mode', async () => {
  t = await start('setup', { env: { ACCESSIBLE: '1', FAIL: '1' }, until: 'lang, number' });
  await t.type('2\r');
  await t.until('tool, number');
  await t.type('<\r');
  await t.until(/lang, number \[enter keeps js\]/);
  await t.type('1\r');
  await t.until('Strict mode?');
  await t.type('2\r');
  await t.until('tool, number');
  await t.type('1\r');
  await t.until('Press enter to run tool');
  await t.type('\r');
  await t.until('Press enter to retry');
  await t.type('\r');
  await t.until('Done: tool');
  await t.type('app\r');
  await t.until('git, number');
  await t.type('1\r');
  await t.until('Press enter to confirm');
  await t.type('\r');
  assert.equal(await t.exit(), 0);
  assert.match(t.screen(), /"lang":"ts","strict":false,"tool":"esbuild","got":1,"name":"app","git":true/);
});
