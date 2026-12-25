// Turns state into lines of text. No I/O here, or in anything it imports.
//
// The sentence is the interface: options roll through the active word like a wheel, and while the work
// runs the sentence fills with colour as its own progress bar. Motion only ever changes colour, never
// layout, so nothing jumps and a terminal without colour simply has no motion.
import type { View } from './frame.ts';
import { createLook } from './look.ts';
import { sentenceView } from './phases.ts';
import { rowsView } from './rows.ts';
import type { Scene } from './scene.ts';
import type { State } from './state.ts';
import type { Style } from './style.ts';

export type { View } from './frame.ts';

export function createView(style: Style) {
  const look = createLook(style);
  return (s: State, cols: number, screenRows: number, scene: Scene): View => {
    const frame = { look, s, scene, cols, screenRows };
    return s.flow.list ? rowsView(frame, s.flow.list) : sentenceView(frame);
  };
}
