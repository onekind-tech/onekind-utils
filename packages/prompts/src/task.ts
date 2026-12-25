// Work without questions, where nothing can be redrawn: in CI, in a pipe, or in plain mode.
import { clean, messageOf } from './chars.ts';
import { quietContext, type Job, type Outcome } from './job.ts';
import { fill } from './state.ts';
import { duration } from './scene.ts';

export async function runQuiet(job: Job): Promise<Outcome> {
  // On stderr, so that a command's real output can still be piped.
  const print = (line: string) => process.stderr.write(`${line}\n`);
  const words = (line: string) => fill({ flow: job.flow, answers: [] }, clean(line)).map((part) => part.text).join('');
  const label = words(job.flow.texts[0]!);
  const started = Date.now();
  print(`${label}...`);
  try {
    const result = await job.work!({} as never, quietContext((line) => print(`  ${line}`)));
    if (job.done !== false) {
      const text = typeof job.done === 'function' ? job.done({} as never, result as never) : job.done!;
      print(`Done: ${words(text)} (${duration(Date.now() - started)})`);
    }
    return { answers: {}, result };
  } catch (error) {
    print(`Failed: ${label}: ${messageOf(error)}`);
    throw error;
  }
}
