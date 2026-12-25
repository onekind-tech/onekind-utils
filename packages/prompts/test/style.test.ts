import assert from 'node:assert/strict';
import { test } from 'node:test';
import { luminance, readable, styleFor, Theme, type Rgb } from '../src/style.ts';

const contrast = (a: number, b: number) => (Math.max(a, b) + 0.05) / (Math.min(a, b) + 0.05);

test('any accent stays readable on black and on white', () => {
  for (const rgb of [[0, 0, 0], [255, 255, 255], [0, 0, 128], [255, 255, 0], [255, 97, 136], [128, 128, 128]] as Rgb[]) {
    assert.ok(contrast(luminance(readable(rgb, false)), 0) >= 4.5, `${rgb} on black`);
    assert.ok(contrast(luminance(readable(rgb, true)), 1) >= 4.5, `${rgb} on white`);
  }
});

test('themes', () => {
  for (const accent of Object.values(Theme)) assert.ok(styleFor({ accent }, 24, {}).accent.length, accent);
  assert.deepEqual(styleFor({ accent: '#010203' }, 24, {}).accent, [[1, 2, 3]]);
  assert.equal(styleFor({}, 24, { NO_COLOR: '1' }).depth, 1);
  assert.throws(() => styleFor({ accent: 'oceon' as 'ocean' }, 24, {}), /one of sunset, ocean/);
});
