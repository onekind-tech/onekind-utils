import { ask, confirm, password, select, text } from '@onekind/prompts';
import { work } from './fake.ts';

const rule = 'lowercase letters, digits and dashes';

const { result } = await ask('Publish {name} as a {access} package with {extras}, {tag}, using {token}', {
  name: text({
    placeholder: 'package name…',
    hint: rule,
    validate: (name) => (/^[a-z0-9]+(-[a-z0-9]+)*$/.test(name) ? undefined : `use ${rule}`),
  }),
  access: ['public', 'private', 'beta'],
  extras: select([
    { value: 'types', hint: 'declaration files' },
    { value: 'docs', hint: 'generated from comments' },
    { value: 'maps', label: 'source maps', hint: 'easier debugging' },
    { value: 'changelog', label: 'a changelog', hint: 'from commit messages' },
    { value: 'signature', label: 'a signature', hint: 'needs a key', disabled: true },
    { value: 'provenance', hint: 'proof of where it was built' },
  ], { multiple: true, empty: 'no extras' }),
  tag: confirm('tagged in git', 'not tagged'),
  token: password({ env: 'DEMO_TOKEN', placeholder: 'token…', hint: 'a demo: type anything, it goes nowhere' }),
}, { agent: { command: 'pnpm demo:inputs' } }).run(async ({ name }, context) => {
  await work([`Building ${name}`, 'Checking the token', `Uploading ${name}`], context);
  return { version: '1.0.0', url: `https://registry.example/${name}` };
}, { doing: 'Publishing', done: 'Published {name} as a {access} package with {extras}' });

console.log(`\n  version  ${result.version}\n  view     ${result.url}\n`);
