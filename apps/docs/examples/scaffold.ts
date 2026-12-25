import { spawn } from 'node:child_process';
import { mkdir, writeFile } from 'node:fs/promises';
import { ask, search, text, type WorkContext } from '@onekind/prompts';

// #region prompt
const { answers } = await ask('Create {name} with {packages}', {
  name: text({
    hint: 'lowercase letters and dashes',
    validate: checkName,
  }),
  packages: search(findPackages, {
    multiple: true,
    empty: 'no packages',
  }),
}).run(createProject, {
  doing: 'Creating',
  done: 'Created',
});
// #endregion prompt

console.log(`\n  next  cd ${answers.name}\n`);

function checkName(name: string) {
  if (!/^[a-z-]+$/.test(name)) return 'use lowercase letters and dashes';
}

type Found = { objects: { package: { name: string } }[] };

async function findPackages(query: string, context: { signal: AbortSignal }) {
  // Suggestions, before anything is typed.
  if (!query) return ['zod', 'hono', 'vitest'];

  const url = new URL('https://registry.npmjs.org/-/v1/search');
  url.searchParams.set('text', query);
  url.searchParams.set('size', '10');

  const response = await fetch(url, { signal: context.signal });
  if (!response.ok) throw new Error(`npm answered with ${response.status}`);

  const { objects } = (await response.json()) as Found;
  return objects.map((found) => found.package.name);
}

type Project = { name: string; packages: string[] };

async function createProject({ name, packages }: Project, work: WorkContext) {
  const manifest = { name, private: true, type: 'module' };

  await mkdir(name, { recursive: true });
  await writeFile(`${name}/package.json`, JSON.stringify(manifest, null, 2));

  if (packages.length) await install(name, packages, work);
}

function install(cwd: string, packages: string[], work: WorkContext) {
  const { log, signal } = work;

  return new Promise<void>((resolve, reject) => {
    const child = spawn('pnpm', ['add', ...packages], {
      cwd,
      signal,
      shell: process.platform === 'win32', // pnpm is a script there
    });

    child.stdout.on('data', (data) => log(String(data)));
    child.stderr.on('data', (data) => log(String(data)));

    child.on('error', reject);
    child.on('close', (code) => {
      if (code) reject(new Error(`pnpm exited with code ${code}`));
      else resolve();
    });
  });
}
