// Dates as people write them. Days are whole numbers since 1970, so there are no time zones to get wrong.
import type { Spec } from './fields.ts';
import type { Item } from './kinds.ts';

const DAY = 86_400_000;
const WEEKDAYS = ['sunday', 'monday', 'tuesday', 'wednesday', 'thursday', 'friday', 'saturday'];
const MONTHS = ['january', 'february', 'march', 'april', 'may', 'june', 'july', 'august', 'september', 'october', 'november', 'december'];
const short = (name: string) => name[0]!.toUpperCase() + name.slice(1, 3);

const parts = (day: number) => {
  const d = new Date(day * DAY);
  return { y: d.getUTCFullYear(), m: d.getUTCMonth(), d: d.getUTCDate(), w: d.getUTCDay() };
};
/** The day, or undefined if there is no such date. Months count from 0. */
function make(y: number, m: number, d: number): number | undefined {
  const day = Date.UTC(y, m, d) / DAY;
  const p = parts(day);
  return p.y === y && p.m === m && p.d === d ? day : undefined;
}
const addMonths = (day: number, n: number) => {
  const { y, m, d } = parts(day);
  const last = parts(Date.UTC(y, m + n + 1, 0) / DAY).d;
  return Date.UTC(y, m + n, Math.min(d, last)) / DAY;
};

export const toISO = (day: number) => new Date(day * DAY).toISOString().slice(0, 10);
export function fromISO(text: string): number | undefined {
  const m = /^(\d{4})-(\d{1,2})-(\d{1,2})$/.exec(text);
  return m ? make(+m[1]!, +m[2]! - 1, +m[3]!) : undefined;
}
/** Today where the person is. */
export function today(): number {
  const now = new Date();
  return Date.UTC(now.getFullYear(), now.getMonth(), now.getDate()) / DAY;
}

function nameOf(day: number): string {
  const { y, m, d, w } = parts(day);
  return `${short(WEEKDAYS[w]!)} ${d} ${short(MONTHS[m]!)} ${y}`;
}
function distance(day: number, now: number): string {
  const n = day - now;
  if (Math.abs(n) < 2) return ['yesterday', 'today', 'tomorrow'][n + 1]!;
  const [count, unit] = Math.abs(n) < 14 ? [Math.abs(n), 'days'] : [Math.round(Math.abs(n) / 7), 'weeks'];
  return n > 0 ? `in ${count} ${unit}` : `${count} ${unit} ago`;
}
function spanOf(from: number, to: number): string {
  const a = parts(from);
  const b = parts(to);
  const end = `${b.d} ${short(MONTHS[b.m]!)} ${b.y}`;
  if (from === to) return end;
  const month = a.m !== b.m || a.y !== b.y ? ` ${short(MONTHS[a.m]!)}` : '';
  return `${a.d}${month}${a.y !== b.y ? ` ${a.y}` : ''} to ${end}`;
}

const shift = (from: number, n: number, unit: string) =>
  unit[0] === 'm' ? addMonths(from, n) : from + n * (unit[0] === 'w' ? 7 : 1);

/** Every day the text could mean, likeliest first. The full date is always shown, so guesses are safe. */
function readDays(text: string, now: number): number[] {
  const q = text.toLowerCase().replace(/,/g, ' ').replace(/\s+/g, ' ').trim();
  const found: (number | undefined)[] = [fromISO(q)];
  if (q.length >= 2) ['today', 'tomorrow', 'yesterday'].forEach((w, i) => w.startsWith(q) && found.push(now + [0, 1, -1][i]!));

  let m = /^([+-])(\d{1,5})$/.exec(q);
  if (m) found.push(now + +q);
  m = /^(in )?(\d{1,4}) ?(d|days?|w|weeks?|months?)( ago)?$/.exec(q);
  if (m) found.push(shift(now, +m[2]! * (m[4] ? -1 : 1), m[3]!));

  m = /^(next |last |this )?([a-z]{2,})$/.exec(q);
  const weekday = m ? WEEKDAYS.findIndex((w) => w.startsWith(m![2]!)) : -1;
  if (weekday >= 0) {
    const ahead = (weekday - parts(now).w + 7) % 7;
    const next = now + (ahead || 7);
    const last = now + ahead - 7;
    found.push(...(m![1] === 'last ' ? [last] : m![1] === 'next ' ? [next] : [now + ahead, last]));
  }

  // The nearest date from today on, then the one before it.
  const nearest = (days: (number | undefined)[]) => {
    const real = days.filter((d) => d !== undefined).sort((a, b) => a - b);
    const next = real.findIndex((d) => d >= now);
    found.push(next < 0 ? undefined : real[next], next < 0 ? real.at(-1) : real[next - 1]);
  };
  const { y, m: thisMonth } = parts(now);
  const onDate = (d: number, month: number, year?: number) =>
    year ? found.push(make(year, month, d)) : nearest([y - 1, y, y + 1].map((x) => make(x, month, d)));

  const dayFirst = /^(\d{1,2})(?:st|nd|rd|th)?(?: ?([a-z]{3,}))?(?: (\d{4}))?$/.exec(q);
  const monthFirst = /^([a-z]{3,})(?: (\d{1,2})(?:st|nd|rd|th)?)?(?: (\d{4}))?$/.exec(q);
  const word = dayFirst?.[2] ?? monthFirst?.[1];
  const month = word ? MONTHS.findIndex((x) => x.startsWith(word)) : -1;
  if (month >= 0) onDate(+(dayFirst?.[1] ?? monthFirst?.[2] ?? 1), month, +(dayFirst?.[3] ?? monthFirst?.[3] ?? 0));
  else if (dayFirst && !word && !dayFirst[3]) {
    nearest([-2, -1, 0, 1, 2].map((n) => {
      const first = parts(addMonths(make(y, thisMonth, 1)!, n));
      return make(first.y, first.m, +dayFirst[1]!);
    }));
  }

  // 3/4 is March or April depending on where you live, so offer both.
  m = /^(\d{1,2})[/.](\d{1,2})(?:[/.](\d{4}))?$/.exec(q);
  if (m) {
    onDate(+m[1]!, +m[2]! - 1, +(m[3] ?? 0));
    onDate(+m[2]!, +m[1]! - 1, +(m[3] ?? 0));
  }
  return [...new Set(found.filter((d) => d !== undefined && Math.abs(d) < 1_000_000))] as number[];
}

type Range = { from: number; to: number; name?: string };

function presets(now: number): Range[] {
  const { y, m, w } = parts(now);
  const monday = now - ((w + 6) % 7);
  const month = make(y, m, 1)!;
  return [
    { name: 'the last 7 days', from: now - 6, to: now },
    { name: 'today', from: now, to: now },
    { name: 'yesterday', from: now - 1, to: now - 1 },
    { name: 'this week', from: monday, to: monday + 6 },
    { name: 'last week', from: monday - 7, to: monday - 1 },
    { name: 'the last 30 days', from: now - 29, to: now },
    { name: 'this month', from: month, to: addMonths(month, 1) - 1 },
    { name: 'last month', from: addMonths(month, -1), to: month - 1 },
    { name: 'this year', from: make(y, 0, 1)!, to: make(y, 11, 31)! },
  ];
}

function readRanges(text: string, now: number): Range[] {
  const q = text.toLowerCase().replace(/\s+/g, ' ').trim();
  const found = presets(now).filter((r) => r.name!.includes(q) || r.name!.replace('the ', '').includes(q));

  const counted = /^(?:the )?(last|past|next) (\d{1,4}) (days?|weeks?|months?)$/.exec(q);
  if (counted && +counted[2]!) {
    const [, way, n, unit] = counted;
    const name = `the ${way} ${n} ${unit}`;
    found.push(way === 'next' ? { name, from: now + 1, to: shift(now, +n!, unit!) } : { name, from: shift(now, -+n!, unit!) + 1, to: now });
  }
  const since = /^since (.+)$/.exec(q);
  if (since) for (const from of readDays(since[1]!, now)) if (from <= now) found.push({ from, to: now });

  const ends = /^(\d{4}-\d{1,2}-\d{1,2})\/(\d{4}-\d{1,2}-\d{1,2})$/.exec(q)?.slice(1) ?? q.split(/ to | - |\.\.|–/);
  if (ends.length === 2 && ends[0] && ends[1]) {
    // "3 to 12 dec": the first day borrows the month and year of the second.
    const start = /^ ?\d{1,2} ?$/.test(ends[0]) ? `${ends[0].trim()} ${ends[1].trim().replace(/^\d{1,2}(st|nd|rd|th)?\b/, '')}` : ends[0];
    const pairs = readDays(ends[1], now).flatMap((to) => readDays(start, now).map((from) => ({ from, to })));
    found.push(...pairs.filter((r) => r.from <= r.to).sort((a, b) => a.to - a.from - (b.to - b.from) || Math.abs(a.to - now) - Math.abs(b.to - now)));
  } else found.push(...readDays(q, now).map((day) => ({ from: day, to: day })));

  const seen = new Set<string>();
  return found.filter((r) => !seen.has(`${r.from}/${r.to}`) && seen.add(`${r.from}/${r.to}`));
}

export const isDate = (f: Spec) => f.kind === 'date' || f.kind === 'dateRange';

/** What a date field offers for some typed text. With none: the days around `current`, or ready-made ranges. */
export function suggest(f: Spec, text: string, current?: string): Item[] {
  const { now, min = -Infinity, max = Infinity } = f.days!;
  const q = text.trim();
  const outside = (from: number, to: number) => (from < min ? `the first is ${nameOf(min)}` : to > max ? `the last is ${nameOf(max)}` : '');
  if (f.kind === 'dateRange') {
    const list = q ? readRanges(q, now) : presets(now);
    if (!q && current) {
      const [from, to] = current.split('/').map((x) => fromISO(x)!) as [number, number];
      if (!list.some((r) => r.from === from && r.to === to)) list.unshift({ from, to });
    }
    return list.map(({ from, to, name }) => ({
      value: `${toISO(from)}/${toISO(to)}`, label: name ?? spanOf(from, to), hint: outside(from, to) || (name ? spanOf(from, to) : ''), disabled: !!outside(from, to),
    }));
  }
  let days: number[];
  if (q) days = readDays(q, now);
  else {
    const centre = Math.max(min, Math.min(max, (current && fromISO(current)) || now));
    const first = Math.max(min, centre - 366);
    days = Array.from({ length: Math.min(max, centre + 366) - first + 1 }, (_, i) => first + i);
  }
  return days.map((day) => ({ value: toISO(day), label: nameOf(day), hint: outside(day, day) || distance(day, now), disabled: !!outside(day, day) }));
}

/** Where the slot starts when nothing is typed: on today, or as near as the limits allow. */
export function restingAt(f: Spec, items: Item[]): number {
  if (f.kind === 'dateRange') return items.findIndex((i) => !i.disabled);
  const { now } = f.days!;
  const first = items.length ? fromISO(String(items[0]!.value))! : 0;
  return Math.max(items.length ? 0 : -1, Math.min(items.length - 1, now - first));
}
