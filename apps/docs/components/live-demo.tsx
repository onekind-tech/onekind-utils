'use client';
import { useEffect, useRef, useState, type CSSProperties, type KeyboardEvent } from 'react';
import type { Theme } from '@onekind/prompts';
import type { ExampleName, Frame, Session, Span } from '@/playground/engine';
import * as built from '@/playground/engine.generated.js';

const { ACCENTS, createSession } = built as unknown as typeof import('@/playground/engine');

const THEMES = Object.keys(ACCENTS) as Theme[];

/** Lines to leave room for, where a demo grows as it goes. */
const ROWS: Partial<Record<ExampleName, number>> = { create: 9, wizard: 9, release: 8, scaffold: 8 };

const KEYS: Record<string, string> = {
  ArrowUp: 'up', ArrowDown: 'down', ArrowLeft: 'left', ArrowRight: 'right', Enter: 'return', Escape: 'escape',
  Backspace: 'backspace', Delete: 'delete', Home: 'home', End: 'end', ' ': 'space',
};
const BUTTONS = [['↑', 'up', 'Up'], ['↓', 'down', 'Down'], ['space', 'space', 'Space'], ['←', 'left', 'Back'], ['tab', 'tab', 'Show more'], ['enter', 'return', 'Enter']] as const;

/** Plays until someone takes over. Pauses are in milliseconds. */
const SCRIPT: [number, string][] = [
  [1200, 'down'], [450, 'up'], [500, 'return'], [900, 'down'], [500, 'space'], [500, 'z'], [140, 'o'], [600, 'return'],
  [600, 'down'], [600, 'return'], [900, 'left'], [250, 'left'], [250, 'left'], [600, 'down'], [500, 'return'], [900, 'return'], [6800, 'again'],
];

function styleOf({ color, background, bold }: Span): CSSProperties {
  return { color, background, fontWeight: bold ? 700 : undefined };
}

/** The slot's rounded ends are half blocks, which fonts draw at different heights. Painted, they always meet the word. */
function Piece({ span }: { span: Span }) {
  return span.text.split(/([▐▌])/).filter(Boolean).map((text, i) => (text === '▐' || text === '▌'
    ? <span key={i} style={{ background: `linear-gradient(to ${text === '▐' ? 'left' : 'right'}, ${span.color} 50%, transparent 50%)` }}> </span>
    : <span key={i} style={styleOf(span)}>{text}</span>));
}

/** One of the examples in `playground/engine.ts`. The full one plays by itself and has themes to try. */
export function LiveDemo({ name: example = 'create' }: { name?: ExampleName }) {
  const full = example === 'create';
  const screen = useRef<HTMLDivElement>(null);
  const ruler = useRef<HTMLSpanElement>(null);
  const session = useRef<Session>(null);
  const stopScript = useRef(() => {});
  const [frame, setFrame] = useState<Frame>();
  const [theme, setTheme] = useState<Theme>('sunset');
  const [focused, setFocused] = useState(false);
  /** The most lines so far, so that the page below moves down at most once. */
  const [rows, setRows] = useState(ROWS[example] ?? 5);

  useEffect(() => {
    const box = screen.current!;
    const measure = () => Math.max(30, Math.floor(box.clientWidth / (ruler.current!.getBoundingClientRect().width / 10)));
    const motion = !matchMedia('(prefers-reduced-motion: reduce)').matches;
    const show = (next: Frame) => {
      setFrame(next);
      setRows((most) => Math.max(most, next.lines.length + (next.result ? next.result.split('\n').length + 1 : 0)));
    };
    const live = createSession(show, { example, theme: 'sunset', motion, cols: measure() });
    session.current = live;

    let step = 0;
    let timer: ReturnType<typeof setTimeout> | undefined;
    let taken = !motion || !full;
    const next = () => {
      const [pause, key] = SCRIPT[step % SCRIPT.length]!;
      timer = setTimeout(() => {
        if (key === 'again') live.reset();
        else live.press(key.length === 1 ? { name: 'text', text: key } : { name: key });
        step++;
        next();
      }, pause);
    };
    stopScript.current = () => {
      taken = true;
      clearTimeout(timer);
    };
    const visible = new IntersectionObserver(([entry]) => {
      clearTimeout(timer);
      if (entry!.isIntersecting && !taken) next();
    });
    visible.observe(box);
    const resized = new ResizeObserver(() => live.resize(measure()));
    resized.observe(box);
    void document.fonts.ready.then(() => live.resize(measure()));
    return () => {
      clearTimeout(timer);
      visible.disconnect();
      resized.disconnect();
      live.stop();
    };
  }, [example, full]);

  function onKeyDown(event: KeyboardEvent) {
    if (event.metaKey || event.ctrlKey || event.altKey) return;
    const name = KEYS[event.key];
    if (!name && event.key.length !== 1) return; // tab still leaves the demo
    event.preventDefault();
    stopScript.current();
    session.current?.press(name ? { name } : { name: 'text', text: event.key });
  }

  return (
    <div className="live-demo not-prose my-6 overflow-hidden rounded-xl border border-white/10 bg-gradient-to-b from-white/[0.045] to-white/[0.012] text-left">
      <div className="flex flex-wrap items-center justify-between gap-3 border-b border-white/8 px-[18px] py-[11px] font-mono text-xs tracking-[0.1em] text-ink/60">
        <span className="flex items-center gap-2.5"><span className={`size-[7px] rounded-full ${focused ? 'bg-accent' : 'bg-ink/30'}`} />{frame?.phase === 'done' ? 'ENTER TO START AGAIN' : focused ? 'YOUR TURN · TYPE AWAY' : 'LIVE · CLICK TO TRY IT'}</span>
        {full && <div className="flex items-center" role="group" aria-label="Theme">
          <span className="mr-2 uppercase">{theme}</span>
          {THEMES.map((name) => (
            <button
              key={name} type="button" aria-label={name} title={name} aria-pressed={theme === name}
              onClick={() => { setTheme(name); session.current?.setTheme(name); }}
              className="rounded-full border border-transparent p-1 transition-colors hover:border-white/20 aria-pressed:border-white/45"
            >
              <span className="block h-2.5 w-4 rounded-full" style={{ background: `linear-gradient(to right, ${[ACCENTS[name], ACCENTS[name].at(-1)].flat().join(', ')})` }} />
            </button>
          ))}
        </div>}
      </div>
      <div
        ref={screen} tabIndex={0} role="application" onKeyDown={onKeyDown}
        aria-label="Interactive demo of the prompt. Use the arrow keys, space, enter and typing."
        onFocus={() => { setFocused(true); stopScript.current(); }} onBlur={() => setFocused(false)}
        style={{ minHeight: `${rows * 1.6}em` }}
        className="relative mx-3 my-3 cursor-text overflow-hidden rounded-lg font-mono text-[13px] leading-[1.6] text-ink outline-none focus-visible:ring-1 focus-visible:ring-accent/40 sm:mx-5 sm:my-4 sm:text-[15px]"
      >
        <span ref={ruler} aria-hidden className="invisible absolute">0000000000</span>
        {frame?.lines.map((line, i) => (
          <div key={i} className="h-[1.6em] whitespace-pre">{line.map((span, j) => <Piece key={j} span={span} />)}</div>
        ))}
        {frame?.caret && (
          <span aria-hidden className="absolute w-0.5 bg-white" style={{ left: `${frame.caret.col}ch`, top: `${frame.caret.row * 1.6 + 0.2}em`, height: '1.2em' }} />
        )}
        {frame?.result && <div className="mt-[1.6em] whitespace-pre text-ink/60">{frame.result}</div>}
      </div>
      <div className="hidden flex-wrap gap-2 [@media(hover:none)]:flex border-t border-white/8 px-[18px] py-3">
        {BUTTONS.map(([label, key, name]) => (
          <button
            key={key} type="button" aria-label={name}
            onClick={() => { stopScript.current(); session.current?.press({ name: key }); }}
            className="min-w-9 rounded-md border border-white/14 px-2.5 py-1.5 font-mono text-xs text-ink/70 transition-colors hover:border-white/30 hover:text-ink active:bg-white/8"
          >
            {label}
          </button>
        ))}
      </div>
    </div>
  );
}
