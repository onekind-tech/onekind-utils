# Working on @onekind/prompts

Everything is a pure state and a pure view of it, with a driver on each side that does the I/O.

| File | Responsibility |
|---|---|
| **What is asked** | |
| `src/index.ts` | The public functions |
| `src/fields.ts` | Field constructors and answer types |
| `src/kinds.ts` | The rules of each kind of field, in one table: how it is read, checked and changed |
| `src/dates.ts` | Reading and writing dates |
| `src/flags.ts` | Flags to values |
| **What is known**, no I/O | |
| `src/state.ts` | What each key does, and what is still needed |
| `src/player.ts` | Runs a flow: replaying its code, remembering answers and finished steps |
| **What is shown**, no I/O | |
| `src/view.ts` | State to lines. Picks one of the two below |
| `src/phases.ts` | The frame around a sentence, one function per phase |
| `src/rows.ts` | The rows of a flow |
| `src/question.ts` | The question being asked: its options, message and key hints |
| `src/sentence.ts` | The sentence: segments, then characters, then lines |
| `src/ink.ts` | The colour of each character |
| `src/look.ts` | A theme, ready to draw with |
| `src/scene.ts` | Time, progress and the ending |
| **Drivers** | |
| `src/terminal.ts` | Interactive. Uses `screen.ts`, `keyboard.ts` and `searches.ts` |
| `src/plain.ts` | Plain lines. Uses `plain-session.ts` and `plain-fields.ts` |
| `src/agent.ts` | JSON in, JSON out |
| `src/task.ts` | Spinners and progress bars where nothing can be redrawn |

Tests run real prompts in a pseudo-terminal and check the visible screen:

```sh
pnpm --filter @onekind/prompts test
```

The package has no runtime dependencies and stays under 26 KB gzipped. A test checks both.
