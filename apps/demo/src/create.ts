import { ask, search } from '@onekind/prompts';
import { findPackages, work } from './fake.ts';

await ask('Create a {lang} app with {packages}, deployed {target}', {
  lang: ['TypeScript', 'JavaScript'],
  packages: search(findPackages, { multiple: true, empty: 'no packages' }),
  target: { cloudflare: 'to Cloudflare', vercel: 'to Vercel', none: 'nowhere' },
}, { agent: { command: 'pnpm demo' } }).run(async ({ lang, packages, target }, context) => {
  const steps = [`Writing ${lang} files`, ...packages.map((name) => `Installing ${name}`)];
  if (target !== 'none') steps.push(`Deploying to ${target}`);
  await work(steps, context);
}, { doing: 'Creating', done: 'Created' });

console.log('\n  next  cd my-app\n        pnpm dev\n');
