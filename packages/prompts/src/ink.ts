// The colour of each character of the sentence. Motion only ever changes colour.
import { clamp, mix, type Ink, type Look } from './look.ts';
import type { Scene } from './scene.ts';
import type { Cell } from './sentence.ts';
import type { State } from './state.ts';
import { luminance, type Rgb } from './style.ts';

const DARK: Rgb = [28, 18, 32];
const WHITE: Rgb = [255, 255, 255];

/** A character among its neighbours. */
type Place = { look: Look; s: State; scene: Scene; cell: Cell; total: number; hue: Rgb; along: number };

/** Light passing over a word, left to right. 1 at its brightest. */
const glow = (i: number, head: number, reach: number) => clamp(1 - Math.abs(i - head) / reach);

export function inkFor(look: Look, s: State, scene: Scene, cell: Cell, total: number): Ink {
  const along = scene.tint === undefined ? cell.i / Math.max(56, total) : scene.tint + cell.i / 300;
  const place: Place = { look, s, scene, cell, total, along, hue: look.hueAt(along) };
  if (scene.task && (scene.task.bar || s.phase === 'failed')) return plainInk(place);
  if (s.phase === 'running' && scene.hasWork) return workingInk(place);
  if (s.phase === 'done' || s.phase === 'running') return doneInk(place);
  return askingInk(place);
}

const plainInk = ({ cell, hue }: Place): Ink => (cell.role === 'word' ? { fg: hue, bold: true } : {});

/** The sentence is the progress bar. */
function workingInk(place: Place): Ink {
  const { look, scene, cell, total, hue } = place;
  const { motion } = look.style;
  const { progress } = scene;
  const idle = look.grey(105);
  const bold = cell.role === 'word';
  if (progress === undefined) {
    if (!motion) return plainInk(place);
    // Progress unknown: a band of colour keeps passing over the sentence.
    const head = (((scene.now - scene.started) / 1600) % 1) * (total + 30) - 15;
    return { fg: mix(idle, hue, glow(cell.i, head, 14) * 1.4), bold };
  }
  const head = progress * (total + 6) - 3;
  const isAhead = cell.i > head;
  const base = isAhead ? idle : hue;
  return { fg: motion ? mix(base, look.shine, glow(cell.i, head, isAhead ? 4 : 6)) : base, bold };
}

function doneInk({ look, scene, cell, total, hue }: Place): Ink {
  const head = ((scene.now - scene.ended) / 300) * (total + 16) - 8;
  const light = look.style.motion && !scene.final ? glow(cell.i, head, 8) : 0;
  const fg = mix(hue, look.shine, light);
  if (cell.role === 'word') return { fg, bold: true };
  return light > 0 ? { fg } : {};
}

function askingInk(place: Place): Ink {
  const { look, scene, cell, hue } = place;
  const { grey, surface, style } = look;
  switch (cell.role) {
    case 'text': {
      const age = ageOf(place);
      return age >= 1 ? {} : { fg: grey(age > 0.4 ? 150 : 85) };
    }
    case 'word': {
      const isPassing = style.motion && cell.word === scene.lockedWord;
      const head = ((scene.now - scene.locked) / 320) * 24 - 4;
      return { fg: mix(hue, look.shine, isPassing ? glow(cell.i - cell.first, head, 5) : 0), bold: true };
    }
    case 'later':
      return { fg: grey(110), dim: true };
    case 'blank':
      return { fg: grey(175), bg: surface, dim: true };
    case 'blankEdge':
      return { fg: surface, bold: style.depth === 1 };
    default:
      return pillInk(place);
  }
}

/** The filled slot. Its colour deepens when the option in it changes. */
function pillInk(place: Place): Ink {
  const { look, scene, cell, along } = place;
  const roll = look.style.motion ? Math.min(ageOf(place), (scene.now - scene.rolled) / 130) : 1;
  const pill = mix(look.grey(70), look.accent(along), 0.35 + 0.65 * clamp(roll));
  const letters = luminance(pill) > 0.2 ? DARK : WHITE;
  if (cell.role === 'edge') return { fg: pill, bold: look.style.depth === 1 };
  if (cell.role === 'ghost') return { fg: mix(letters, pill, 0.28), bg: pill, dim: true };
  return { fg: letters, bg: pill, bold: true };
}

/** Newly revealed words fade in from left to right: 1 once a character has fully arrived. */
function ageOf({ look, s, scene, cell }: Place): number {
  const isArriving = look.style.motion && s.phase === 'ask' && cell.field === s.active && s.answers[s.active] === undefined;
  return isArriving ? (scene.now - scene.opened - (cell.i - cell.first) * 9) / 110 : 1;
}
