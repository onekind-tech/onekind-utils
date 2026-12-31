'use client';

import { forwardRef, useEffect, useImperativeHandle, useRef, useState, type CSSProperties, type ReactNode } from 'react';
import type { CharacterType } from './bodies.ts';
import type { Expression, Eyes } from './face.ts';
import type { Motion } from './motion.ts';
import type { SkinName } from './skin.ts';
import { DEFAULTS, mount, type View } from './stage.ts';

export type CharacterProps = {
  type: CharacterType;
  /**
   * Any CSS hex, rgb, hsl or named colour.
   * @default '#438bff'
   */
  color?: string | undefined;
  /**
   * Second colour: lights, pupils, veins and chips.
   * @default '#ffe3a3'
   */
  accent?: string | undefined;
  /**
   * `clay` is built in. The others come from `@onekind/bloop/skins`.
   * @default 'clay'
   */
  skin?: SkinName | undefined;
  /** @default 'pip' */
  eyes?: Eyes | undefined;
  /** @default 'neutral' */
  expression?: Expression | undefined;
  /**
   * `celebrate` and `shake` play once.
   * @default 'idle'
   */
  motion?: Motion | undefined;
  /** Change it to play the motion again from its start. */
  replay?: string | number | undefined;
  /** Shown in place of the face. A printer prints it instead. */
  text?: string | undefined;
  /** Any CSS colour. Light on a screen and dark elsewhere, unless set. */
  textColor?: string | undefined;
  /** A CSS font family, such as `Inter, sans-serif`. */
  font?: string | undefined;
  /**
   * Look toward the pointer.
   * @default false
   */
  follow?: boolean | undefined;
  /**
   * Width and height in pixels.
   * @default 96
   */
  size?: number | undefined;
  /** Describes the character to screen readers. Without it, it is decorative. */
  label?: string | undefined;
  /** Shown where WebGL is not available. */
  fallback?: ReactNode;
  /** Goes to the canvas, like `style`. Its background is transparent. */
  className?: string | undefined;
  style?: CSSProperties | undefined;
};

/** What a character is, apart from where it is shown and what it is doing: plain values, to save and draw again. */
export type CharacterConfig = Pick<CharacterProps, 'type' | 'color' | 'accent' | 'skin' | 'eyes' | 'expression' | 'text' | 'textColor' | 'font'>;

/** Its `ref` is the canvas, such as for `toBlob()`. */
export const Character = forwardRef<HTMLCanvasElement, CharacterProps>(function Character(
  {
    type,
    color = DEFAULTS.color,
    accent = DEFAULTS.accent,
    skin = DEFAULTS.skin,
    eyes,
    expression = DEFAULTS.expression,
    motion = DEFAULTS.motion,
    replay,
    text = DEFAULTS.text,
    textColor,
    font,
    follow = DEFAULTS.follow,
    size = DEFAULTS.size,
    label,
    fallback = null,
    className,
    style,
  },
  ref,
) {
  const canvas = useRef<HTMLCanvasElement>(null);
  const view = useRef<View | null>(null);
  const [failed, setFailed] = useState(false);
  // Null again once the fallback has taken the place of the canvas.
  useImperativeHandle(ref, () => canvas.current!, [failed]);

  useEffect(() => {
    view.current = mount(canvas.current!);
    if (!view.current) setFailed(true);
    return () => {
      view.current?.remove();
      view.current = null;
    };
  }, []);
  useEffect(() => {
    view.current?.set({ type, color, accent, skin, eyes, expression, motion, replay, text, textColor, font, follow, size });
  }, [type, color, accent, skin, eyes, expression, motion, replay, text, textColor, font, follow, size]);

  if (failed) return fallback;
  return (
    <canvas
      ref={canvas}
      className={className}
      style={{ width: size, height: size, ...style }}
      {...(label ? { role: 'img', 'aria-label': label } : { 'aria-hidden': true })}
    />
  );
});
