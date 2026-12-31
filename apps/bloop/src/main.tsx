import {
  Character,
  CHARACTER_TYPES,
  EXPRESSIONS,
  EYES,
  MOTIONS,
  skinNames,
  type CharacterProps,
  type CharacterType,
  type Eyes,
} from '@onekind/bloop';
import '@onekind/bloop/skins';
import { StrictMode, useEffect, useState, type ReactNode } from 'react';
import { createRoot } from 'react-dom/client';
import './style.css';

type Looks = 'type' | 'color' | 'accent' | 'skin' | 'eyes' | 'expression' | 'motion' | 'text' | 'follow';
type Look = { [Name in Looks]-?: NonNullable<CharacterProps[Name]> };

const START: Look = {
  type: 'computer',
  color: '#438bff',
  accent: '#ffe3a3',
  skin: 'fuzzy',
  eyes: 'pip',
  expression: 'happy',
  motion: 'idle',
  text: '',
  follow: true,
};
const COLOURS = ['#438bff', '#f5b32f', '#8b5cf6', '#f0574c', '#e85bb5', '#9bd61f', '#f58fae', '#18b592', '#e9702a', '#e6d3b3'];
const SKINS = skinNames();
const DEVICES: [CharacterType, string][] = [
  ['computer', '#3f86ee'],
  ['phone', '#ec5f8d'],
  ['walkie', '#17b392'],
  ['briefcase', '#ec6f1f'],
  ['printer', '#e9d6b8'],
  ['camera', '#8a5cf0'],
];
const CAST: [CharacterType, Eyes, string][] = [
  ['clover', 'pip', '#f5b32f'],
  ['half', 'owl', '#9b6cf5'],
  ['triangle', 'block', '#f0574c'],
  ['clover', 'odd', '#e052ae'],
  ['square', 'visor', '#a4d92b'],
  ['slant', 'moon', '#f58fae'],
  ['quarter', 'tall', '#3f6df0'],
  ['circle', 'mono', '#dfe4ea'],
];
const ROWS: [string, string[]][] = [
  ['Playful', ['fuzzy', 'jelly', 'clay', 'knit', 'jelly', 'leather', 'velvet', 'terrazzo']],
  ['Premium', ['metal', 'ceramic', 'jelly', 'chrome', 'metal', 'clay', 'marble', 'holographic']],
  ['Earthy', ['clay', 'ceramic', 'stone', 'terrazzo', 'velvet', 'ribbed', 'fuzzy', 'wood']],
  ['Glow', Array<string>(8).fill('glow')],
];

/** The page keeps what was picked in its address, so that a look can be sent to someone. */
function fromAddress(): Look {
  const look: Record<string, unknown> = { ...START };
  for (const [name, value] of new URLSearchParams(location.hash.slice(1)))
    if (name in START) look[name] = name === 'follow' ? value === 'true' : value;
  return look as Look;
}
function toAddress(look: Look) {
  const changed = Object.entries(look).filter(([name, value]) => value !== START[name as keyof Look]);
  history.replaceState(null, '', changed.length ? `#${new URLSearchParams(changed.map(([name, value]) => [name, String(value)]))}` : location.pathname);
}

function codeOf(look: Look) {
  const lines = Object.entries(look)
    .filter(([name, value]) => name === 'type' || (value !== '' && value !== false && !(name === 'eyes' && value === 'pip') && !(name === 'motion' && value === 'idle') && !(name === 'accent' && value === START.accent)))
    .map(([name, value]) => (value === true ? `  ${name}` : `  ${name}="${value}"`));
  return `import { Character } from '@onekind/bloop';\nimport '@onekind/bloop/skins';\n\n<Character\n${lines.join('\n')}\n/>`;
}

function Group({ name, children }: { name: string; children: ReactNode }) {
  return (
    <fieldset>
      <legend>{name}</legend>
      {children}
    </fieldset>
  );
}

function Chips<T extends string>({ value, options, onPick }: { value: T; options: readonly T[]; onPick: (value: T) => void }) {
  return (
    <div className="chips">
      {options.map((option) => (
        <button key={option} type="button" aria-pressed={option === value} onClick={() => onPick(option)}>
          {option}
        </button>
      ))}
    </div>
  );
}

/** A choice shown as what it makes. */
function Pictures<T extends string>({ value, options, onPick, draw }: { value: T; options: readonly T[]; onPick: (value: T) => void; draw: (option: T) => CharacterProps }) {
  return (
    <div className="pictures">
      {options.map((option) => (
        <button key={option} type="button" aria-pressed={option === value} onClick={() => onPick(option)}>
          <Character {...draw(option)} motion="still" size={44} />
          <span>{option}</span>
        </button>
      ))}
    </div>
  );
}

function App() {
  const [look, setLook] = useState(fromAddress);
  const [replay, setReplay] = useState(0);
  const [copied, setCopied] = useState(false);
  const change = (next: Partial<Look>) => setLook((now) => ({ ...now, ...next }));
  useEffect(() => toAddress(look), [look]);
  useEffect(() => {
    if (!copied) return;
    const timer = setTimeout(() => setCopied(false), 1600);
    return () => clearTimeout(timer);
  }, [copied]);

  const pick = <T,>(list: readonly T[]) => list[Math.floor(Math.random() * list.length)]!;
  const surprise = () =>
    change({ type: pick(CHARACTER_TYPES), skin: pick(SKINS), color: pick(COLOURS), eyes: pick(EYES), expression: pick(EXPRESSIONS), text: '' });
  const show = (next: Partial<Look>) => {
    change({ text: '', ...next });
    scrollTo({ top: 0, behavior: matchMedia('(prefers-reduced-motion: reduce)').matches ? 'auto' : 'smooth' });
  };
  const code = codeOf(look);

  return (
    <main style={{ '--tint': look.color }}>
      <header>
        <h1>Bloop</h1>
        <p>Animated 3D characters for the web. Pick a body, a material and a mood, then copy the code.</p>
      </header>

      <section className="studio">
        <div className="stage">
          <div className="spot">
            <Character {...look} replay={replay} size={360} style={{ width: '100%', height: 'auto' }} label={`A ${look.expression} ${look.skin} ${look.type}`} />
          </div>
          <div className="actions">
            <button type="button" className="primary" onClick={surprise}>
              Surprise me
            </button>
            <button type="button" onClick={() => (look.motion === 'celebrate' ? setReplay(replay + 1) : change({ motion: 'celebrate' }))}>
              Celebrate
            </button>
            <button type="button" onClick={() => setLook(START)}>
              Reset
            </button>
          </div>
          <div className="code">
            <pre>{code}</pre>
            <button type="button" onClick={() => navigator.clipboard.writeText(code).then(() => setCopied(true))}>
              {copied ? 'Copied' : 'Copy'}
            </button>
          </div>
        </div>

        <div className="controls">
          <Group name="Body">
            <Pictures value={look.type} options={CHARACTER_TYPES} onPick={(type) => change({ type })} draw={(type) => ({ type, color: look.color })} />
          </Group>
          <Group name="Material">
            <Pictures value={look.skin} options={SKINS} onPick={(skin) => change({ skin })} draw={(skin) => ({ type: 'circle', skin, color: look.color, accent: look.accent })} />
          </Group>
          <Group name="Colour">
            <div className="chips">
              {COLOURS.map((color) => (
                <button key={color} type="button" className="swatch" style={{ background: color }} aria-label={color} aria-pressed={look.color === color} onClick={() => change({ color })} />
              ))}
              <label className="well">
                Custom <input type="color" value={look.color} onChange={(event) => change({ color: event.target.value })} />
              </label>
              <label className="well">
                Accent <input type="color" value={look.accent} onChange={(event) => change({ accent: event.target.value })} />
              </label>
            </div>
          </Group>
          <Group name="Expression">
            <Chips value={look.expression} options={EXPRESSIONS} onPick={(expression) => change({ expression })} />
          </Group>
          <Group name="Eyes">
            <Chips value={look.eyes} options={EYES} onPick={(eyes) => change({ eyes })} />
          </Group>
          <Group name="Motion">
            <Chips
              value={look.motion}
              options={MOTIONS}
              onPick={(motion) => {
                if (motion === look.motion) setReplay(replay + 1);
                change({ motion });
              }}
            />
          </Group>
          <Group name="Text">
            <div className="chips">
              <input type="text" aria-label="Text" placeholder="Replaces the face. A printer prints it." maxLength={24} value={look.text} onChange={(event) => change({ text: event.target.value })} />
              <label className="well">
                <input type="checkbox" checked={look.follow} onChange={(event) => change({ follow: event.target.checked })} /> Follow the pointer
              </label>
            </div>
          </Group>
        </div>
      </section>

      <section>
        <h2>Devices</h2>
        <p className="hint">Each has its own way of working. Click any character on this page to open it above.</p>
        <div className="grid six">
          {DEVICES.map(([type, color], i) => {
            const accent = type === 'walkie' ? '#4ff0f0' : '#ffe3a3';
            const expression = i % 2 ? 'sleepy' : 'happy';
            return (
              <button type="button" className="tile" key={type} aria-label={`Open the ${type}`} onClick={() => show({ type, color, accent, expression, skin: 'clay', motion: 'working' })}>
                <Character type={type} color={color} accent={accent} expression={expression} motion="working" size={150} />
              </button>
            );
          })}
        </div>
      </section>

      <section>
        <h2>Materials</h2>
        {ROWS.map(([name, skins]) => (
          <div className="row" key={name}>
            <h3>{name}</h3>
            <div className="grid eight">
              {CAST.map(([type, eyes, base], i) => {
                const skin = skins[i]!;
                const color = name === 'Glow' && type === 'circle' ? '#38a8ff' : skin === 'wood' ? '#d9995b' : base;
                const accent = skin === 'marble' ? '#d9b27c' : '#6fb2e8';
                return (
                  <button type="button" className="tile" key={i} aria-label={`Open the ${skin} ${type}`} onClick={() => show({ type, eyes, color, accent, skin, expression: 'neutral', motion: 'idle' })}>
                    <Character type={type} eyes={eyes} color={color} accent={accent} skin={skin} size={112} follow />
                  </button>
                );
              })}
            </div>
          </div>
        ))}
      </section>

      <section>
        <h2>Sizes</h2>
        <p className="hint">Small ones are drawn with less detail, so a long list stays light.</p>
        <div className="sizes">
          {[24, 32, 48, 64, 96, 144].map((size) => (
            <Character key={size} type="phone" color="#ec5f8d" size={size} />
          ))}
          {[24, 32, 48, 64, 96, 144].map((size) => (
            <Character key={size} type="clover" color="#f5b32f" skin="fuzzy" size={size} />
          ))}
        </div>
      </section>
    </main>
  );
}

declare module 'react' {
  interface CSSProperties {
    '--tint'?: string;
  }
}

createRoot(document.getElementById('root')!).render(
  <StrictMode>
    <App />
  </StrictMode>,
);
