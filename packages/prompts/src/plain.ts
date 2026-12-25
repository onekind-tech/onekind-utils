// The plain driver: numbered options, one question at a time, nothing redrawn.
// For screen readers and basic terminals. It shares its state and validation with the interactive driver.
import { createInterface } from 'node:readline';
import { Writable } from 'node:stream';
import { clean, messageOf } from './chars.ts';
import { isDate } from './dates.ts';
import { CancelError, quietContext, type CountContext, type Job, type Outcome } from './job.ts';
import { createPlayer, fillFrom } from './player.ts';
import {
  commit, describe, fieldOf, fill, initial, isLine, isOptional, isText, optionsOf, parse, press, settle, tidy, toItem, valuesOf, wordFor,
  type Answer, type Given, type Item, type State,
} from './state.ts';
import { duration } from './view.ts';

const BACK = '<';

const sentence = (s: State, first?: string) => describe(s, first, '...', '(hidden)');

export function runPlain(job: Job, given: Given[]): Promise<Outcome> {
  const { stdin, stdout } = process;
  return new Promise((resolve, reject) => {
    let muted = false;
    const output = new Writable({
      write(chunk, _, next) {
        if (!muted) stdout.write(chunk);
        next();
      },
    });
    const rl = createInterface({ input: stdin, output, terminal: true });
    const print = (line = '') => stdout.write(`${line}\n`);
    let work: AbortController | undefined;
    let failure: unknown;
    let finished = false;

    function finish() {
      finished = true;
      rl.close();
    }
    function cancel() {
      if (finished) return;
      const what = work ? 'Stopped' : 'Cancelled';
      work?.abort();
      finish();
      print(`\n${what}`);
      reject(new CancelError(what, failure === undefined ? undefined : { cause: failure }));
    }
    rl.on('SIGINT', cancel);
    rl.on('close', cancel); // ctrl+d

    const question = (text: string, secret = false) => new Promise<string>((answer) => {
      rl.question(text, (line) => {
        if (secret) print();
        muted = false;
        answer(line);
      });
      muted = secret;
    });

    /** Numbers or names, separated by commas. */
    function pick(line: string, items: Item[], multiple: boolean): Item[] | string {
      const out: Item[] = [];
      for (const part of (multiple ? line.split(',') : [line]).map((p) => p.trim()).filter(Boolean)) {
        const item = items[Number(part) - 1] ?? items.find((o) => o.label.toLowerCase() === part.toLowerCase());
        if (!item) return `"${part}" is not in the list`;
        if (item.disabled) return `${item.label} is unavailable`;
        if (!out.includes(item)) out.push(item);
      }
      return out;
    }
    const list = (items: Item[]) => items.forEach((o, i) => {
      const hint = [o.disabled && 'unavailable', o.hint].filter(Boolean).join(', ');
      print(`  ${i + 1}. ${o.label}${hint && ` (${hint})`}`);
    });

    /** Ask for one field. Returns the answer, or undefined to go back. */
    async function askField(s: State): Promise<Answer | undefined> {
      const f = fieldOf(s);
      const name = clean(f.key);
      const had = s.answers[s.active];
      const keep = had === undefined ? isOptional(f) ? ` [enter for ${clean(f.empty!)}]` : '' : ` [enter keeps ${f.kind === 'password' ? 'the current one' : wordFor(s, s.active)}]`;
      if (f.hint) print(`  ${f.hint}`);
      if (isText(f)) {
        const line = await question(`${name}${keep}: `, f.kind === 'password');
        if (line === BACK) return undefined;
        return !line && had !== undefined ? had : tidy(f, line);
      }
      if (isDate(f)) {
        const example = f.kind === 'range' ? 'last 7 days, or 2026-12-01 to 2026-12-25' : 'tomorrow, or 2026-12-25';
        for (;;) {
          const line = (await question(`${name}, such as ${example}${keep}: `)).trim();
          if (line === BACK) return undefined;
          if (!line && had !== undefined) return had;
          const parsed = parse(f, line, {});
          if ('answer' in parsed) return parsed.answer;
          print(`  ${line ? parsed.problem : 'A date is needed'}`);
        }
      }
      if (f.kind !== 'search') {
        const items = optionsOf(f, valuesOf(s));
        list(items);
        for (;;) {
          const line = (await question(`${name}, ${f.multiple ? 'numbers separated by commas, or nothing' : 'number'}${keep}: `)).trim();
          if (line === BACK) return undefined;
          if (!line && had !== undefined) return had;
          const picked = pick(line, items, !!f.multiple);
          if (typeof picked === 'string') print(`  ${picked}`);
          else if (picked.length || f.multiple) return picked;
        }
      }
      const picks: Item[] = [];
      for (;;) {
        if (picks.length) print(`  Chosen: ${picks.map((p) => p.label).join(', ')}`);
        const query = (await question(`Search ${name}${f.multiple ? ', or enter to finish' : ''}${picks.length ? '' : keep}: `)).trim();
        if (query === BACK) return undefined;
        if (!query && !picks.length && had !== undefined) return had;
        if (!query && f.multiple) return picks;
        let items: Item[];
        try {
          items = (await f.find!(query, { signal: new AbortController().signal, answers: valuesOf(s) })).map(toItem);
        } catch (error) {
          print(`  Search failed: ${messageOf(error)}`);
          continue;
        }
        if (!items.length) {
          print('  Nothing matches');
          continue;
        }
        list(items);
        const picked = pick(await question(`${f.multiple ? 'Numbers separated by commas' : 'Number'}, or enter to search again: `), items, !!f.multiple);
        if (typeof picked === 'string') print(`  ${picked}`);
        else if (!f.multiple && picked.length) return picked;
        else picks.push(...picked.filter((p) => !picks.some((q) => q.value === p.value)));
      }
    }

    /** Wait for asynchronous validation, if any is under way. */
    async function checked(s: State): Promise<State> {
      while (s.checking) s = settle(s, await s.checking.verdict);
      return s;
    }

    /** Talk until everything asked so far is answered and confirmed. Says which phase that ended in. */
    async function converse(s: State): Promise<{ s: State; from: State['phase'] }> {
      const { list } = s.flow;
      for (;;) {
        const from = s.phase;
        if (s.phase === 'ask') {
          print(`\n${list ? list.labels[s.active] : sentence(s)}`);
          if (s.problem) print(`  ${s.problem}`);
          const answer = await askField(s);
          s = answer === undefined ? press(s, { name: 'escape' }) : await checked(commit(s, s.active, answer));
        } else {
          print(list ? '' : `\n${sentence(s)}`);
          list?.labels.forEach((label, i) => print(`  ${label}: ${s.flow.fields[i]!.kind === 'password' ? '(hidden)' : wordFor(s, i)}`));
          s.sources.forEach((source, i) => source && print(`  ${wordFor(s, i)}: ${source}`));
          const line = await question(`Press enter to ${list?.current ? `run ${list.current.label}` : job.work ? 'run' : 'confirm'}${list ? `, ${BACK} to edit` : ''}: `);
          s = await checked(press(s, { name: line.trim() === BACK ? 'escape' : 'return' }));
        }
        if (s.phase === 'running') return { s, from };
      }
    }

    /** Do some work. If it fails, says whether to try again or to edit. */
    async function attempt(perform: (context: CountContext) => unknown): Promise<{ result: unknown } | 'retry' | 'edit'> {
      work = new AbortController();
      try {
        const result = await perform(quietContext((line) => print(`  ${line}`), work.signal));
        work = undefined;
        return { result };
      } catch (error) {
        if (finished) throw error;
        work = undefined;
        failure = error;
        print(`Failed: ${messageOf(error)}`);
        return (await question(`Press enter to retry, ${BACK} to edit, ctrl+c to quit: `)).trim() === BACK ? 'edit' : 'retry';
      }
    }

    function ending(s: State, result: unknown, since?: number) {
      if (job.done === false || (job.play && job.done === undefined)) return;
      const line = typeof job.done === 'function' ? job.done(valuesOf(s) as never, result as never) : job.done;
      const whole = line !== undefined && (job.play || typeof job.done === 'function' || isLine(line));
      const words = whole ? fill(s, clean(line)).map((part) => part.text).join('') : sentence(s, line);
      print(`Done: ${words}${since === undefined ? '' : ` (${duration(Date.now() - since)})`}`);
    }

    /** A flow asks through the player, one question at a time. */
    async function play({ body, given, completed }: NonNullable<Job['play']>): Promise<Outcome> {
      let state = initial(job.flow);
      const show = (next: State) => {
        converse(next).then(({ s, from }) => {
          state = s;
          player.resume(from);
        }).catch(fail);
      };
      const player = createPlayer(body, {
        get state() { return state; },
        set state(next) { state = next; },
        completed, show,
        fill: (f, _, answers) => fillFrom(f, given(f), answers),
        async attempt({ label, work: perform }) {
          for (;;) {
            const started = Date.now();
            print(`${label}...`);
            const outcome = await attempt(perform);
            if (outcome === 'retry') continue;
            if (outcome !== 'edit') {
              print(`Done: ${label} (${duration(Date.now() - started)})`);
              return outcome;
            }
            show({ ...state, phase: 'review' });
            return undefined;
          }
        },
      });
      const result = await player.start();
      ending(state, result);
      return { answers: valuesOf(state), result };
    }

    async function main(): Promise<Outcome> {
      print(`Type ${BACK} to go back, ctrl+c to quit.`);
      if (job.play) return play(job.play);
      let s = initial(job.flow, given);
      for (;;) {
        if (s.phase !== 'running') ({ s } = await converse(s));
        const started = Date.now();
        let result: unknown;
        if (job.work) {
          if (job.doing) print(sentence(s, job.doing));
          const outcome = await attempt((context) => job.work!(valuesOf(s) as never, context));
          if (outcome === 'retry') continue;
          if (outcome === 'edit') {
            s = { ...s, phase: 'review' };
            continue;
          }
          ({ result } = outcome);
        }
        ending(s, result, job.work && started);
        return { answers: valuesOf(s), result };
      }
    }
    const fail = (error: unknown) => {
      if (finished) return;
      finish();
      reject(error);
    };
    main().then((outcome) => {
      if (finished) return;
      finish();
      resolve(outcome);
    }, fail);
  });
}
