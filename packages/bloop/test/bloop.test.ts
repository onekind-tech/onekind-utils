import assert from 'node:assert/strict';
import { test } from 'node:test';
import { createElement, createRef } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { BODIES, CHARACTER_TYPES } from '../src/bodies.ts';
import { EXPRESSIONS, EYES, faceOf } from '../src/face.ts';
import { Character, skinNames, type CharacterConfig } from '../src/index.ts';
import { meshOf } from '../src/mesher.ts';
import { atRest, between, LASTS, MOTIONS, poseAt, REST, settled } from '../src/motion.ts';
import { ANCHORS } from '../src/skin.ts';
import { Mesh, MeshBasicMaterial, ShaderChunk, ShaderLib } from 'three';

for (const type of CHARACTER_TYPES)
  test(`${type} is a closed surface that faces outward`, () => {
    const { sdf, reach } = BODIES[type];
    const geometry = meshOf(sdf, reach);
    const index = geometry.index!.array;
    const at = geometry.getAttribute('position');
    assert.ok([...at.array, ...geometry.getAttribute('normal').array].every(Number.isFinite));

    // Every edge is walked once in each direction, so there are no holes.
    const edges = new Map<string, number>();
    let volume = 0;
    for (let i = 0; i < index.length; i += 3) {
      const [a, b, c] = [index[i]!, index[i + 1]!, index[i + 2]!];
      for (const [from, to] of [[a, b], [b, c], [c, a]] as const) {
        const key = from < to ? `${from}-${to}` : `${to}-${from}`;
        edges.set(key, (edges.get(key) ?? 0) + (from < to ? 1 : -1));
      }
      const cross = (p: number, q: number) => at.getY(p) * at.getZ(q) - at.getZ(p) * at.getY(q);
      volume += (at.getX(a) * cross(b, c) + at.getX(b) * cross(c, a) + at.getX(c) * cross(a, b)) / 6;
    }
    assert.ok([...edges.values()].every((walks) => walks === 0));
    assert.ok(volume > 0.5);
  });

test('every pair of eyes can make every expression', () => {
  const ink = new MeshBasicMaterial();
  for (const eyes of EYES)
    for (const expression of EXPRESSIONS)
      faceOf(eyes, expression, { ink, pupil: ink, mouth: true }).group.traverse((object) => {
        if (!(object instanceof Mesh)) return;
        const points = object.geometry.getAttribute('position');
        assert.ok(points.count > 0 && points.array.every(Number.isFinite), `${eyes} ${expression}`);
      });
});

test('small pictures get a coarser body, which is still closed', () => {
  const { sdf, reach, inward } = BODIES.computer;
  const fine = meshOf(sdf, reach, 0.045, inward);
  const coarse = meshOf(sdf, reach, 0.085, inward);
  assert.ok(coarse.index!.count < fine.index!.count / 2.5);
  // The front of the body is inside its outline, and its feet are outside it.
  const depth = coarse.getAttribute('inward');
  const at = coarse.getAttribute('position');
  let inside = 0;
  let outside = 0;
  for (let i = 0; i < at.count; i++) (depth.getX(i) > 0.1 ? inside++ : depth.getX(i) < -0.05 && at.getY(i) < -1 ? outside++ : 0);
  assert.ok(inside > 100 && outside > 20);
});

test('motions that play once come back to rest', () => {
  for (const motion of MOTIONS.filter((name) => name !== 'working')) assert.deepEqual(poseAt(motion, 'step', 5, 5), REST);
});

test('a jump is as high as there is room for', () => {
  const peak = (hop?: number) => poseAt('celebrate', 'step', 0, 0.16 + 0.25, hop).y;
  assert.ok(Math.abs(peak() - 0.3) < 1e-9);
  assert.ok(Math.abs(peak(0.1) - 0.1) < 1e-9);
});

test('leaving a motion eases out of it, without turning back', () => {
  // Three and a half quarter turns into its work, a clover is asked to stop.
  const spinning = poseAt('working', 'turn', 0, 1.5 * 3.4);
  assert.ok(spinning.spin < -4);
  const from = settled(spinning);
  assert.ok(Math.abs(from.spin) <= Math.PI);
  assert.deepEqual(between(from, REST, 0), from);
  const half = between(from, REST, 0.5);
  assert.ok(Math.abs(half.spin) < Math.abs(from.spin) && Math.abs(half.spin) > 0);
  assert.ok(atRest(between(from, REST, 1)));
  // The end of a jump is a whole turn, which is the same as none.
  assert.ok(atRest(poseAt('celebrate', 'step', 0, LASTS.celebrate! - 1e-6)));
});

test("the skins hook into this version of three's shader", () => {
  const { vertexShader, fragmentShader } = ShaderLib.physical;
  for (const anchor of ANCHORS.vertex) assert.ok(vertexShader.includes(anchor), anchor);
  for (const anchor of ANCHORS.fragment) assert.ok(fragmentShader.includes(anchor), anchor);
  const all = fragmentShader + Object.values(ShaderChunk).join('\n');
  for (const name of ANCHORS.names) assert.ok(all.includes(name), name);
});

test('skins are added by their own import', async () => {
  assert.deepEqual(skinNames(), ['clay']);
  await import('../src/skins.ts');
  assert.ok(skinNames().includes('fuzzy'));
});

test('renders on a server, named only when it has a label', () => {
  const plain = renderToStaticMarkup(createElement(Character, { type: 'computer', size: 40 }));
  assert.match(plain, /^<canvas style="width:40px;height:40px" aria-hidden="true">/);
  assert.match(renderToStaticMarkup(createElement(Character, { type: 'camera', label: 'Ada' })), /role="img" aria-label="Ada"/);
});

test('a character that was saved draws again, and hands out its canvas', () => {
  const saved: CharacterConfig = JSON.parse(JSON.stringify({ type: 'camera', color: '#f0574c', eyes: 'owl' } satisfies CharacterConfig));
  const canvas = createRef<HTMLCanvasElement>();
  assert.match(renderToStaticMarkup(createElement(Character, { ...saved, ref: canvas, size: 40 })), /^<canvas style="width:40px;height:40px"/);
});

test('the element can be imported where there is no page', async () => {
  const { BloopCharacter } = await import('../src/element.ts');
  assert.ok(BloopCharacter.observedAttributes.includes('text-color'));
});
