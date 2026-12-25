import assert from 'node:assert/strict';
import { afterEach, test } from 'node:test';
import { setTimeout as sleep } from 'node:timers/promises';
import { KEY, start } from './terminal.ts';

let t: Awaited<ReturnType<typeof start>>;
afterEach(() => t?.kill());
const count = (needle: string) => t.screen().split(needle).length - 1;

/** Every mode the prompt turned on is off again, and the cursor is visible. */
function assertRestored() {
  const raw = t.raw();
  assert.ok(raw.lastIndexOf('\x1b[?25h') > raw.lastIndexOf('\x1b[?25l'), 'cursor visible');
  assert.ok(raw.lastIndexOf('\x1b[?2004l') > raw.lastIndexOf('\x1b[?2004h'), 'bracketed paste off');
  assert.ok(raw.lastIndexOf('\x1b[0 q') > raw.lastIndexOf('\x1b[6 q'), 'cursor shape reset');
}

test('answers, goes back, edits in place, and returns the answers', async () => {
  t = await start('app');
  assert.match(t.screen(), /Create a ▐TypeScript▌$/m);
  await t.type(KEY.enter);
  await t.until('about hono');
  await t.type(KEY.down, ' ');
  t.child.write('pino zod\r'); // no pause: neither has results yet
  await t.until('hono, pino and zod, deployed ▐to Vercel▌');
  await t.type(KEY.enter);
  await t.until('enter confirm');
  await t.type(KEY.left, KEY.left, KEY.left, KEY.down);
  assert.match(t.screen(), /Create a ▐JavaScript▌ app with hono, pino and zod, deployed to Vercel/);
  await t.type(KEY.enter, KEY.enter);
  assert.equal(await t.exit(), 0);
  assert.match(t.screen(), /^✓ Create a JavaScript app with hono, pino and zod, deployed to Vercel\nGOT /);
  assert.match(t.screen(), /"packages":\["hono","pino","zod"\]/);
  // The line that stays is not caught halfway through its animation: only answers are coloured.
  const line = t.term.buffer.active.getLine(0)!;
  const at = line.translateToString().indexOf(' app with ');
  for (let x = at; x < at + 10; x++) assert.ok(line.getCell(x)!.isFgDefault(), `column ${x}`);
  assertRestored();
});

test('typing stays live while an earlier pick is still being looked up', async () => {
  t = await start('app');
  await t.type(KEY.enter);
  t.child.write('pino vi');
  await t.until(/pino… and ▐vi/, 150);
  await t.until(/with pino and ▐vitest▌/);
});

test('a pick that matches nothing is taken back, with a reason', async () => {
  t = await start('app');
  await t.type(KEY.enter);
  t.child.write('nope \r');
  await t.until('nothing matches “nope”');
  assert.match(t.screen(), /app with ▐packages…▌/);
});

test('left moves through the query before it goes back; esc goes back at once', async () => {
  t = await start('app');
  await t.type(KEY.enter, 'q', 'q', KEY.left, KEY.left);
  assert.match(t.screen(), /with ▐qq/);
  await t.type(KEY.left);
  assert.match(t.screen(), /▐TypeScript▌/);
  await t.type(KEY.enter, KEY.esc);
  await t.until('▐TypeScript▌', 300);
  await t.type(KEY.enter, KEY.shiftTab);
  assert.match(t.screen(), /▐TypeScript▌/);
});

test('an arrow key split across two reads is not an esc', async () => {
  t = await start('app');
  t.child.write('\x1b');
  await sleep(10);
  t.child.write('[B');
  await t.until('▐JavaScript▌');
});

test('a failed search offers a retry, and a dead end is refused', async () => {
  t = await start('app');
  await t.type(KEY.enter, 'error');
  await t.until('did not respond');
  assert.match(t.screen(), /ctrl\+r retry/);
  await t.type(KEY.ctrlR);
  await t.until('nothing matches');
  await t.type(KEY.enter);
  assert.match(t.screen(), /▐error▌/);
});

test('a multi-line paste stays in the field and accepts nothing', async () => {
  t = await start('one');
  await t.type('\x1b[200~two\r\nlines\n\x1b[201~');
  assert.match(t.screen(), /Hello ▐two lines▌/);
  await t.type(KEY.enter);
  await t.exit();
  assert.match(t.screen(), /GOT {"name":"two lines"}/);
});

test('resizing mid-prompt leaves one intact frame', async () => {
  t = await start('app');
  await t.type(KEY.enter);
  await t.until('about hono');
  await t.type(KEY.down, ' ', KEY.down, ' ', KEY.enter);
  for (const cols of [40, 100, 40, 60]) {
    await t.resize(cols);
    for (const part of ['Create a', 'nowhere', 'enter review']) assert.equal(count(part), 1, t.screen());
  }
});

test('wide characters keep the cursor in the right column', async () => {
  t = await start('one');
  // Windows redraws the screen itself, and the test's terminal takes an emoji to be one column wide.
  await t.type('日本', process.platform === 'win32' ? '語' : '👍');
  assert.equal(t.term.buffer.active.cursorX, '  Hello ▐'.length + 6);
});

test('tab shows more options, and less again', async () => {
  t = await start('long', { rows: 40 });
  assert.match(t.screen(), /item 1 +unavailable/);
  assert.match(t.screen(), /tab show 25 more/);
  assert.doesNotMatch(t.screen(), /item 9/);
  await t.type(KEY.tab);
  assert.match(t.screen(), /item 29/);
  await t.type(KEY.tab);
  assert.doesNotMatch(t.screen(), /item 9/);
  await t.type(KEY.down); // steps over the unavailable one
  assert.match(t.screen(), /▐item 2▌/);
});

test('a list taller than the screen fits', async () => {
  t = await start('long', { rows: 10 });
  await t.type(KEY.tab, KEY.down, KEY.down);
  assert.equal(count('Pick'), 1);
  assert.match(t.screen(), /▐item 3▌/);
});

test('tab spells out a shortened list in the review', async () => {
  t = await start('app', { args: ['--lang=typescript', '--packages=a,b,c,d,e', '--target', 'none'] });
  assert.match(t.screen(), /a, b and 3 more/);
  await t.type(KEY.tab);
  assert.match(t.screen(), /a, b, c, d and e/);
});

test('flags fill fields in advance and can still be edited', async () => {
  t = await start('app', { args: ['--lang', 'javascript', '--packages', 'zod', '--target', 'none', '--unrelated'] });
  assert.match(t.screen(), /Create a JavaScript app with zod, deployed nowhere/);
  assert.match(t.screen(), /JavaScript: --lang/);
  assert.match(t.screen(), /enter confirm/);
  await t.type(KEY.left);
  assert.match(t.screen(), /▐nowhere▌/);
});

test('an invalid flag asks the question and says why', async () => {
  t = await start('app', { args: ['--lang', 'cobol'] });
  assert.match(t.screen(), /▐TypeScript▌/);
  assert.match(t.screen(), /! --lang: “cobol” is not one of TypeScript, JavaScript/);
});

test('defaults open on the review with their source', async () => {
  t = await start('sourced');
  assert.match(t.screen(), /ts: found tsconfig\.json/);
  await t.type(KEY.enter);
  await t.exit();
  assert.match(t.screen(), /GOT {"lang":"ts"}/);
});

test('text, yes/no and password; the password is never printed', async () => {
  t = await start('inputs');
  await t.type('My Lib', KEY.enter);
  assert.match(t.screen(), /! use lowercase/);
  await t.type(KEY.ctrlU, 'my-lib');
  assert.doesNotMatch(t.screen(), /! use/); // gone once valid, before enter
  await t.type(KEY.enter, 'n', KEY.enter, 'hunter2');
  assert.match(t.screen(), /untagged using ▐•{7}▌/);
  await t.type(KEY.enter);
  assert.match(t.screen(), /using •{8}$/m);
  assert.doesNotMatch(t.raw(), /hunter/);
});

test('changing an earlier answer clears a later one that no longer fits', async () => {
  t = await start('branch', { args: ['--lang=ts', '--tool=tsc', '--dir=src'] });
  await t.type(KEY.esc, KEY.esc, KEY.esc, KEY.down, KEY.enter);
  assert.match(t.screen(), /Use js with ▐esbuild▌/);
  assert.match(t.screen(), /! tsc no longer fits/);
  await t.type(KEY.enter);
  assert.match(t.screen(), /Use js with esbuild in src$/m); // straight back to the review: src was kept
});

test('work shows progress and its log, then folds to one line', async () => {
  t = await start('work', { args: ['--lang=typescript', '--packages=', '--target=none'] });
  assert.match(t.screen(), /with no packages/);
  await t.type(KEY.enter);
  await t.until('second line');
  assert.match(t.screen(), /Creating a TypeScript app/);
  assert.match(t.screen(), /50%/);
  await t.type(KEY.tab);
  assert.match(t.screen(), /first line/);
  await t.exit();
  assert.match(t.screen(), /^✓ Created a TypeScript app with no packages, deployed nowhere   \d\.\ds$/);
  assertRestored();
});

test('failed work keeps the sentence, shows the log, and can be retried', async () => {
  t = await start('fail', { args: ['--lang=typescript', '--packages=zod', '--target=none'] });
  await t.type(KEY.enter);
  await t.until('disk full');
  assert.match(t.screen(), /✗ Create a TypeScript app with zod/);
  assert.match(t.screen(), /contacting server/);
  assert.match(t.screen(), /enter retry   ctrl\+c quit/);
  await t.type(KEY.enter);
  await t.exit();
  assert.match(t.screen(), /^✓ Made a TypeScript app v2 /);
  // Words in braces keep the colour of the sentence; the rest is plain.
  const line = t.term.buffer.active.getLine(0)!;
  const isPlain = (word: string) => line.getCell(line.translateToString().indexOf(word))!.isFgDefault();
  assert.deepEqual(['Made', 'TypeScript', 'app', 'v2'].map(isPlain), [true, false, true, false]);
});

test('done: false leaves nothing behind', async () => {
  t = await start('silent', { args: ['--lang=typescript', '--packages=zod', '--target=none'] });
  await t.type(KEY.enter);
  await t.exit();
  assert.equal(t.screen(), 'MINE');
});

test('ctrl+c during a prompt', async () => {
  t = await start('app');
  await t.type(KEY.enter, KEY.ctrlC);
  assert.equal(await t.exit(), 130);
  assert.equal(t.screen(), '✗ Cancelled');
  assertRestored();
});

test('ctrl+c during work', async () => {
  t = await start('work', { args: ['--lang=typescript', '--packages=zod', '--target=none'] });
  await t.type(KEY.enter);
  await t.until('Creating');
  await t.type(KEY.ctrlC);
  assert.equal(await t.exit(), 130);
  assert.equal(t.screen(), '✗ Stopped');
  assertRestored();
});

test('ctrl+c can throw instead of exiting', async () => {
  t = await start('cancel');
  await t.type(KEY.ctrlC);
  assert.equal(await t.exit(), 0);
  assert.match(t.screen(), /CAUGHT true/);
});

test('a crash, an author error and a signal all restore the terminal', async () => {
  t = await start('crash');
  assert.equal(await t.exit(), 1);
  assert.match(t.screen(), /boom/);
  assertRestored();

  t = await start('badvalidate');
  await t.type('x', KEY.enter);
  assert.equal(await t.exit(), 1);
  assert.match(t.screen(), /author bug/);
  assertRestored();

  if (process.platform === 'win32') return; // no signals there
  t = await start('app');
  t.child.kill('SIGTERM');
  await t.exit();
  assertRestored();
});

test('two prompts in a row, and one question skips the review', async () => {
  t = await start('twice');
  await t.type('x', KEY.enter);
  await t.until('Second');
  await t.type('y', KEY.enter);
  assert.equal(await t.exit(), 0);
  assert.match(t.screen(), /GOT {"a":"x"}\n✓ Second y\nGOT {"b":"y"}/);
});

test('numbers', async () => {
  t = await start('port');
  assert.match(t.screen(), /1 to 65535/);
  assert.match(t.screen(), /↑↓ change/);
  await t.type('99999', KEY.enter);
  assert.match(t.screen(), /! use 1 to 65535/);
  await t.type(KEY.backspace, KEY.up);
  assert.match(t.screen(), /▐10000▌/);
  await t.type(KEY.enter, '0.1', KEY.up, KEY.up, KEY.enter);
  await t.until('port 10000 with 0.3');
  await t.type(KEY.enter);
  await t.exit();
  assert.match(t.screen(), /GOT {"port":10000,"ratio":0.3}/);

  t = await start('port', { env: { ACCESSIBLE: '1' }, until: 'port:' });
  await t.type('0\r');
  await t.until('use 1 to 65535');
  await t.type('80\r');
  await t.until('ratio:');
  await t.type('.5\r');
  await t.until('Press enter');
  await t.type('\r');
  await t.exit();
  assert.match(t.screen(), /GOT {"port":80,"ratio":0.5}/);
});

test('the text cursor moves both ways', async () => {
  t = await start('one');
  await t.type('ac', KEY.left, 'b', KEY.right, 'd');
  assert.match(t.screen(), /▐abcd▌/);
});

test('optional answers', async () => {
  t = await start('optional');
  assert.match(t.screen(), /Export ▐all▌/);
  assert.match(t.screen(), /enter skip/);
  await t.type(KEY.enter);
  assert.match(t.screen(), /▐ever▌\n +the last 7 days/);
  await t.type(KEY.enter);
  assert.match(t.screen(), /yesterday\n.*▐whenever▌\n.*today/);
  await t.type(KEY.enter);
  await t.until('Export all orders ever due whenever');
  await t.type(KEY.enter);
  await t.exit();
  assert.match(t.screen(), /GOT {}/);

  t = await start('optional', { env: { ACCESSIBLE: '1' }, until: 'enter for all' });
  await t.type('\r');
  await t.until('enter for ever');
  await t.type('\r');
  await t.until('enter for whenever');
  await t.type('tomorrow\r');
  await t.until('Press enter');
  await t.type('\r');
  await t.exit();
  assert.match(t.screen(), /GOT {"due":"\d{4}-\d\d-\d\d"}/);
});

test('control sequences in labels are never printed', async () => {
  t = await start('hostile');
  assert.match(t.screen(), /▐safe▌/);
  assert.doesNotMatch(t.raw(), /title/);
  if (process.platform !== 'win32') assert.doesNotMatch(t.raw(), /\x1b\[2J/); // Windows clears the screen itself
});

test('no colour, no unicode', async () => {
  t = await start('app', { env: { NO_COLOR: '1' } });
  assert.doesNotMatch(t.raw(), /\x1b\[[\d;]*[34]8;/);
  assert.match(t.screen(), /‹TypeScript›/);
  await t.kill();
  if (process.platform === 'win32') return; // LANG means nothing there
  t = await start('app', { env: { LANG: 'C', NO_COLOR: '1' } });
  await t.type(KEY.enter, 'zo');
  await t.until('about zod');
  assert.match(t.screen(), /^[\x00-\x7f]*$/);
  assert.match(t.screen(), /\[zod\]/);
});

test('a light background is detected, and the reply is not taken as typing', async () => {
  t = await start('one');
  const before = t.raw().length;
  t.child.write('\x1b]11;rgb:ffff/ff');
  t.child.write('ff/ffff\x07');
  await sleep(100);
  assert.match(t.screen(), /Hello ▐name…▌/);
  if (process.platform === 'win32') return; // the test's console keeps the reply to itself
  assert.match(t.raw().slice(before), /48;2;218;218;218/);
});

test('an idle prompt writes nothing', async () => {
  t = await start('app');
  await sleep(1300);
  const before = t.raw().length;
  await sleep(1000);
  assert.equal(t.raw().length, before);
});

test('plain mode asks with numbers and never moves the cursor up', async () => {
  t = await start('app', { env: { ACCESSIBLE: '1' }, until: 'number:' });
  await t.type('7\r');
  await t.until('"7" is not in the list');
  await t.type('2\r');
  await t.until('or enter to finish');
  await t.type('zod\r');
  await t.until('1. zod (about zod)');
  await t.type('1\r');
  await t.until('Chosen: zod');
  await t.type('\r');
  await t.until('1. to Vercel');
  await t.type('<\r');
  await t.until('enter keeps zod');
  await t.type('\r');
  await t.type('nowhere\r');
  await t.until('Press enter to confirm');
  await t.type('\r');
  assert.equal(await t.exit(), 0);
  assert.match(t.screen(), /Done: Create a JavaScript app with zod, deployed nowhere\nGOT/);
  assert.doesNotMatch(t.raw(), /\x1b\[\d*A/);
});

test('plain mode hides the password', async () => {
  t = await start('inputs', { env: { ACCESSIBLE: '1' }, args: ['--name=x', '--tag'], until: 'token:' });
  await t.type('hunter2\r');
  await t.until('Press enter');
  assert.doesNotMatch(t.raw(), /hunter/);
  await t.type(KEY.ctrlC);
  assert.equal(await t.exit(), 130);
});

test('async validation shows it is checking, holds later keys, and can reject', async () => {
  t = await start('slowcheck');
  t.child.write('taken\r');
  await t.until('checking', 290);
  await t.until('! that name is taken');
  await t.type(KEY.ctrlU);
  t.child.write('free\r');
  await sleep(50);
  await t.type(KEY.down, KEY.enter); // meant for the next field
  await t.until('Claim free as guest');
  await t.type(KEY.enter);
  await t.exit();
  assert.match(t.screen(), /GOT {"name":"free","role":"guest"}/);
});

test('a check that fails to run is a reason to retry, not a crash', async () => {
  t = await start('slowcheck');
  await t.type('offline', KEY.enter);
  await t.until('could not check this: no connection');
});

test('async validation also covers answers from flags, before anything is accepted', async () => {
  t = await start('slowcheck', { args: ['--name=taken', '--role=guest'] });
  await t.until('enter confirm');
  await t.type(KEY.enter);
  await t.until('! that name is taken');
  assert.match(t.screen(), /Claim ▐taken▌/);
  assert.doesNotMatch(t.screen(), /GOT/);
});

test('console output during work stays, above the prompt', async () => {
  t = await start('noisy', { args: ['--lang=typescript', '--packages=zod', '--target=none'] });
  await t.type(KEY.enter);
  await t.until(/a warning\n[^]*Create a/);
  assert.equal(count('Create a'), 1, t.screen());
  await t.exit();
  assert.match(t.screen(), /^from a library\na warning\nno newline\n✓ Create a TypeScript app with zod, deployed nowhere   \d\.\ds\nafter 7$/);
});

test('dates: ready-made ranges, typed dates, and a wheel of days', async () => {
  t = await start('dates');
  assert.match(t.screen(), /orders from ▐the last 7 days▌/);
  await t.type('3 to 12 mar 2027');
  assert.match(t.screen(), /▐3 to 12 mar 2027▌/i);
  await t.type(KEY.enter);
  assert.match(t.screen(), /due ▐\w{3} \d+ \w{3} \d{4}▌ +today/);
  await t.type(KEY.down);
  assert.match(t.screen(), /▌ +tomorrow/);
  await t.type('gibberish');
  assert.match(t.screen(), /try 3 mar/);
  await t.type(KEY.ctrlU, '2027-04-01', KEY.enter, KEY.enter);
  await t.exit();
  assert.match(t.screen(), /GOT {"period":{"from":"2027-03-03","to":"2027-03-12"},"due":"2027-04-01"}/);
});

test('dates: limits', async () => {
  t = await start('limited');
  assert.match(t.screen(), /Due ▐Fri 10 May 2030▌/);
  await t.type(KEY.up, KEY.down, KEY.down, KEY.down);
  assert.match(t.screen(), /Due ▐Sun 12 May 2030▌/);
  await t.type('13 may 2030');
  assert.match(t.screen(), /Mon 13 May 2030 +unavailable/);
  await t.type(KEY.enter);
  assert.doesNotMatch(t.screen(), /GOT/);
});

test('dates: from flags', async () => {
  t = await start('dates', { args: ['--period', '2026-12-01..2026-12-25', '--due=2027-01-02'] });
  await t.until('Export orders from 1 to 25 Dec 2026, due Sat 2 Jan 2027');
});

test('spinner', async () => {
  t = await start('spinner', { until: 'fetching hono' });
  assert.match(t.screen(), /^\S Installing  0\.\ds\n  fetching hono$/);
  assert.equal(await t.exit(), 0);
  assert.match(t.screen(), /^✓ Installed 3 packages   0\.\ds\nGOT 3$/);
  assert.doesNotMatch(t.raw(), /\dm \d\ds/, 'the clock starts at zero');
  assertRestored();
});

test('progress', async () => {
  t = await start('progress', { until: '50%' });
  assert.match(t.screen(), /^\S Uploading  ━{14}─{14}  50%  2\/4  0\.\ds$/);
  // Not on Windows, where the test's console leaves the old line behind.
  if (process.platform !== 'win32') {
    await t.resize(30);
    assert.equal(count('Uploading'), 1, t.screen());
  }
  await t.exit();
  assert.match(t.screen(), /^✓ Uploaded   \d\.\ds$/);
});

test('a failed task keeps its log on screen and rejects', async () => {
  t = await start('failing', { until: 'CAUGHT' });
  assert.match(t.screen(), /^✗ Installing  0\.\ds\n  disk full\n  step one\n  step two\nCAUGHT disk full$/);
  assertRestored();

  t = await start('failing', { env: { ACCESSIBLE: '1' }, until: 'CAUGHT' });
  assert.match(t.screen(), /^Installing...\n  step one\n  step two\nFailed: Installing: disk full\n/);
});

test('ctrl+c stops a task', async () => {
  t = await start('spinner', { until: 'Installing' });
  await t.type(KEY.ctrlC);
  assert.equal(await t.exit(), 130);
  assert.equal(t.screen(), '✗ Stopped');
});

test('plain mode takes typed dates', async () => {
  t = await start('dates', { env: { ACCESSIBLE: '1' }, until: 'last 7 days' });
  await t.type('soon\r');
  await t.until('is not a range of dates');
  await t.type('2026-12-01 to 2026-12-25\r');
  await t.until('such as tomorrow');
  await t.type('2027-01-02\r');
  await t.until('due Sat 2 Jan 2027');
});
