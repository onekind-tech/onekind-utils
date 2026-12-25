// A longer wizard: questions that depend on answers, and work in the middle.
import { flow } from '@onekind/prompts';
import { findPackages, work } from './fake.ts';

await flow(async (f) => {
  const kind = await f.select('kind', { app: 'web app', api: 'API', lib: 'library' }, { label: 'Building' });
  const lang = await f.select('lang', ['TypeScript', 'JavaScript'], { label: 'Language' });
  if (lang === 'TypeScript') await f.confirm('strict', 'Strict mode?');
  const packages = await f.search('packages', findPackages, { label: 'Packages', multiple: true, empty: 'none' });

  await f.step('install', async (context) => {
    await work([`Creating the ${kind}`, ...packages.map((name) => `Installing ${name}`)], context);
    return packages.length + 12;
  }, { label: 'Installing', done: (n) => `Installed {${n}} packages` });

  await f.text('name', 'Project name', { validate: (name) => (/^[a-z0-9-]+$/.test(name) ? undefined : 'use lowercase letters, digits and dashes') });
  if (kind !== 'lib' && await f.confirm('deploy', 'Deploy now?')) {
    await f.step('deploy', (context) => work(['Uploading', 'Waiting for the first response'], context), { label: 'Deploying', done: 'Deployed' });
  }
}, { done: 'Created {name}', agent: { command: 'pnpm demo:setup' } });
