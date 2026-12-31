// How a character moves, as a pure function of time.
import type { Body } from './bodies.ts';

export const MOTIONS = ['idle', 'working', 'celebrate', 'shake', 'still'] as const;
export type Motion = (typeof MOTIONS)[number];

export type Pose = {
  y: number;
  tilt: number;
  turn: number;
  stretch: number;
  /** Turns the body behind the face. */
  spin: number;
};
export const REST: Pose = { y: 0, tilt: 0, turn: 0, stretch: 1, spin: 0 };

/** How long the motions that play once last, in seconds. */
export const LASTS: Partial<Record<Motion, number>> = { celebrate: 1, shake: 0.7 };

const ease = (t: number) => t * t * (3 - 2 * t);
export const clamp = (t: number) => Math.max(0, Math.min(1, t));

/**
 * `time` is the character's own clock and `since` the seconds since the motion was set. `hop` is how high it may jump.
 */
export function poseAt(motion: Motion, gait: Body['gait'], time: number, since: number, hop = 0.3): Pose {
  const pose = { ...REST };
  if (motion === 'working') {
    const on = ease(clamp(since / 0.3));
    if (gait === 'squash') pose.stretch = 1 + on * 0.07 * Math.sin(time * 11);
    if (gait === 'wobble') pose.tilt = on * 0.1 * Math.sin(time * 7.8);
    if (gait === 'step') {
      pose.tilt = on * 0.07 * Math.sin(time * 7);
      pose.y = on * 0.06 * Math.abs(Math.cos(time * 7));
    }
    if (gait === 'turn') {
      const turns = since / 1.5;
      pose.spin = -(Math.floor(turns) + ease(clamp((turns % 1) * 1.25))) * (Math.PI / 2);
      pose.y = on * 0.04 * Math.sin(time * 8);
    }
  }
  if (motion === 'celebrate' && since < LASTS.celebrate!) {
    const air = clamp((since - 0.16) / 0.5);
    pose.y = hop * 4 * air * (1 - air);
    pose.turn = ease(air) * Math.PI * 2;
    if (since < 0.16) pose.stretch = 1 - 0.14 * Math.sin((since / 0.16) * (Math.PI / 2));
    else if (air < 1) pose.stretch = 1 + 0.06 * Math.sin(air * Math.PI) - 0.14 * (1 - clamp(air * 6));
    else pose.stretch = 1 - 0.12 * Math.sin(((since - 0.66) / 0.34) * Math.PI);
  }
  if (motion === 'shake' && since < LASTS.shake!) pose.turn = 0.4 * Math.sin(since * 27) * (1 - since / LASTS.shake!);
  return pose;
}

const TURN = Math.PI * 2;
const unwound = (angle: number) => angle - TURN * Math.round(angle / TURN);
/** The same pose without its whole turns, so that leaving it never spins the character back. */
export const settled = (pose: Pose): Pose => ({ ...pose, turn: unwound(pose.turn), spin: unwound(pose.spin) });
export const atRest = (pose: Pose) =>
  (Object.keys(REST) as (keyof Pose)[]).every((part) => Math.abs(settled(pose)[part] - REST[part]) < 1e-3);
/** The pose `t` of the way from one to another, from 0 to 1. */
export function between(from: Pose, to: Pose, t: number): Pose {
  const k = ease(clamp(t));
  const pose = { ...to };
  for (const part of Object.keys(REST) as (keyof Pose)[]) pose[part] = from[part] + (to[part] - from[part]) * k;
  return pose;
}

export const BLINK = 0.2;
/** How open the eyes are, from 0 to 1, `since` seconds into a blink. */
export const openness = (since: number) =>
  since < 0 || since > BLINK ? 1 : Math.max(0.06, Math.abs(1 - (2 * since) / BLINK));
