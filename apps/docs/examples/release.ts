import { execFile } from 'node:child_process';
import { readFile, writeFile } from 'node:fs/promises';
import { promisify } from 'node:util';
import { flow } from '@onekind/prompts';

const exec = promisify(execFile);
const manifest = JSON.parse(await readFile('package.json', 'utf8'));

// #region prompt
await flow(
  async (f) => {
    const version = await f.select('version', nextVersions(manifest.version), {
      label: 'Version',
    });

    await f.step('test', runTests, {
      label: 'Running the tests',
      done: 'Tests passed',
    });

    const commit = await f.confirm('commit', 'Commit and tag?');

    await f.step('write', () => save(version, commit), {
      label: 'Writing the version',
    });
  },
  { done: 'Prepared {version}' },
);
// #endregion prompt

function nextVersions(current: string) {
  const [major = 0, minor = 0, patch = 0] = current.split('.').map(Number);

  return [
    { value: `${major}.${minor}.${patch + 1}`, hint: 'fixes' },
    { value: `${major}.${minor + 1}.0`, hint: 'features' },
    { value: `${major + 1}.0.0`, hint: 'breaking changes' },
  ];
}

async function runTests({ signal }: { signal: AbortSignal }) {
  const shell = process.platform === 'win32'; // pnpm is a script there
  await exec('pnpm', ['test'], { signal, shell });
}

async function save(version: string, commit: boolean) {
  const content = JSON.stringify({ ...manifest, version }, null, 2);
  await writeFile('package.json', `${content}\n`);
  if (!commit) return;

  await exec('git', ['commit', '-m', `Release ${version}`, 'package.json']);
  await exec('git', ['tag', `v${version}`]);
}
