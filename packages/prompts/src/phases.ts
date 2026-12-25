// The frame around the sentence, for each phase it goes through.
import { widthOf } from './chars.ts';
import { checkingNote, drawFrame, note, type Drawn, type Frame, type View } from './frame.ts';
import { bar, blank, footer, INDENT, PAD } from './look.ts';
import { questionView } from './question.ts';
import type { Scene } from './scene.ts';
import { wordFor } from './state.ts';

export function sentenceView(frame: Frame): View {
  const { s, scene } = frame;
  const drawn = drawFrame(frame);
  if (scene.task && s.phase !== 'done') return taskView(frame, drawn, scene.task);
  switch (s.phase) {
    case 'ask':
      return questionView(frame, drawn);
    case 'review':
      return reviewView(frame, drawn);
    case 'running':
      return scene.hasWork ? workingView(frame, drawn) : doneView(frame, drawn);
    case 'failed':
      return failedView(frame, drawn);
    case 'done':
      return doneView(frame, drawn);
  }
}

/** Put a sign in the indent of the first line. */
const signed = (sign: string, [first, ...rest]: string[]) => [sign + first!.slice(INDENT), ...rest];
const percent = ({ progress }: Scene) => (progress === undefined ? '' : `${Math.round(progress * 100)}%  `);
const why = ({ look, scene, cols }: Frame) => PAD + look.paint(look.cut(scene.failure, cols - INDENT - 1), { fg: look.danger });

function reviewView(frame: Frame, { lines, above, spare }: Drawn): View {
  const { look, s, scene, cols } = frame;
  const sources = s.sources.flatMap((source, i) => (source ? [note(frame, `${wordFor(s, i)}: ${source}`, 120)] : []));
  const shown = sources.slice(0, Math.max(0, spare - 1));
  const checking = checkingNote(frame);
  const isShortened = s.answers.some((a) => Array.isArray(a) && a.length > 3);
  const hints = [scene.hasWork ? 'enter run' : 'enter confirm', `${look.symbols.left} edit`, isShortened && (s.expanded ? 'tab less' : 'tab show all')];
  return { lines: [...above, ...lines, ...(shown.length ? ['', ...shown] : []), '', checking ? PAD + checking : footer(look, hints, cols)] };
}

function workingView(frame: Frame, { lines, above, spare, elapsed }: Drawn): View {
  const { look, s, scene, cols } = frame;
  const facts = percent(scene) + elapsed;
  const status = look.cut(scene.status, cols - facts.length - 7);
  const room = cols - widthOf(status) - facts.length - 6;
  const hints = ['ctrl+c stop', scene.log.length > 1 && (s.expanded ? 'tab less' : 'tab log')];
  const now = PAD + (status ? `${look.faint(status, 150)}   ` : '') + look.faint(facts, 105) + (room > 16 ? ` ${footer(look, hints, room)}` : '');
  const log = s.expanded ? scene.log.slice(0, -1).slice(-Math.max(0, Math.min(8, spare - 2))) : [];
  return { lines: [...above, ...lines, '', ...log.map((line) => note(frame, line, 105)), now] };
}

function failedView(frame: Frame, { lines, above, spare }: Drawn): View {
  const { look, scene, cols } = frame;
  const { symbols, danger } = look;
  const room = Math.max(0, Math.min(8, spare - 4));
  const log = room ? scene.log.slice(-room).map((line) => note(frame, line, 120)) : [];
  const hints = ['enter retry', 'ctrl+c quit', `${symbols.left} edit`];
  return { lines: [...above, ...signed(look.mark(symbols.fail, danger), lines), '', why(frame), ...log, '', footer(look, hints, cols)] };
}

function doneView({ look, scene, cols }: Frame, { lines, above, end, elapsed }: Drawn): View {
  const out = signed(look.mark(look.symbols.done, look.success), lines);
  if (scene.hasWork) attach(out, look.faint(elapsed), end.col + 3 + elapsed.length < cols, '   ');
  return { lines: [...(scene.fold ? above : []), ...out, ...blank(scene.fold - 1)] };
}

/** Add to the last line if it fits there, or else on a line of its own. */
function attach(lines: string[], text: string, fits: boolean, gap: string) {
  if (fits) lines[lines.length - 1] += gap + text;
  else lines.push(PAD + text);
}

/** A spinner or progress bar: a label with work and no questions. */
function taskView(frame: Frame, { lines, end, elapsed }: Drawn, { total, bar: hasBar }: NonNullable<Scene['task']>): View {
  const { look, s, scene, cols } = frame;
  const isFailed = s.phase === 'failed';
  const sign = isFailed ? look.mark(look.symbols.fail, look.danger) : `${look.spinner(scene.now)} `;
  const out = signed(sign, lines);

  const facts = percent(scene) + (total === undefined ? '' : `${scene.count}/${total}  `) + elapsed;
  const beside = cols - end.col - facts.length - 6;
  const isCramped = hasBar && beside < 8;
  const width = Math.min(28, isCramped ? cols - facts.length - INDENT - 4 : beside);
  const drawnBar = hasBar && width > 0 ? `${bar(look, width, scene.progress ?? 0)}  ` : '';
  attach(out, drawnBar + look.faint(facts), !isCramped && end.col + facts.length + 4 <= cols, '  ');

  if (isFailed) out.push(why(frame), ...scene.log.slice(-8).map((line) => note(frame, line, 120)));
  else if (scene.status) out.push(note(frame, scene.status, 120));
  return { lines: out };
}
