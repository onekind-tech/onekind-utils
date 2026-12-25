# onekind-utils

A monorepo of small, focused TypeScript packages under `@onekind`.

| Package | What it does |
|---|---|
| [`@onekind/prompts`](packages/prompts) | Command-line prompts where the wizard is a sentence |

## Layout

```
packages/   libraries, one folder each, named @onekind/<folder>
apps/       private programs that use them, such as demos
```

## Commands

The repository uses [pnpm](https://pnpm.io). Run from the root. They cover every package that defines the script.

| Command | Does |
|---|---|
| `pnpm install` | Installs everything and links the packages to each other |
| `pnpm build` | Compiles each package to `dist` |
| `pnpm typecheck` | Checks types, including type-level tests |
| `pnpm test` | Runs all tests |
| `pnpm release:check` | Runs every check, then shows what a release would publish |
| `pnpm release` | Publishes every package whose version is new. See [Publishing](#publishing) |
| `pnpm docs:dev` | Starts the [documentation site](apps/docs) |
| `pnpm docs:build` | Builds it, and type-checks its samples |
| `pnpm demo` | Prompts demo: create an app |
| `pnpm demo:inputs` | Prompts demo: text, choices, yes/no and password |
| `pnpm demo:export` | Prompts demo: dates, a spinner and a progress bar |
| `pnpm demo:setup` | Prompts demo: a longer wizard that branches and works in between |

For one package: `pnpm --filter @onekind/prompts test`.

Demos take flags too: `pnpm demo --lang javascript --packages hono,zod`. Agents can drive them: `pnpm -s demo --agent`.

## Adding a package

1. Copy `package.json`, `tsconfig.json` and `tsconfig.build.json` from `packages/prompts` into `packages/<name>`, then change the name and description.
2. Put the public API in `src/index.ts` and tests in `test/*.test.ts`.
3. Write a `README.md`, and add the package to the table above.
4. Add it to the package switcher of the [documentation site](apps/docs/README.md#adding-a-package).
5. Run `pnpm install` to link it.

Root scripts pick it up without further setup.

## Publishing

1. For a package's first release, remove `"private": true` from its `package.json`.
2. Raise its `version`, and commit.
3. Run `pnpm release:check` and read the list of files.
4. Run `npm login` once, then `pnpm release`. Packages that are private, or whose version is already on npm, are skipped.

## Conventions

- Strict TypeScript, ESM only, Node 20 or later. Shared compiler settings live in `tsconfig.base.json`.
- Keep runtime dependencies near zero, and explain each one in the package's README.
- Tools used by every package (TypeScript, the test runner's loader) are installed at the root. Anything a package needs at runtime goes in its own `package.json`.
- Packages are versioned separately. All are marked `private` until their first release, so nothing is published by accident.
- If one package uses another, add it as `workspace:*`, and pnpm builds them in the right order.

## Licence

[MIT](LICENSE)
