# Docs

The documentation site of every package in this repository, built with [Fumadocs](https://fumadocs.dev) on Next.js and styled after [onekind.tech](https://onekind.tech).

From the root of the repository:

| Command | Does |
|---|---|
| `pnpm docs:dev` | Starts the site at http://localhost:3000 |
| `pnpm docs:build` | Builds it into plain files, and type-checks every TypeScript sample against the package |

| Path | What |
|---|---|
| `content/docs/<package>` | The pages of one package. `meta.json` sets its entry in the package switcher and the order of its pages |
| `content/docs/prompts/types.ts` | Feeds the tables on the Options page of Prompts |
| `examples` | The programs behind the Examples page, which shows their `prompt` region. Each one runs |
| `app/global.css` | Colours and fonts |
| `content/docs/bloop/types.ts` | Feeds the tables on the Props page of Bloop |
| `components/bloop.tsx` | The live characters and the playground in the pages of Bloop |
| `playground` | The live demos of Prompts, one per example in `engine.ts`: the package's own state and view, bundled for the browser |

## Adding a package

1. Add the package to `dependencies` in `package.json` as `workspace:*`, so that samples are checked against it.
2. Create `content/docs/<package>` with an `index.mdx` and a `meta.json`: `title`, `description`, `icon` (a [Lucide](https://lucide.dev/icons) name), `"root": true` and `pages`. It then appears in the package switcher.

`/` and `/docs` open the package named in `public/_redirects` and `next.config.mjs`.
