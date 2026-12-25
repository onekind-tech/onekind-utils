// Runs the real prompt in the browser: the library's own state machine and view, with a small driver in place
// of the terminal. Bundled by `pnpm playground`, which replaces `node:util`.
import { confirm, date, dateRange, number, password, search, select, specOf, text, type Answers, type FieldInput } from '../../../packages/prompts/src/fields.ts';
import { clean } from '../../../packages/prompts/src/chars.ts';
import { emptyList, fillFrom, Player, type FlowContext, type Host } from '../../../packages/prompts/src/player.ts';
import { initial, isLine, press, receive, settle, valuesOf, wanted, type Key, type State } from '../../../packages/prompts/src/state.ts';
import { ACCENTS, styleFor, type Theme } from '../../../packages/prompts/src/style.ts';
import { animate, createScene, FOLD, startWork, type Scene } from '../../../packages/prompts/src/scene.ts';
import { createView } from '../../../packages/prompts/src/view.ts';

export { ACCENTS };
export type Span = { text: string; color?: string; background?: string; bold?: boolean };
export type Frame = { lines: Span[][]; caret?: { row: number; col: number } | undefined; phase: State['phase']; result?: string | undefined };

const PACKAGES = [
  ['hono', 'web framework'], ['zod', 'validation'], ['drizzle', 'database toolkit'], ['vitest', 'test runner'],
  ['react', 'user interfaces'], ['tailwindcss', 'utility-first styles'], ['stripe', 'payments'], ['prisma', 'database client'],
  ['fastify', 'web framework'], ['kysely', 'SQL query builder'], ['playwright', 'browser tests'], ['pino', 'logging'],
].map(([value, hint]) => ({ value: value!, hint: hint! }));
const find = (query: string) => (query ? PACKAGES.filter((p) => p.value.includes(query.toLowerCase())) : PACKAGES.slice(0, 8));

type Sentence = {
  sentence: string;
  fields: Record<string, FieldInput>;
  /** What the pretend work reports. Without it, the answers are shown at the end. */
  steps?: (answers: Answers) => string[];
  /** The work fails the first time. */
  fails?: string;
  doing?: string;
  done?: string;
  /** What the program prints afterwards. */
  after?: (answers: Answers) => string;
};
type Wizard = { flow: (f: FlowContext) => Promise<unknown>; done: string; after?: (answers: Answers) => string };
type Example = Sentence | Wizard;
const later = <T,>(value: T, ms: number) => new Promise<T>((resolve) => setTimeout(() => resolve(value), ms));

/** The prompts on the pages, by the name given to `<LiveDemo name>`. Keep them the same as the code beside them. */
const EXAMPLES = {
  create: {
    sentence: 'Create a {lang} app with {packages}, deployed {target}',
    fields: {
      lang: ['TypeScript', 'JavaScript'],
      packages: search(find, { multiple: true, empty: 'no packages' }),
      target: { cloudflare: 'to Cloudflare', vercel: 'to Vercel', none: 'nowhere' },
    },
    steps: ({ lang, packages, target }) => [
      `Writing ${lang} files`, ...(packages as string[]).map((name) => `Installing ${name}`), ...(target === 'none' ? [] : [`Deploying to ${target}`]),
    ],
    doing: 'Creating', done: 'Created', after: () => '  next  cd my-app\n        pnpm dev',
  },
  text: {
    sentence: 'Create {name}',
    fields: { name: text({ placeholder: 'project name…', hint: 'lowercase letters and dashes', validate: (name) => (/^[a-z-]+$/.test(name) ? undefined : 'use lowercase letters and dashes') }) },
  },
  number: { sentence: 'Start {workers} workers on port {port}', fields: { workers: number({ min: 1, max: 8 }), port: number({ min: 1, max: 65535 }) } },
  optional: { sentence: 'Export {limit} orders, due {due}', fields: { limit: number({ min: 1, empty: 'all' }), due: date({ empty: 'whenever' }) } },
  choices: {
    sentence: 'Deploy {target}',
    fields: { target: [{ value: 'vercel', label: 'to Vercel', hint: 'zero config' }, { value: 'fly', label: 'to Fly', disabled: true }, { value: 'none', label: 'nowhere' }] },
  },
  several: {
    sentence: 'Publish with {extras}',
    fields: { extras: select(['types', 'docs', 'source maps'], { multiple: true, empty: 'no extras' }) },
  },
  confirm: { sentence: 'Create a project {git}', fields: { git: confirm('with git', 'without git') } },
  password: { sentence: 'Sign in with {token}', fields: { token: password({ hint: 'from your account settings' }) } },
  dependent: {
    sentence: 'Use {lang} with {tool}',
    fields: { lang: ['ts', 'js'], tool: select((answers) => (answers.lang === 'ts' ? ['tsc', 'esbuild'] : ['esbuild', 'babel'])) },
  },
  defaults: { sentence: 'Create {name} in {lang}', fields: { name: text({ default: 'my-app' }), lang: select(['ts', 'js'], { default: 'ts', source: 'found tsconfig.json' }) } },
  taken: {
    sentence: 'Claim {name}',
    fields: { name: text({ validate: (name) => later(name === 'react' ? 'that name is taken' : undefined, 700) }) },
  },
  search: { sentence: 'Start with {packages}', fields: { packages: search(find, { multiple: true, empty: 'no packages' }) } },
  dates: { sentence: 'Export orders from {period}, due {due}', fields: { period: dateRange(), due: date() } },
  scaffold: {
    sentence: 'Create {name} with {packages}',
    fields: {
      name: text({ hint: 'lowercase letters and dashes', validate: (name) => (/^[a-z-]+$/.test(name) ? undefined : 'use lowercase letters and dashes') }),
      packages: search(find, { multiple: true, empty: 'no packages' }),
    },
    steps: ({ packages }) => ['Writing package.json', ...(packages as string[]).map((name) => `Installing ${name}`)],
    doing: 'Creating', done: 'Created', after: ({ name }) => `  next  cd ${name}`,
  },
  commits: { sentence: 'Export {period} as {format}', fields: { period: dateRange(), format: ['csv', 'json'] } },
  retry: {
    sentence: 'Deploy {app}', fields: { app: ['web', 'api'] },
    steps: ({ app }) => [`Building ${app}`, 'Uploading', 'Waiting for the server'], fails: 'the server did not respond',
    doing: 'Deploying', done: 'Deployed {app}',
  },
  wizard: {
    async flow(f) {
      const lang = await f.select('lang', ['ts', 'js'], { label: 'Language' });
      const strict = lang === 'ts' && (await f.confirm('strict', 'Strict mode?'));

      await f.step('install', async ({ log }) => {
        for (const name of ['typescript', 'vitest', 'tsx']) {
          log(`Installing ${name}`);
          await later(undefined, 600);
        }
        return 3;
      }, { label: 'Installing', done: (count) => `Installed {${count}} packages` });

      const name = await f.text('name', 'Project name');
      return { lang, strict, name };
    },
    done: 'Created {name}',
  },
  release: {
    async flow(f) {
      await f.select('version', [
        { value: '1.2.4', hint: 'fixes' }, { value: '1.3.0', hint: 'features' }, { value: '2.0.0', hint: 'breaking changes' },
      ], { label: 'Version' });
      await f.step('test', () => later(undefined, 1800), { label: 'Running the tests', done: 'Tests passed' });
      await f.confirm('commit', 'Commit and tag?');
      await f.step('write', () => later(undefined, 700), { label: 'Writing the version' });
    },
    done: 'Prepared {version}', after: () => '',
  },
} satisfies Record<string, Example>;
export type ExampleName = keyof typeof EXAMPLES;

function flowFor({ sentence, fields, steps }: Sentence) {
  const pieces = sentence.split(/\{([^{}]*)\}/);
  const specs = pieces.filter((_, i) => i % 2).map((key) => specOf(key, fields[key]!));
  const review = !!steps || specs.length > 1 || specs.some((f) => f.default !== undefined);
  return { texts: pieces.filter((_, i) => i % 2 === 0), fields: specs, review };
}

const WORK_MS = 2800;

/** Terminal colour codes to styled spans. The view writes only bold, dim and 24-bit colours. */
function parse(line: string): Span[] {
  const spans: Span[] = [];
  let ink: Omit<Span, 'text'> = {};
  line.split(/\x1b\[([\d;]*)m/).forEach((part, i) => {
    if (i % 2 === 0) {
      if (part) spans.push({ text: part, ...ink });
      return;
    }
    const codes = part.split(';').map(Number);
    if (codes[0] === 0) ink = {};
    for (let c = 0; c < codes.length; c++) {
      if (codes[c] === 1) ink = { ...ink, bold: true };
      if (codes[c] === 38 || codes[c] === 48) {
        ink = { ...ink, [codes[c] === 38 ? 'color' : 'background']: `rgb(${codes.slice(c + 2, c + 5).join(' ')})` };
        c += 4;
      }
    }
  });
  return spans;
}

/** The answers as the program gets them, or what a flow returned. */
function resultOf(state: State, answers = valuesOf(state)): string {
  const show = (value: unknown): string => (Array.isArray(value) ? `[${value.map(show).join(', ')}]`
    : typeof value === 'object' && value ? `{ ${Object.entries(value).map(([k, v]) => `${k}: ${show(v)}`).join(', ')} }`
      : typeof value === 'string' ? `'${value}'` : String(value));
  for (const f of state.flow.fields) if (f.kind === 'password') answers[f.key] = '…';
  return `  // ${show(answers)}`;
}

export function createSession(draw: (frame: Frame) => void, options: { example: ExampleName; theme: Theme; motion: boolean; cols: number }) {
  const chosen: Example = EXAMPLES[options.example];
  const wizard = 'flow' in chosen ? chosen : undefined;
  const example = 'flow' in chosen ? undefined : chosen;
  let player: Player | undefined;
  let returned: Answers | undefined;
  let failed = false;
  let { cols } = options;
  let theme = options.theme;
  const createLook = () => styleFor({ accent: theme, motion: options.motion }, 24, {});
  let view = createView(createLook());
  let state: State;
  let scene: Scene;
  let timer: ReturnType<typeof setTimeout> | undefined;
  let lookups: ReturnType<typeof setTimeout>[] = [];

  function stop() {
    clearTimeout(timer);
    lookups.forEach(clearTimeout);
    lookups = [];
  }

  function reset() {
    stop();
    failed = false;
    const flow = example ? flowFor(example) : emptyList();
    state = initial(flow, flow.fields.map((f) => ({ value: f.default, source: f.source })));
    scene = createScene(Date.now(), { hasWork: !!example?.steps, task: undefined, doing: example?.doing });
    if (wizard) play(wizard);
    else update(state);
  }

  /** Runs a flow with the library's own player. */
  function play({ flow, done }: Wizard) {
    const mine: Player = new Player(flow, {
      get state() { return state; },
      // A flow that was started again may still have work under way.
      set state(next) { if (player === mine) state = next; },
      completed: {},
      fill: (f, _, answers) => fillFrom(f, { value: f.default, source: f.source }, answers),
      show(next) {
        if (player !== mine) return;
        const { queue } = state;
        update(next);
        for (const key of queue) if (state.phase !== 'review') update(press(state, key));
      },
      async attempt({ work }) {
        if (player !== mine) return new Promise(() => {});
        state = { ...state, phase: 'running' };
        startWork(scene, Date.now());
        render();
        const log = (line: string) => {
          if (player !== mine) return;
          scene.log = [...scene.log, line];
          scene.status = line;
        };
        const result = await work({ log, progress: (fraction) => { scene.progress = fraction; }, signal: new AbortController().signal });
        if (player !== mine) return new Promise(() => {});
        state = { ...state, queue: [] };
        return { result };
      },
    } satisfies Host);
    player = mine;
    void mine.start().then((result) => {
      if (player !== mine) return;
      returned = result as Answers | undefined;
      state = { ...state, phase: 'done' };
      scene.receipt = clean(done);
      scene.final = true;
      render();
    });
  }

  function render() {
    clearTimeout(timer);
    const now = (scene.now = Date.now());
    if (example && state.phase === 'running') {
      if (example.steps) work(now);
      else {
        state = { ...state, phase: 'done' };
        scene.final = true;
      }
    }
    const { lines, caret } = view(state, cols, 16, scene);
    draw({ lines: lines.map(parse), caret, phase: scene.final || state.phase !== 'done' ? state.phase : 'running', result: scene.final ? chosen.after?.(valuesOf(state)) ?? resultOf(state, returned) : undefined });
    const moving = options.motion && now - Math.max(scene.opened, scene.locked, scene.rolled) < 1000;
    if (state.phase === 'running' || (state.phase === 'done' && !scene.final) || state.checking || moving) timer = setTimeout(render, 33);
  }

  function work(now: number) {
    if (!example?.steps) return;
    const steps = example.steps(valuesOf(state));
    const progress = (now - scene.started) / WORK_MS;
    scene.progress = Math.min(1, progress);
    scene.status = steps[Math.min(steps.length - 1, Math.floor(progress * steps.length))]!;
    scene.log = steps.slice(0, Math.floor(progress * steps.length) + 1);
    if (example.fails && !failed && progress > 0.8) {
      failed = true;
      scene.failure = example.fails;
      state = { ...state, phase: 'failed' };
      return;
    }
    if (progress < 1) return;
    state = { ...state, phase: 'done' };
    if (example.done && isLine(example.done)) scene.receipt = example.done;
    else scene.done = example.done;
    scene.ended = now;
    scene.fold = options.motion ? FOLD : 0;
    const fold = () => {
      if (scene.fold > 0) scene.fold--;
      else if (Date.now() - scene.ended > 400) scene.final = true;
      if (!scene.final) lookups.push(setTimeout(fold, 30));
    };
    fold();
  }

  function update(next: State) {
    const prev = state;
    const now = Date.now();
    state = next;
    animate(scene, prev, next, now);
    if (next.phase === 'running' && prev.phase !== 'running') startWork(scene, now);
    const { checking } = next;
    if (checking && checking !== prev.checking) {
      scene.checking = now;
      void checking.verdict.then((problem) => {
        if (state.checking === checking) update(settle(state, problem));
      });
    }
    // The first suggestions are here at once. Later ones take as long as a quick request.
    for (const query of wanted(state)) {
      if (query === '') state = receive(state, query, find(query));
      else lookups.push(setTimeout(() => update(receive(state, query, find(query))), 160));
    }
    if (player && next.phase === 'running' && prev.phase !== 'running') {
      // The next question is usually here at once, and until then the screen stays as it is.
      clearTimeout(timer);
      timer = setTimeout(render, 100);
      return player.resume(prev.phase);
    }
    render();
  }

  reset();
  return {
    press(key: Key) {
      if (state.phase === 'done') return scene.final ? reset() : undefined;
      update(press(state, key));
    },
    reset,
    stop() {
      player = undefined;
      stop();
    },
    resize(next: number) {
      if (next === cols) return;
      cols = next;
      render();
    },
    setTheme(next: Theme) {
      theme = next;
      view = createView(createLook());
      render();
    },
  };
}
export type Session = ReturnType<typeof createSession>;
