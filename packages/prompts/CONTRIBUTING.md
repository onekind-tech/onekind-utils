# Working on @onekind/prompts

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

The package has no runtime dependencies and stays under 26 KB gzipped. A test checks both.
