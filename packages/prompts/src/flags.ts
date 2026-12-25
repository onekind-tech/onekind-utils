// Command-line flags fill fields in advance: --lang ts, --packages hono,zod, --git, --no-git.
import { parseArgs } from 'node:util';
import type { Spec } from './fields.ts';
import type { Given } from './state.ts';

export const flagName = (key: string) => key.replace(/([a-z0-9])([A-Z])/g, '$1-$2').replace(/[_\s]+/g, '-').toLowerCase();

/** Reads only flags named after a field. Everything else in `args` is left to the author's own parser. */
export function givenFrom(fields: Spec[], args: string[]): Given[] {
  const options: Record<string, { type: 'string' | 'boolean'; multiple: true }> = {};
  for (const f of fields) {
    const name = flagName(f.key);
    options[name] = { type: f.kind === 'confirm' ? 'boolean' : 'string', multiple: true };
    if (f.kind === 'confirm') options[`no-${name}`] ??= { type: 'boolean', multiple: true };
  }
  const { values, tokens } = parseArgs({ args, options, strict: false, allowPositionals: true, tokens: true });

  return fields.map((f): Given => {
    const name = flagName(f.key);
    const source = `--${name}`;
    const all = values[name] as (string | boolean)[] | undefined;
    if (f.kind === 'confirm') {
      const last = tokens.findLast((t) => t.kind === 'option' && (t.name === name || t.name === `no-${name}`));
      if (last?.kind !== 'option') return { value: f.default, source: f.source };
      const on = last.name === name;
      if (last.value === undefined) return { value: on, source: on ? source : `--no-${name}` };
      return /^(true|false)$/.test(last.value) ? { value: on === (last.value === 'true'), source } : { problem: `${source}: use ${source} or --no-${name}` };
    }
    if (!all) return { value: f.default, source: f.source };
    // A password on the command line is visible in shell history and to other users of the machine.
    if (f.kind === 'password') return { problem: `${source} is ignored: passwords are not read from flags` };
    if (all.includes(true)) return { problem: `${source} needs a value` };
    if (!f.multiple) return { value: all.at(-1), source };
    return { value: (all as string[]).flatMap((v) => v.split(',')).map((v) => v.trim()).filter(Boolean), source };
  });
}
