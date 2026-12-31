// Draws the characters in a real browser. A material is shader code in a string, so a mistake in one shows nowhere
// else. Needs Chrome, and the package built.
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { createServer } from 'node:http';
import type { AddressInfo } from 'node:net';
import { after, before, test } from 'node:test';
import { chromium, type Browser, type Page } from 'playwright-core';

const PAGE = `<!doctype html>
<meta charset="utf-8">
<link rel="icon" href="data:,">
<script type="importmap">
  { "imports": { "three": "/node_modules/three/build/three.module.js", "three/addons/": "/node_modules/three/examples/jsm/" } }
</script>
<body style="margin: 0; background: #0b0b0f">
<script type="module">
  import { skinNames, CHARACTER_TYPES } from '/dist/element.js';
  import '/dist/skins.js';

  const canvasOf = (element) => element.shadowRoot?.querySelector('canvas');
  // Pictures are read from a copy, so that reading them changes nothing about the canvas of a character.
  const copy = document.createElement('canvas').getContext('2d', { willReadFrequently: true });
  const paintedShare = (element) => {
    const canvas = canvasOf(element);
    if (!canvas?.width) return 0;
    copy.canvas.width = canvas.width;
    copy.canvas.height = canvas.height;
    copy.drawImage(canvas, 0, 0);
    const { data } = copy.getImageData(0, 0, canvas.width, canvas.height);
    let painted = 0;
    for (let i = 3; i < data.length; i += 4) if (data[i] > 8) painted++;
    return painted / (data.length / 4);
  };
  // What the tests ask of the page. It is written here, since the test runner renames what it sends over.
  window.lists = () => ({ skins: skinNames(), types: [...CHARACTER_TYPES] });
  /** Adds one character for each look, waits for them to appear, and tells how much of each picture is painted. */
  window.draw = async (looks) => {
    const elements = looks.map((look) => {
      const element = document.createElement('bloop-character');
      for (const [name, value] of Object.entries(look)) element.setAttribute(name, value);
      return document.body.appendChild(element);
    });
    const began = performance.now();
    let shares = elements.map(paintedShare);
    while (shares.some((share) => share < 0.15) && performance.now() - began < 90000) {
      await new Promise((done) => setTimeout(done, 200));
      shares = elements.map(paintedShare);
    }
    return shares;
  };
  /** The first character as a PNG file. */
  window.png = async () => {
    const blob = await new Promise((done) => canvasOf(document.querySelector('bloop-character')).toBlob(done));
    return { type: blob.type, bytes: blob.size };
  };
  window.facts = () =>
    [...document.querySelectorAll('bloop-character')].map((element) => {
      const canvas = canvasOf(element);
      return {
        role: canvas.getAttribute('role'),
        label: canvas.getAttribute('aria-label'),
        hidden: canvas.getAttribute('aria-hidden'),
        width: canvas.getBoundingClientRect().width,
      };
    });
</script>`;

type Look = Record<string, string>;
type Facts = { role: string | null; label: string | null; hidden: string | null; width: number };
declare global {
  interface Window {
    lists: () => { skins: string[]; types: string[] };
    draw: (looks: Look[]) => Promise<number[]>;
    facts: () => Facts[];
    png: () => Promise<{ type: string; bytes: number }>;
  }
}

// The package as a website: its own build, and three.js from where it is installed.
const server = createServer(async (request, response) => {
  const { pathname } = new URL(request.url!, 'http://localhost');
  try {
    const body = pathname === '/' ? PAGE : await readFile(new URL(`../..${pathname}`, import.meta.url));
    response.writeHead(200, { 'content-type': pathname.endsWith('.js') ? 'text/javascript' : 'text/html' }).end(body);
  } catch {
    response.writeHead(404).end();
  }
});
let browser: Browser;
let address: string;

before(async () => {
  await new Promise<void>((done) => server.listen(0, '127.0.0.1', done));
  address = `http://127.0.0.1:${(server.address() as AddressInfo).port}/`;
  // Where there is no graphics card, such as on a build machine, Chrome draws with the processor.
  browser = await chromium.launch({ channel: 'chrome', args: ['--enable-unsafe-swiftshader', '--ignore-gpu-blocklist'] });
});
after(async () => {
  await browser?.close();
  server.close();
});

/** A page with the element on it, and everything it complains about. */
async function open() {
  const page = await browser.newPage({ viewport: { width: 1280, height: 720 } });
  const complaints: string[] = [];
  page.on('console', (message) => {
    // Without a graphics card, Chrome remarks on how slow reading a picture back is. That is no fault of a shader.
    const remark = message.text().includes('GL Driver Message (OpenGL, Performance');
    if ((message.type() === 'error' || message.type() === 'warning') && !remark) complaints.push(message.text().slice(0, 400));
  });
  page.on('pageerror', (error) => complaints.push(String(error)));
  return { page, complaints };
}

const draw = (page: Page, looks: Look[]) => page.evaluate((looks) => window.draw(looks), looks);

test('every material draws on every body, and no shader fails', { timeout: 120_000 }, async () => {
  const { page, complaints } = await open();
  await page.goto(address);
  await page.waitForFunction(() => 'draw' in window);
  const { skins, types } = await page.evaluate(() => window.lists());
  assert.equal(skins.length, 16);
  const looks = skins.map((skin, i) => ({ type: types[i % types.length]!, skin, color: '#e85bb5' }));
  // More skins than bodies, so each body is there too.
  assert.deepEqual([...new Set(looks.map((look) => look.type))].sort(), [...types].sort());
  const shares = await draw(page, looks);
  shares.forEach((share, i) => assert.ok(share > 0.15, `${looks[i]!.skin} on a ${looks[i]!.type} painted ${Math.round(share * 100)}% of its picture`));
  assert.deepEqual(complaints, []);
  await page.close();
});

test('text is drawn, and an attribute that is not a choice gives way to the default', { timeout: 120_000 }, async () => {
  const { page, complaints } = await open();
  await page.goto(address);
  await page.waitForFunction(() => 'draw' in window);
  const looks: Look[] = [
    { type: 'computer', text: 'Hi', 'text-color': '#ff5d5d' },
    { type: 'printer', text: 'Done', motion: 'working' },
    { type: 'nonsense', eyes: 'nonsense', expression: 'nonsense', motion: 'nonsense', size: 'nonsense', label: 'A character' },
  ];
  const shares = await draw(page, looks);
  shares.forEach((share, i) => assert.ok(share > 0.15, `look ${i} painted ${Math.round(share * 100)}% of its picture`));
  const [plain, , named] = await page.evaluate(() => window.facts());
  assert.deepEqual(named, { role: 'img', label: 'A character', hidden: null, width: 96 });
  assert.deepEqual(plain, { role: null, label: null, hidden: 'true', width: 96 });
  assert.deepEqual(complaints, []);
  await page.close();
});

test('the canvas of a character gives a picture to save', { timeout: 120_000 }, async () => {
  const { page, complaints } = await open();
  await page.goto(address);
  await page.waitForFunction(() => 'draw' in window);
  await draw(page, [{ type: 'computer', skin: 'fuzzy', motion: 'still', size: '128' }]);
  const png = await page.evaluate(() => window.png());
  assert.equal(png.type, 'image/png');
  // An empty picture of this size is a few hundred bytes.
  assert.ok(png.bytes > 3000, `${png.bytes} bytes`);
  assert.deepEqual(complaints, []);
  await page.close();
});

test('without WebGL, what is inside the element is shown', async () => {
  const { page } = await open();
  await page.addInitScript(() => {
    const getContext = HTMLCanvasElement.prototype.getContext;
    HTMLCanvasElement.prototype.getContext = function (this: HTMLCanvasElement, kind: string, ...rest: unknown[]) {
      return kind.startsWith('webgl') ? null : (getContext as (...args: unknown[]) => unknown).call(this, kind, ...rest);
    } as typeof getContext;
  });
  await page.goto(address);
  const shown = await page.evaluate(async () => {
    await customElements.whenDefined('bloop-character');
    document.body.insertAdjacentHTML('beforeend', '<bloop-character type="computer"><span id="instead">No WebGL</span></bloop-character>');
    const element = document.querySelector('bloop-character')!;
    return { canvas: Boolean(element.shadowRoot!.querySelector('canvas')), instead: document.getElementById('instead')!.getBoundingClientRect().width > 0 };
  });
  assert.deepEqual(shown, { canvas: false, instead: true });
  await page.close();
});
