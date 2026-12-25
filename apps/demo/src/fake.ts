import { setTimeout as sleep } from 'node:timers/promises';
import type { WorkContext } from '@onekind/prompts';

type Package = { value: string; hint: string };

const PACKAGES: Package[] = [
  ['hono', 'web framework'],
  ['zod', 'validation'],
  ['drizzle', 'database toolkit'],
  ['vitest', 'test runner'],
  ['react', 'user interfaces'],
  ['tailwindcss', 'utility-first styles'],
  ['better-auth', 'authentication'],
  ['stripe', 'payments'],
  ['prisma', 'database client'],
  ['express', 'web framework'],
  ['fastify', 'web framework'],
  ['valibot', 'validation'],
  ['kysely', 'SQL query builder'],
  ['playwright', 'browser tests'],
  ['pino', 'logging'],
  ['resend', 'email'],
  ['bullmq', 'job queues'],
  ['date-fns', 'dates'],
  ['nanoid', 'short ids'],
  ['svelte', 'user interfaces'],
].map(([name, hint]) => ({ value: name!, hint: hint! }));

let failures = 0;

/** A pretend registry. Searching for "error" fails every other time, to show the retry state. */
export async function findPackages(query: string, { signal }: { signal: AbortSignal }): Promise<Package[]> {
  await sleep(100 + Math.random() * 500, undefined, { signal });
  if (query === 'error' && failures++ % 2 === 0) throw new Error('the registry did not respond');
  const q = query.toLowerCase();
  if (!q) return PACKAGES.slice(0, 8);
  const rank = (p: Package) => (p.value.startsWith(q) ? 0 : p.value.includes(q) ? 1 : p.hint.includes(q) ? 2 : 3);
  return PACKAGES.filter((p) => rank(p) < 3).sort((a, b) => rank(a) - rank(b));
}

/** Pretend work: three seconds, split over the given steps. */
export async function work(steps: string[], { log, progress, signal }: WorkContext) {
  const ticks = 60;
  for (let i = 0; i < ticks; i++) {
    const step = steps[(i * steps.length) / ticks];
    if (step) log(step);
    await sleep(3000 / ticks, undefined, { signal });
    progress((i + 1) / ticks);
  }
}
