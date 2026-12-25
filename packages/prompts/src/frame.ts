// What every view is made from: the state, a look, and the room there is.
import { blank, INDENT, PAD, type Look } from './look.ts';
import { duration, type Scene } from './scene.ts';
import { drawSentence, type Spot } from './sentence.ts';
import type { State } from './state.ts';

export type View = { lines: string[]; caret?: Spot | undefined };
export type Frame = { look: Look; s: State; scene: Scene; cols: number; screenRows: number };
export type Drawn = ReturnType<typeof drawFrame>;

/** The sentence, and the room around it. */
export function drawFrame({ look, s, scene, cols, screenRows }: Frame) {
  const sentence = drawSentence(look, s, scene, cols);
  const spare = screenRows - sentence.lines.length - 3;
  return {
    ...sentence, spare,
    // One row, for the previous option or as a margin, so that the sentence keeps its row throughout.
    above: blank(spare > 1 ? 1 : 0),
    elapsed: duration((s.phase === 'done' ? scene.ended : scene.now) - scene.started),
  };
}

/** A grey line of its own, cut to fit. */
export const note = ({ look, cols }: Frame, text: string, level: number) => PAD + look.faint(look.cut(text, cols - INDENT - 1), level);

/** Only a check slow enough to notice is worth mentioning. */
export const checkingNote = ({ look, s, scene }: Frame) =>
  (s.checking && scene.now - scene.checking > 150 ? `${look.spinner(scene.now)} ${look.faint('checking')}` : '');
