# @onekind/prompts

Command-line prompts where the wizard is a sentence.

![A sentence being filled in, edited, run and folded into one line](https://raw.githubusercontent.com/onekind-tech/onekind-utils/main/apps/demo/demo.gif)

Other libraries ask a list of questions. This one builds a sentence: each answer becomes a word in it, any word can be edited, and the finished wizard folds into one line.

- **The options roll through the sentence itself.** What you see in the sentence is what `enter` takes.
- **The sentence is the progress bar.** It fills with colour while your work runs.
- **Flags work without setup.** `--lang ts` fills in that word.
- **AI agents can drive it too.** The same definition answers in JSON.
- **Light.** No runtime dependencies, under 26 KB gzipped, and an idle prompt writes nothing.

**[Read the docs](https://docs.onekind.tech/docs/prompts)**, with live demos you can try in the browser.

## Install

```sh
pnpm add @onekind/prompts
```

Needs Node 20 or later. ESM only.

## Quick start

Write the sentence, then say what fills each word:

```ts
import { ask } from '@onekind/prompts';

const { answers } = await ask('Create a {lang} app, deployed {target}', {
  lang: ['TypeScript', 'JavaScript'],
  target: { vercel: 'to Vercel', none: 'nowhere' },
}).run(
  async ({ lang }, { log }) => {
    log(`Writing ${lang} files`);
    // your work
  },
  { doing: 'Creating', done: 'Created' },
);

answers.lang; // 'TypeScript' | 'JavaScript'
```

The work starts only after the whole sentence is confirmed. If it throws, people can retry. Without `run`, `ask` resolves to the answers.

Answer types are inferred. A word without a field, a field without a word, or a typo in either is a type error.

## Fields

| Field | Asks for | Answer |
|---|---|---|
| `['a', 'b']` | One of a list | `'a' \| 'b'` |
| `{ value: 'how it reads' }` | The same, worded for the sentence | The chosen key |
| `select(choices, { multiple: true })` | Several of a list | An array |
| `search(find)` | Results looked up while typing | The chosen value |
| `text()` | Free text | `string` |
| `number()` | A number | `number` |
| `password()` | A secret, shown only as a mask | `string` |
| `confirm(yes, no)` | Yes or no | `boolean` |
| `date()` | One day, such as `next fri` | `'2026-12-25'` |
| `dateRange()` | A span of days, such as `last 14 days` | `{ from, to }` |

Fields take options such as `default`, `hint` and `validate`. See [Asking Questions](https://docs.onekind.tech/docs/prompts/questions).

## Longer wizards

When questions depend on answers, or work happens in between, use `flow` and write ordinary code:

![A list of answers being filled in, edited and run](https://raw.githubusercontent.com/onekind-tech/onekind-utils/main/apps/demo/demo-setup.gif)

```ts
import { flow } from '@onekind/prompts';

declare function install(lang: string): Promise<number>;

await flow(
  async (f) => {
    const lang = await f.select('lang', ['ts', 'js'], { label: 'Language' });
    if (lang === 'ts') await f.confirm('strict', 'Strict mode?');

    await f.step('install', () => install(lang), {
      label: 'Installing',
      done: (count) => `Installed {${count}} packages`,
    });

    await f.text('name', 'Project name');
  },
  { done: 'Created {name}' },
);
```

Going back and changing an answer runs your code again with the answers it already had. Side effects belong in `f.step`, which runs once. See [Longer Wizards](https://docs.onekind.tech/docs/prompts/flows).

## Agents and scripts

Turn on `agent`, and the program can be used without a terminal:

```ts
import { createPrompts } from '@onekind/prompts';

export const { ask, flow } = createPrompts({ agent: true });
```

```sh
my-cli --agent                                  # what is the next question?
my-cli --agent --answers '{"lang":"ts"}' --yes  # answer and run
```

Each run prints one JSON object. Passwords come only from a person or a named environment variable, never from `--answers`. See [AI Agents](https://docs.onekind.tech/docs/prompts/agents).

## More

- [Spinners and progress bars](https://docs.onekind.tech/docs/prompts/progress)
- [Command-line flags](https://docs.onekind.tech/docs/prompts/flags)
- [Themes and your own colours](https://docs.onekind.tech/docs/prompts/theming)
- [Keys, accessibility and terminals](https://docs.onekind.tech/docs/prompts/terminals)
- [All options](https://docs.onekind.tech/docs/prompts/options)

## Licence

[MIT](https://github.com/onekind-tech/onekind-utils/blob/main/LICENSE)
