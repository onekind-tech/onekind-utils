// Dates in a sentence, then a spinner and a progress bar on their own.
import { setTimeout as sleep } from 'node:timers/promises';
import { ask, date, dateRange, progress, spinner } from '@onekind/prompts';

const { format } = await ask('Export orders from {period} as {format}, and remind me {due}', {
  period: dateRange(),
  format: ['CSV', 'JSON'],
  due: date(),
}, { agent: { command: 'pnpm demo:export' } });

const orders = await spinner('Finding orders', async ({ log, signal }) => {
  log('asking the warehouse');
  await sleep(1500, undefined, { signal });
  return 48;
}, { done: (n) => `Found {${n}} orders` });

await progress(`Writing {${format}}`, async ({ advance, signal }) => {
  for (let i = 0; i < orders; i++) {
    await sleep(45, undefined, { signal });
    advance();
  }
}, { total: orders, done: `Wrote {orders.${format.toLowerCase()}}` });
