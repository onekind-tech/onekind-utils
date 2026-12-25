import assert from 'node:assert/strict';
import { test } from 'node:test';
import { fileURLToPath } from 'node:url';
import { gzipSync } from 'node:zlib';
import { readFileSync } from 'node:fs';
import { build } from 'esbuild';

const path = (file: string) => fileURLToPath(new URL(file, import.meta.url));

test('stays light: no runtime dependencies and at most 24 KB gzipped', async (t) => {
  const { outputFiles } = await build({
    entryPoints: [path('../src/index.ts')], bundle: true, minify: true, platform: 'node', format: 'esm', write: false,
  });
  const size = gzipSync(outputFiles[0]!.contents).length;
  t.diagnostic(`${outputFiles[0]!.contents.length} bytes minified, ${size} gzipped`);
  assert.ok(size <= 24 * 1024, `${size} bytes`);
  assert.equal(JSON.parse(readFileSync(path('../package.json'), 'utf8')).dependencies, undefined);
});
