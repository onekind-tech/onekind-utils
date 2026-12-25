// Runs a real prompt in a pseudo-terminal and exposes what a person would see.
import { chmodSync, existsSync } from 'node:fs';
import { createRequire } from 'node:module';
import { dirname, join } from 'node:path';
import { setTimeout as sleep } from 'node:timers/promises';
import { fileURLToPath } from 'node:url';
import unicode from '@xterm/addon-unicode11';
import xterm from '@xterm/headless';
import pty from 'node-pty';

// node-pty 1.1.0 ships this helper without its executable bit.
const helper = join(
  dirname(createRequire(import.meta.url).resolve('node-pty/package.json')),
  `prebuilds/${process.platform}-${process.arch}/spawn-helper`,
);
if (existsSync(helper)) chmodSync(helper, 0o755);

const fixtures = fileURLToPath(new URL('./fixtures.ts', import.meta.url));

export const KEY = {
  up: '\x1b[A', down: '\x1b[B', right: '\x1b[C', left: '\x1b[D', tab: '\t',
  enter: '\r', esc: '\x1b', shiftTab: '\x1b[Z', ctrlC: '\x03', ctrlR: '\x12', ctrlU: '\x15', backspace: '\x7f',
};

type Options = { args?: string[]; cols?: number; rows?: number; env?: Record<string, string>; until?: string };

export async function start(fixture: string, { args = [], cols = 80, rows = 24, env = {}, until = 'enter' }: Options = {}) {
  const isWindows = process.platform === 'win32';
  const term = new xterm.Terminal({ cols, rows, allowProposedApi: true, ...isWindows && { windowsPty: { backend: 'conpty', buildNumber: 26100 } } });
  // Emoji are two columns wide, as in terminals today.
  term.loadAddon(new unicode.Unicode11Addon());
  term.unicode.activeVersion = '11';
  // With CI set, Node reports a terminal without colour, and the prompt then draws other symbols.
  const { NO_COLOR, FORCE_COLOR, ACCESSIBLE, CI, ...inherited } = process.env;
  const child = pty.spawn(process.execPath, ['--import', 'tsx', fixtures, fixture, ...args], {
    name: 'xterm-256color', cols, rows, cwd: dirname(fixtures),
    // The console of Windows Terminal, rather than the older one inside Windows.
    useConptyDll: isWindows,
    env: { ...inherited, TERM: 'xterm-256color', COLORTERM: 'truecolor', LANG: 'en_US.UTF-8', LC_ALL: '', LC_CTYPE: '', ...env } as Record<string, string>,
  });
  let raw = '';
  let killed = false;
  let exitCode: number | undefined;
  child.onData((data) => { raw += data; term.write(data); });
  if (isWindows) term.onData((reply) => child.write(reply)); // that console asks the terminal what it can do
  child.onExit((e) => { exitCode = e.exitCode; });

  const screen = () => {
    const b = term.buffer.active;
    return Array.from({ length: b.length }, (_, i) => b.getLine(i)!.translateToString(true)).join('\n').trimEnd();
  };
  const t = {
    child, term, screen,
    raw: () => raw,
    exitCode: () => exitCode,
    async until(what: string | RegExp | (() => boolean), ms = 6000) {
      const ok = () => typeof what === 'function' ? what() : typeof what === 'string' ? screen().includes(what) : what.test(screen());
      for (const end = Date.now() + ms; !ok(); await sleep(10)) {
        if (Date.now() > end) throw new Error(`Timed out waiting for ${what}. Screen:\n${screen()}`);
      }
    },
    async type(...keys: string[]) {
      for (const k of keys) {
        const before = raw.length;
        child.write(k);
        await sleep(60);
        // A busy machine can take longer. Some keys change nothing, so this does not wait for ever.
        for (const end = Date.now() + 300; raw.length === before && exitCode === undefined && Date.now() < end;) await sleep(10);
      }
    },
    async exit() { await t.until(() => exitCode !== undefined); await sleep(50); return exitCode; },
    async resize(c: number, r = rows) { term.resize(c, r); child.resize(c, r); await sleep(200); },
    // Only once: on Windows a second time frees the same handle again, which crashes the test process.
    async kill() {
      if (killed || exitCode !== undefined) return;
      killed = true;
      child.kill(isWindows ? undefined : 'SIGKILL');
      for (const end = Date.now() + 3000; exitCode === undefined && Date.now() < end;) await sleep(10);
    },
  };
  if (until) await t.until(until);
  return t;
}
