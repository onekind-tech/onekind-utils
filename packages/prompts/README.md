# @onekind/prompts

Command-line prompts where the wizard is a sentence.

![A sentence being filled in, edited, run and folded into one line](../../apps/demo/demo.gif)

Other libraries ask a list of questions. This one builds a sentence: each answer becomes a word in it, any word can be edited, and the finished wizard folds into one line.

- **The options roll through the sentence itself.** What you see in the sentence is what `enter` takes.
- **The sentence is the progress bar.** It fills with colour while your work runs.
- **Flags work without setup.** `--lang ts` fills in that word.
- **AI agents can drive it too.** The same definition answers in JSON, see [Agents](#agents).
- **Light.** No runtime dependencies, under 26 KB gzipped, and an idle prompt writes nothing.

Needs Node 20 or later. ESM only. Not published yet.

## Quick start

Write the sentence, then say what fills each word:

```ts
import { ask, search } from '@onekind/prompts';

async function findPackages(query: string, { signal }: { signal: AbortSignal }) {
  const response = await fetch(`https://registry.example/search?q=${encodeURIComponent(query)}`, { signal });
  return (await response.json()) as string[];
}

const answers = await ask('Create a {lang} app with {packages}, deployed {target}', {
  lang: ['TypeScript', 'JavaScript'],
  packages: search(findPackages, { multiple: true, empty: 'no packages' }),
  target: { vercel: 'to Vercel', none: 'nowhere' },
});

answers.lang;     // 'TypeScript' | 'JavaScript'
answers.packages; // string[]
answers.target;   // 'vercel' | 'none'
```

Answer types are inferred. A word without a field, a field without a word, or a typo in either is a type error.

## Fields

| Field | Asks for | Answer |
|---|---|---|
| `['a', 'b']` | One of a list, like radio buttons | `'a' \| 'b'` |
| `{ value: 'how it reads' }` | The same, with wording for the sentence | The chosen key |
| `select(choices, options?)` | The same, with options | The chosen value |
| `select(choices, { multiple: true })` | Several of a list, like checkboxes | An array |
| `search(find, options?)` | Results looked up while typing. Also takes `multiple` | The chosen value, or an array |
| `text(options?)` | Free text | `string` |
| `number(options?)` | A number. `↑` and `↓` change it | `number` |
| `password(options?)` | A secret, shown only as a mask | `string` |
| `confirm(yes, no, options?)` | Yes or no, written as it reads in the sentence | `boolean` |
| `date(options?)` | One day | `'2026-12-25'` |
| `dateRange(options?)` | A span of days, for filters | `{ from, to }`, both included |

```ts
import { ask, confirm, password, text } from '@onekind/prompts';

await ask('Publish {name} as a {access} package, {tag}, using {token}', {
  name: text({ hint: 'lowercase letters and dashes' }),
  access: ['public', 'private'],
  tag: confirm('tagged in git', 'not tagged'),
  token: password(),
});
```

### Field options

| Option | Fields | Meaning |
|---|---|---|
| `default` | all but `password` | Fills the field in advance. It can still be edited |
| `source` | all but `password` | Where the default came from, such as `found tsconfig.json` |
| `validate` | all | `(value, answers) => string \| undefined`, or a promise of it. Runs on enter; give a short reason to reject |
| `min`, `max` | number, date, dateRange | The lowest and highest allowed. Days are written as `2026-12-25` |
| `step` | number | How far `↑` and `↓` go, 1 by default. Only whole numbers are accepted, unless it is a fraction such as `0.1` |
| `placeholder` | text, number, password, multiple select, search | Shown in the empty blank |
| `by` | all but `password` | `'human'` leaves the field to a person when an agent is driving |
| `env` | password | An environment variable to read it from. If that is set, nobody is asked |
| `hint` | text, number, password | A short rule, shown under the field. A number shows its `min` and `max` by default |
| `empty` | text, number, date, dateRange, multiple | Makes the answer optional, and says how the sentence reads without one: `no packages`. Skipped numbers and dates are `undefined`, or `null` in `--agent` JSON |
| `multiple` | select, search | Allow several answers |

If every field has a default, the prompt opens on the finished sentence, ready to confirm.

If `validate` returns a promise, the prompt shows that it is checking and keeps later keys for the next field. If the promise rejects, the person can try again.

### Choices

A choice is a plain value or an object. `label` is how it reads inside the sentence, so write it to fit:

```ts
import { ask } from '@onekind/prompts';

await ask('Deploy {target}', {
  target: [
    { value: 'vercel', label: 'to Vercel', hint: 'zero config' },
    { value: 'fly', label: 'to Fly', disabled: true },
    { value: 'none', label: 'nowhere' },
  ],
});
```

Choices can depend on earlier answers. If a later answer stops fitting after an edit, it is cleared, and the person is brought back to it with the reason.

```ts
import { ask, select } from '@onekind/prompts';

await ask('Use {lang} with {tool}', {
  lang: ['ts', 'js'],
  tool: select((answers) => (answers.lang === 'ts' ? ['tsc', 'esbuild'] : ['esbuild', 'babel'])),
});
```

### Dates

```ts
import { ask, date, dateRange } from '@onekind/prompts';

const { period, due } = await ask('Export orders from {period}, due {due}', {
  period: dateRange(),
  due: date({ min: '2026-01-01' }),
});

period.from; // '2026-12-19'
due;         // '2026-12-25'
```

`↑` and `↓` move by a day, or through ready-made ranges. People can also type a date their way:

- **Days:** `tomorrow`, `next fri`, `3 mar`, `+10`, `2 weeks ago`, `2026-12-25`
- **Ranges:** `last 14 days`, `this month`, `since 1 dec`, `3 to 12 dec`, `2026-12-01..2026-12-25`

The full date is always shown before it is accepted. `3/4` offers both 3 April and 4 March. Words are English only, and weeks start on Monday. Answers are plain dates without a time zone.

### Search

`find(query, { signal, answers })` returns choices, or a promise of them. It is called with an empty query first, for suggestions. Requests are debounced, stale ones are aborted through `signal`, and an old response never replaces a newer one. If it throws, the person sees the message and can retry.

## Running work

Attach work with `run`. It starts only after the person confirms the whole sentence.

```ts
import { ask } from '@onekind/prompts';

declare function createApp(lang: string, options: { signal: AbortSignal }): Promise<{ path: string }>;

const { answers, result } = await ask('Create a {lang} app', {
  lang: ['TypeScript', 'JavaScript'],
}).run(async ({ lang }, { log, progress, signal }) => {
  log(`Writing ${lang} files`);
  progress(0.5);
  return createApp(lang, { signal });
}, { doing: 'Creating', done: 'Created' });

console.log(`\n  next  cd ${result.path}\n`);
```

- `log(message)` shows a line while working. It is gone once the work succeeds.
- `console.log` during work prints above the prompt and stays. Output that a child process writes straight to the terminal cannot be caught, so pipe it into `log`.
- `progress(0 to 1)` fills the sentence. Without it, colour keeps passing over the sentence instead.
- `signal` is aborted on `ctrl+c`.
- If the work throws, the sentence stays, with the error and the latest log lines, and offers a retry. **A retry runs the whole function again, so make it safe to repeat.**

### The ending

| `done` | Prints |
|---|---|
| `'Created'` | The sentence, with its first word replaced |
| `'Published {name} as a {access} package'` | Your line instead, with the answers coloured as in the sentence |
| `(answers, result) => \`Published {name} {${result.version}}\`` | The same, using the result |
| `false` | Nothing |
| not set | The sentence as it is |

Braces mark a coloured word: `{name}` reads as that answer, anything else as itself. Leave the password out of the line to keep its dots off the screen.

Once the promise resolves, the terminal is yours again: print anything else with `console.log`.

## Longer wizards

A sentence suits two to five answers. When questions depend on answers, or work happens in between, use `flow` and write it as ordinary code:

![A list of answers being filled in, edited and run](../../apps/demo/demo-setup.gif)

```ts
import { flow } from '@onekind/prompts';

declare function install(lang: string, options: { signal: AbortSignal }): Promise<number>;

const app = await flow(async (f) => {
  const lang = await f.select('lang', ['ts', 'js'], { label: 'Language' });
  const strict = lang === 'ts' && await f.confirm('strict', 'Strict mode?');

  await f.step('install', ({ signal }) => install(lang, { signal }), {
    label: 'Installing',
    done: (count) => `Installed {${count}} packages`,
  });

  const name = await f.text('name', 'Project name');
  return { lang, strict, name };
}, { done: 'Created {name}' });

app.lang; // 'ts' | 'js'
```

| Call | Asks for |
|---|---|
| `f.select(key, choices, options?)` | One of a list, or several with `multiple: true` |
| `f.search(key, find, options?)` | Results looked up while typing |
| `f.confirm(key, label?, options?)` | Yes or no. `yes` and `no` in the options change the words |
| `f.text`, `f.number`, `f.password`, `f.date`, `f.dateRange` `(key, label?, options?)` | As in a sentence |
| `f.step(key, work, options?)` | Nothing: it runs `work`, with the same `log`, `progress` and `signal` as `run` |

They take the same options as the [fields](#field-options), and `label` names the row. Each answer is known by its `key`, which is also its flag.

- **Going back and changing an answer runs your code again from the top.** It gets the answers it already had, so only new questions are asked. Answers from a branch that was left are not in the result, but come back if the person returns to it.
- **Side effects belong in `f.step`.** Everything else in the function may run many times. A step runs once, and its result is reused.
- **Steps wait for a confirmation** of the answers since the last one. After a step has finished, those answers are locked, because the work cannot be undone.
- **A failed step** offers a retry, which runs that whole step again.
- **Await every call** before making the next one. Forgetting to is reported as an error.
- **`done`** adds a line below the answers, which stay on screen, and can be a function of the result. `false` leaves nothing, not even the answers.

## Spinners and progress bars

For work without questions. Both resolve to what the work returns.

```ts
import { progress, spinner } from '@onekind/prompts';

declare const files: string[];
declare function install(options: { signal: AbortSignal }): Promise<number>;
declare function upload(file: string): Promise<void>;

const count = await spinner('Installing', ({ log, signal }) => {
  log('fetching packages');
  return install({ signal });
}, { done: (n) => `Installed {${n}} packages` });

await progress('Uploading', async ({ advance }) => {
  for (const file of files) {
    await upload(file);
    advance();
  }
}, { total: files.length, done: 'Uploaded' });
```

```
⠹ Uploading  ━━━━━━━━━━━━━━╸─────────────  52%  25/48  1.2s
```

- Without a `total`, call `progress(0 to 1)` instead of `advance()`.
- `done` replaces the label when finished. `false` prints nothing. Words in braces are coloured, in the label too.
- If the work throws, the label stays with the error and the latest log lines, and the promise rejects.
- In CI, in a pipe or in plain mode, they print plain lines to stderr, so that real output can still be piped.

## Flags

Flags named after a field fill it in advance, as if they were its default. This is on by default and reads `process.argv`.

| Field | Flag |
|---|---|
| `lang: ['ts', 'js']` | `--lang ts` or `--lang=ts`, matching a value or label in any case |
| `{ multiple: true }` | `--packages hono,zod`, or the flag repeated |
| `git: confirm(…)` | `--git` or `--no-git` |
| `appName: text()` | `--app-name my-app` |
| `port: number()` | `--port 3000`. Below zero, `--port=-1` |
| `due: date()` | `--due 2026-12-25`, or `--due tomorrow` |
| `period: dateRange()` | `--period 2026-12-01..2026-12-25` |

- Flags win over `default`. The person still sees the review, and can edit every word.
- An invalid flag is not fatal: that question is asked, with the reason shown.
- Values for `search` fields are taken as given, because checking them would need a request. Use `validate` to be strict.
- Passwords are never read from flags, which are visible in shell history and process lists.
- Unknown flags are ignored, so your own argument parser keeps working.

```ts
import { ask, text } from '@onekind/prompts';

await ask('Hello {name}', { name: text() }, { flags: false });                 // never read flags
await ask('Hello {name}', { name: text() }, { flags: process.argv.slice(3) }); // after a subcommand
```

## Agents

Turn on `agent`, and an AI agent or a script can use the program without a terminal:

```ts
import { confirm, createPrompts, password } from '@onekind/prompts';

const { ask } = createPrompts({ agent: { command: 'npx my-cli' } }); // or agent: true

await ask('Publish as a {access} package using {token}, {sure}', {
  access: ['public', 'private'],
  token: password({ env: 'NPM_TOKEN' }),
  sure: confirm('for real', 'as a dry run', { by: 'human' }),
}).run(async () => { /* publish */ });
```

| Flag | Does |
|---|---|
| `--agent` | Prints one JSON object and exits, instead of asking |
| `--answers '{"lang":"TypeScript"}'` | The answers so far. Without `--agent`, they fill in the prompt for a person |
| `--query '{"packages":"zo"}'` | Looks up options for a `search` field |
| `--yes` | Allows the work to run once everything is answered |

Nothing is remembered between runs. The agent sends all its answers each time, and gets back the next question:

```
$ my-cli --agent --answers '{"lang":"TypeScript"}' --query '{"packages":"zo"}'
{"version":1,"status":"needs_input","field":{"key":"packages","type":"search","multiple":true,"query":"zo","options":[{"value":"zod"}]},"answers":{"lang":"TypeScript"},"sentence":"Create a TypeScript app with …"}
```

| `status` | Meaning | Exit code |
|---|---|---|
| `needs_input` | `field` is the next question | 0 |
| `needs_human` | Only a person can answer `field`. `command` opens the prompt for them with the answers filled in | 0 |
| `ready` | Everything is answered and nothing has run. Add `--yes` to run it | 0 |
| `done` | It ran. `result` is what the work returned, if that can be written as JSON | 0 |
| `invalid` | `key`, `reason`, and the `allowed` values where there is a list | 1 |
| `failed` | The work threw: `error`, and the last lines of `log` | 1 |

- **stdout holds only the JSON.** Everything else the program prints goes to stderr. A child process that inherits stdout is the exception, so pipe its output.
- **Your code after `ask` runs only after `--yes`.** Before that, the program exits inside `ask`.
- **Running again after `failed` repeats the whole work**, so make it safe to repeat.
- **Fields with a `default`** count as answered.
- **Search answers must exist.** Each one is looked up, so a made-up package name is `invalid`.
- **Passwords come only from a person or from `env`.** They are refused in `--answers` and left out of every reply. Do not put them in results, logs or error messages of your own, which are passed on as they are.
- **`by: 'human'` is a guardrail, not a security boundary.** An agent with a shell can still work around it.
- **One `ask` or `flow` per run**, because each run prints one result.
- When it runs through a package script, use `pnpm -s` or `npm run --silent`, or the package manager prints its own lines first.

### Agents and flows

A `flow` is discovered one question at a time, and its replies differ a little:

- `ready` names the `step` that `--yes` would run.
- **`completed`** holds the results of finished steps. The agent has to send it back as `--completed '{"install":12}'`, or those steps run again. It is in every reply after a step has run, including `failed`, and results should be plain JSON.
- `unused` lists keys in `--answers` that were not asked for, such as typos or answers for another branch.
- `sentence` is left out.

```
$ my-cli --agent --answers '{"lang":"js"}' --yes
{"version":1,"status":"needs_input","field":{"key":"name","type":"text","label":"Project name"},"answers":{"lang":"js"},"completed":{"install":12}}
$ my-cli --agent --answers '{"lang":"js","name":"my-app"}' --completed '{"install":12}' --yes
```

## Options

Options are the last argument. `flow` takes them too. `spinner` and `progress` take all of these except `flags` and `agent`.

| Option | Default | Meaning |
|---|---|---|
| `flags` | `true` | `false` to ignore flags, or your own list of arguments |
| `onCancel` | `'exit'` | On `ctrl+c`, exit with code 130. `'throw'` rejects with `CancelError` instead |
| `plain` | automatic | Numbered options, no redrawing |
| `agent` | `false` | Let agents and scripts drive the program, see [Agents](#agents) |
| `theme` | `Theme.Sunset` | Colours and motion, see below |

### Colours

Pick a theme, or bring your own accent of one to three colours. They run along the sentence from first word to last.

```ts
import { createPrompts, Theme } from '@onekind/prompts';

export const { ask, flow, spinner, progress } = createPrompts({ theme: Theme.Ocean }); // or 'ocean'

// or your own
createPrompts({ theme: { accent: ['#ffb86c', '#ff5555'], success: '#50fa7b', error: '#ff5555', motion: false } });
```

| Theme | Accent |
|---|---|
| `Theme.Sunset` | Peach, pink, violet. The default |
| `Theme.Ocean` | Teal, blue, indigo |
| `Theme.Forest` | Lime, green, teal |
| `Theme.Candy` | Pink, lilac, sky |
| `Theme.Aurora` | Mint, sky, violet |
| `Theme.Honey` | Yellow, amber, orange |
| `Theme.Rose` | Blush, rose, raspberry |
| `Theme.Grape` | Lavender, violet, indigo |
| `Theme.Neon` | Lime, aqua, blue |
| `Theme.Mono` | Grey |

`createPrompts` takes any of the options above, so a program sets them once. Accents are lightened or darkened as needed to stay readable on the terminal's background. `motion: false` stops all animation.

## Keys

| Key | Does |
|---|---|
| `enter` | Take what the sentence shows and move on |
| `↑` `↓` | Change the word |
| `space` | In a multiple field, add the word and keep going |
| `backspace` | With nothing typed, take the last added word out |
| `tab` | Show more: all options, a shortened list in full, or the log |
| `←` | Back, when the text cursor is at the start |
| `esc` `shift+tab` | Back |
| `y` `n` | Answer yes or no |
| `ctrl+r` | Retry a failed search |
| `ctrl+u` `ctrl+w` | Clear the text, or the last word |
| `ctrl+c` | Quit |

## Accessibility and terminals

- **Plain mode** asks with numbered options and never redraws. It turns on when `ACCESSIBLE=1` is set or `TERM=dumb`.
- `NO_COLOR` is respected, and nothing relies on colour alone.
- Symbols fall back to ASCII where Unicode is not available.
- Colours adapt to a light background where the terminal reports it.
- Without a terminal, such as in a pipe, questions stop with a one-line explanation and exit code 1 instead of hanging. With `onCancel: 'throw'` they reject instead.
- Control sequences are stripped from labels, results and logs before printing.

## How it is built

| File | Responsibility |
|---|---|
| `src/kinds.ts` | The rules of each kind of field, in one table: how it is read, checked and changed |
| `src/state.ts` | What each key does, and what is still needed. No I/O |
| `src/view.ts` | Turns state into lines of text. No I/O |
| `src/terminal.ts` | The interactive driver: keys, searches, work, drawing |
| `src/plain.ts` | The plain driver |
| `src/agent.ts` | The agent driver: JSON in, JSON out |
| `src/player.ts` | Runs a flow: replaying its code, remembering answers and finished steps. No I/O |
| `src/task.ts` | Spinners and progress bars where nothing can be redrawn |
| `src/fields.ts` | Field constructors and answer types |
| `src/dates.ts` | Reading and writing dates |
| `src/flags.ts` | Flags to values |

Tests run real prompts in a pseudo-terminal and check the visible screen:

```sh
pnpm --filter @onekind/prompts test
```
