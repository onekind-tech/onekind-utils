'use client';
import { Character, CHARACTER_TYPES, EXPRESSIONS, EYES, MOTIONS, skinNames, type CharacterProps } from '@onekind/bloop';
import '@onekind/bloop/skins';
import { useState, type ReactNode } from 'react';

const COLOURS = ['#438bff', '#f5b32f', '#8b5cf6', '#f0574c', '#e85bb5', '#9bd61f', '#f58fae', '#18b592'];
const LISTS = { type: CHARACTER_TYPES, skin: skinNames(), eyes: EYES, expression: EXPRESSIONS };
const chip = 'rounded-full border border-white/10 px-2.5 py-1 text-[13px] transition-colors hover:border-white/30 aria-pressed:border-transparent aria-pressed:bg-ink aria-pressed:text-black';

/** A character in a page. The skins come with it. */
export function Bloop(props: CharacterProps) {
  return <Character {...props} />;
}

/** A row of characters. */
export function Stage({ children }: { children: ReactNode }) {
  return <div className="not-prose my-6 flex flex-wrap items-center justify-center gap-x-8 gap-y-4 rounded-xl border border-white/10 bg-black/30 p-6">{children}</div>;
}

/** Every value of one prop, drawn and named. */
export function Cast({ of, ...rest }: { of: keyof typeof LISTS } & Partial<CharacterProps>) {
  return (
    <div className="not-prose my-6 grid grid-cols-[repeat(auto-fill,minmax(92px,1fr))] gap-2">
      {LISTS[of].map((value, i) => (
        <figure key={value} className="flex flex-col items-center gap-1 rounded-xl border border-white/10 bg-black/30 px-1 py-2">
          <Character {...({ type: 'circle', color: COLOURS[i % COLOURS.length], ...rest, [of]: value } as CharacterProps)} size={76} />
          <figcaption className="font-mono text-xs text-ink/60">{value}</figcaption>
        </figure>
      ))}
    </div>
  );
}

function Chips<T extends string>({ name, value, options, onPick }: { name: string; value: T; options: readonly T[]; onPick: (value: T) => void }) {
  return (
    <div role="group" aria-label={name} className="flex flex-wrap gap-1.5">
      {options.map((option) => (
        <button key={option} type="button" className={chip} aria-pressed={option === value} onClick={() => onPick(option)}>
          {option}
        </button>
      ))}
    </div>
  );
}

function Choice<T extends string>({ name, value, options, onPick }: { name: string; value: T; options: readonly T[]; onPick: (value: T) => void }) {
  return (
    <label className="flex flex-1 flex-col gap-1 font-mono text-[11px] uppercase tracking-[0.1em] text-ink/55">
      {name}
      <select
        className="rounded-lg border border-white/10 bg-fd-background px-2.5 py-1.5 font-display text-sm normal-case tracking-normal text-ink"
        value={value}
        onChange={(event) => onPick(event.target.value as T)}
      >
        {options.map((option) => (
          <option key={option}>{option}</option>
        ))}
      </select>
    </label>
  );
}

/** A character to change, with the code that makes it. */
export function BloopPlayground() {
  const [look, setLook] = useState<Required<Pick<CharacterProps, 'type' | 'skin' | 'color' | 'expression' | 'motion'>>>({ type: 'computer', skin: 'fuzzy', color: COLOURS[0], expression: 'happy', motion: 'idle' });
  const [replay, setReplay] = useState(0);
  const change = (next: Partial<typeof look>) => setLook({ ...look, ...next });
  const props = Object.entries(look).filter(([name, value]) => name !== 'motion' || value !== 'idle');
  const code = `<Character\n${props.map(([name, value]) => `  ${name}="${value}"`).join('\n')}\n/>`;

  return (
    <div className="not-prose my-6 grid overflow-hidden rounded-xl border border-white/10 bg-gradient-to-b from-white/[0.045] to-white/[0.012] sm:grid-cols-[minmax(0,15rem)_minmax(0,1fr)]">
      <div className="grid place-items-center p-4" style={{ background: `radial-gradient(circle at 50% 45%, color-mix(in oklab, ${look.color} 24%, transparent), transparent 70%)` }}>
        <Character {...look} replay={replay} follow size={208} label={`A ${look.expression} ${look.skin} ${look.type}`} style={{ maxWidth: '100%', height: 'auto' }} />
      </div>
      <div className="flex min-w-0 flex-col gap-3 border-t border-white/8 p-4 sm:border-l sm:border-t-0">
        <div className="flex gap-3">
          <Choice name="Body" value={look.type} options={CHARACTER_TYPES} onPick={(type) => change({ type })} />
          <Choice name="Material" value={look.skin} options={LISTS.skin} onPick={(skin) => change({ skin })} />
        </div>
        <div role="group" aria-label="Colour" className="flex flex-wrap items-center gap-1.5">
          {COLOURS.map((color) => (
            <button key={color} type="button" aria-label={color} aria-pressed={look.color === color} className="size-6 rounded-full outline-offset-2 outline-ink aria-pressed:outline-2" style={{ background: color }} onClick={() => change({ color })} />
          ))}
          <label className={`${chip} ml-1 flex cursor-pointer items-center gap-2`}>
            Any
            <input type="color" className="size-4 cursor-pointer border-0 bg-transparent p-0" value={look.color} onChange={(event) => change({ color: event.target.value })} />
          </label>
        </div>
        <Chips name="Expression" value={look.expression} options={EXPRESSIONS} onPick={(expression) => change({ expression })} />
        <Chips
          name="Motion"
          value={look.motion}
          options={MOTIONS}
          onPick={(motion) => {
            setReplay(replay + 1);
            change({ motion });
          }}
        />
        <pre className="mt-auto whitespace-pre-wrap rounded-lg border border-white/8 bg-black/40 px-3 py-2.5 font-mono text-[12.5px] leading-relaxed text-ink/85">{code}</pre>
      </div>
    </div>
  );
}
