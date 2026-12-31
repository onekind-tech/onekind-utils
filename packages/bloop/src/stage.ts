// One WebGL renderer draws every character on the page. Each frame it draws those that changed side by side on its own
// canvas, then copies each to the character's canvas. Browsers allow only a few WebGL contexts, and copying after each
// drawing costs far more than copying them all at once.
import {
  BackSide,
  Color,
  DirectionalLight,
  DoubleSide,
  Float32BufferAttribute,
  Mesh,
  MeshBasicMaterial,
  NeutralToneMapping,
  PCFShadowMap,
  PerspectiveCamera,
  PlaneGeometry,
  PMREMGenerator,
  Scene,
  SphereGeometry,
  WebGLRenderer,
} from 'three';
import { BODIES, type CharacterType } from './bodies.ts';
import type { Expression, Eyes, Face } from './face.ts';
import { FRAME, MIDDLE, modelOf, releaseShapes, tierOf, type Model } from './model.ts';
import { atRest, between, BLINK, clamp, LASTS, openness, poseAt, REST, settled, type Motion, type Pose } from './motion.ts';
import { usable, watchSkins, type SkinName } from './skin.ts';

export type Settings = {
  type: CharacterType;
  color: string;
  accent: string;
  skin: SkinName;
  eyes: Eyes | undefined;
  expression: Expression;
  motion: Motion;
  replay: string | number | undefined;
  text: string;
  textColor: string | undefined;
  font: string | undefined;
  follow: boolean;
  size: number;
};
/** What a character has when nothing else is asked for, in React and as an element alike. */
export const DEFAULTS = {
  color: '#438bff',
  accent: '#ffe3a3',
  skin: 'clay',
  expression: 'neutral',
  motion: 'idle',
  text: '',
  follow: false,
  size: 96,
} as const satisfies Partial<Settings>;
export type View = { set: (settings: Settings) => void; remove: () => void };

const pixelsOf = (size: number) => Math.max(0, Math.round(size * Math.min(2, devicePixelRatio || 1)));

type Actor = {
  canvas: HTMLCanvasElement;
  visible: boolean;
  follows: boolean;
  lettered: boolean;
  pixels: number;
  color: string;
  /** What to draw, when the last step changed how the character looks. */
  ready: Model | null;
  /**
   * Moves the character to where it is at `now`. Returns when it next has something to do: 0 for the next frame, a
   * later time in seconds, or Infinity when only a change from outside can move it.
   */
  step: (now: number, mayBuild: boolean, mayDraw: boolean) => number;
  shown: () => void;
  rebuild: () => void;
};

type Stage = {
  add: (actor: Actor) => () => void;
  wake: () => void;
  skin: (name: SkinName) => string;
  prepare: (model: Model) => Promise<unknown>;
  pointer: { x: number; y: number; seen: boolean };
  still: () => boolean;
  close: () => void;
  empty: () => boolean;
};

let stage: Stage | null | undefined;
let closing: ReturnType<typeof setTimeout> | undefined;

const smooth = (t: number) => t * t * (3 - 2 * t);

/** A room that is dark below and bright above, with a few soft lamps for the highlights. */
function studio() {
  const room = new Scene();
  const walls = new SphereGeometry(20, 48, 32);
  const spots = walls.getAttribute('position');
  const tones = new Float32BufferAttribute(spots.count * 3, 3);
  for (let i = 0; i < spots.count; i++) {
    const up = clamp(0.5 + spots.getY(i) / 40 + spots.getZ(i) / 90);
    const tone = 0.09 + 1.2 * smooth(clamp((up - 0.36) / 0.34));
    tones.setXYZ(i, tone, tone, tone * 1.05);
  }
  walls.setAttribute('color', tones);
  room.add(new Mesh(walls, new MeshBasicMaterial({ vertexColors: true, side: BackSide })));
  const lamp = (w: number, h: number, x: number, y: number, z: number, power: number, tone: string) => {
    const panel = new Mesh(
      new PlaneGeometry(w, h),
      new MeshBasicMaterial({ color: new Color(tone).multiplyScalar(power), side: DoubleSide }),
    );
    panel.position.set(x, y, z);
    panel.lookAt(0, 0, 0);
    room.add(panel);
  };
  lamp(9, 6, -6, 9, 7, 10, '#fff4e6');
  lamp(3, 11, 11, 2, 3, 5, '#dfe8ff');
  lamp(3, 9, -12, 0, -3, 4, '#ffffff');
  lamp(12, 4, 0, -10, 5, 1.6, '#ffe9d8');
  return room;
}

function createStage(): Stage | null {
  let renderer: WebGLRenderer;
  try {
    renderer = new WebGLRenderer({ alpha: true, antialias: true });
  } catch {
    return null;
  }
  renderer.toneMapping = NeutralToneMapping;
  renderer.shadowMap.enabled = true;
  renderer.shadowMap.type = PCFShadowMap;
  renderer.autoClear = false;
  renderer.setClearColor(0, 0);
  const sheet = renderer.domElement;

  const scene = new Scene();
  const camera = new PerspectiveCamera(22, 1, 1, 20);
  camera.position.set(0, 0.7, FRAME / Math.tan((11 * Math.PI) / 180));
  camera.lookAt(0, MIDDLE, 0);
  const key = new DirectionalLight('#fff3e2', 2.7);
  key.position.set(-3.6, 5.2, 4.2);
  key.castShadow = true;
  key.shadow.mapSize.set(1024, 1024);
  Object.assign(key.shadow.camera, { left: -2.2, right: 2.2, top: 2.2, bottom: -2.2, near: 1, far: 12 });
  key.shadow.radius = 7;
  key.shadow.normalBias = 0.03;
  const rim = new DirectionalLight('#cfdcff', 1.3);
  rim.position.set(3.5, 1.5, -2.5);
  scene.add(key, rim);
  scene.environmentIntensity = 0.8;

  const actors = new Set<Actor>();
  const byCanvas = new Map<Element, Actor>();
  const pointer = { x: 0, y: 0, seen: false };
  const calm = matchMedia('(prefers-reduced-motion: reduce)');
  let frame = 0;
  let timer: ReturnType<typeof setTimeout> | undefined;

  const wake = () => {
    clearTimeout(timer);
    frame ||= requestAnimationFrame(tick);
  };
  const lightRoom = () => {
    scene.environment?.dispose();
    const generator = new PMREMGenerator(renderer);
    scene.environment = generator.fromScene(studio(), 0.03).texture;
    generator.dispose();
    for (const actor of actors) actor.rebuild();
    wake();
  };

  let blank = false; // whether the shadow map is empty
  /** Draws the characters next to each other, then copies each one out. Those of one size share a sheet. */
  const paint = (queue: Actor[]) => {
    const bySize = new Map<number, Actor[]>();
    for (const actor of queue) {
      const same = bySize.get(actor.pixels);
      if (same) same.push(actor);
      else bySize.set(actor.pixels, [actor]);
    }
    for (const [size, group] of bySize) {
      const across = Math.max(1, Math.floor(2048 / size));
      for (let from = 0; from < group.length; from += across * across) {
        const batch = group.slice(from, from + across * across);
        const width = Math.min(across, batch.length) * size;
        const height = Math.ceil(batch.length / across) * size;
        if (sheet.width < width || sheet.height < height)
          renderer.setSize(Math.max(sheet.width, width), Math.max(sheet.height, height), false);
        renderer.clear();
        // Small characters cast no shadows, so one empty shadow map serves them all. Making it again for each would
        // interrupt the drawing every time, which costs as much as the drawing.
        const shadows = tierOf(size) === 2;
        renderer.shadowMap.autoUpdate = shadows;
        renderer.shadowMap.needsUpdate = !shadows && !blank;
        blank = !shadows;
        batch.forEach(({ ready }, i) => {
          renderer.setViewport((i % across) * size, Math.floor(i / across) * size, size, size);
          scene.add(ready!.root);
          renderer.render(scene, camera);
          scene.remove(ready!.root);
        });
        batch.forEach(({ canvas, ready, color }, i) => {
          const pen = canvas.getContext('2d')!;
          pen.clearRect(0, 0, size, size);
          pen.shadowColor = color;
          pen.shadowBlur = ready!.halo * size * 0.09;
          const top = sheet.height - (Math.floor(i / across) + 1) * size;
          pen.drawImage(sheet, (i % across) * size, top, size, size, 0, 0, size, size);
        });
      }
    }
  };

  // How many characters may be drawn in one frame. It follows what the machine keeps up with, since the time the
  // graphics card takes only shows as late frames.
  let quota = 16;
  let pace = 17; // the usual time between two frames
  let last = 0;
  let full = false;
  let heavy = false;
  let late = false;
  const tick = (stamp: number) => {
    frame = 0;
    // Nothing can be drawn until the browser gives the graphics card back. `lightRoom` then starts again.
    if (renderer.getContext().isContextLost()) return;
    if (last && !heavy) {
      const gap = stamp - last;
      if (gap > pace * 1.45) {
        quota = Math.max(2, Math.floor(quota * 0.75));
        late = true;
      } else {
        // The frame after a late one comes early, and browsers round these times, so no single frame is trusted.
        if (!late) pace = Math.max(4, pace + (gap - pace) * (gap < pace ? 0.1 : 0.05));
        late = false;
        if (full && gap < pace * 1.2) quota = Math.min(512, quota + Math.max(1, quota >> 3));
      }
    } else late = heavy;
    const began = performance.now();
    const now = stamp / 1000;
    const queue: Actor[] = [];
    let next = Infinity;
    for (const actor of actors) {
      if (!actor.visible) continue;
      // Shaping a new body takes a while, so a page of them appears over several frames.
      next = Math.min(next, actor.step(now, performance.now() - began < 8, queue.length < quota));
      if (actor.ready) queue.push(actor);
    }
    if (queue.length) paint(queue);
    for (const actor of queue) {
      actor.shown();
      // Whoever was drawn goes to the back of the queue.
      actors.delete(actor);
      actors.add(actor);
    }
    full = queue.length >= quota;
    heavy = performance.now() - began > 10;
    last = stamp;
    if (next <= now) frame = requestAnimationFrame(tick);
    else {
      last = 0;
      if (next < Infinity) timer = setTimeout(wake, (next - now) * 1000);
    }
  };

  const watcher = new IntersectionObserver(
    (entries) => {
      for (const { target, isIntersecting } of entries) {
        const actor = byCanvas.get(target);
        if (actor) actor.visible = isIntersecting;
      }
      wake();
    },
    { rootMargin: '80px' },
  );
  const move = (event: PointerEvent) => {
    Object.assign(pointer, { x: event.clientX, y: event.clientY, seen: true });
    for (const actor of actors)
      if (actor.follows && actor.visible) {
        wake();
        break;
      }
  };
  const leave = () => {
    pointer.seen = false;
    wake();
  };
  const redraw = (lettered: boolean) => {
    for (const actor of actors) if (!lettered || actor.lettered) actor.rebuild();
    wake();
  };
  const fontsLoaded = () => redraw(true);
  const unwatch = watchSkins(() => redraw(false));
  addEventListener('pointermove', move, { passive: true });
  document.documentElement.addEventListener('pointerleave', leave);
  calm.addEventListener('change', wake);
  document.fonts?.addEventListener('loadingdone', fontsLoaded);
  sheet.addEventListener('webglcontextrestored', lightRoom);
  lightRoom();

  return {
    pointer,
    wake,
    still: () => calm.matches,
    skin: (name) => usable(renderer.getContext() as WebGL2RenderingContext, name),
    // Not every graphics card can say when a shader is ready, and three.js warns when asked to wait for one that
    // cannot. The shader is then made when the character is first drawn.
    prepare: (model) => (renderer.extensions.has('KHR_parallel_shader_compile') ? renderer.compileAsync(model.root, camera, scene) : Promise.resolve()),
    empty: () => !actors.size,
    add: (actor) => {
      actors.add(actor);
      byCanvas.set(actor.canvas, actor);
      watcher.observe(actor.canvas);
      return () => {
        actors.delete(actor);
        byCanvas.delete(actor.canvas);
        watcher.unobserve(actor.canvas);
      };
    },
    close: () => {
      cancelAnimationFrame(frame);
      clearTimeout(timer);
      watcher.disconnect();
      unwatch();
      removeEventListener('pointermove', move);
      document.documentElement.removeEventListener('pointerleave', leave);
      calm.removeEventListener('change', wake);
      document.fonts?.removeEventListener('loadingdone', fontsLoaded);
      sheet.removeEventListener('webglcontextrestored', lightRoom);
      // The shapes are kept for next time. Only what the graphics card holds of them goes.
      releaseShapes();
      scene.environment?.dispose();
      renderer.dispose();
      renderer.forceContextLoss();
    },
  };
}

export function mount(canvas: HTMLCanvasElement): View | null {
  clearTimeout(closing);
  if (stage === undefined) stage = createStage();
  if (!stage) return null;
  const { add, wake, skin, prepare, pointer, still } = stage;

  let settings: Settings | undefined;
  let model: Model | undefined;
  let outgoing: Model | undefined;
  let tier = 0;
  let face: Face | undefined;
  let expression: Expression = 'neutral';
  let stale = false;
  let compiled = false;
  let changed = true;
  let restart = true;
  let motionSince = 0;
  let pose = REST;
  let from: Pose | null = null;
  let fromAt = 0;
  let blinkAt = -1;
  let nextBlink = 0;
  let last = 0;
  let work = 0;
  let drawnAt = 0;
  const gaze = { x: 0, y: 0 };
  const phase = Math.random() * 10;
  const seen = new Float64Array(10);

  const actor: Actor = {
    canvas,
    visible: false,
    follows: false,
    lettered: false,
    pixels: 0,
    color: '',
    ready: null,
    rebuild: () => {
      stale = true;
    },
    shown: () => {
      // Kept until the new one was drawn, so that it could reuse the compiled shaders.
      outgoing?.dispose();
      outgoing = undefined;
    },
    step: (now, mayBuild, mayDraw) => {
      actor.ready = null;
      if (!settings || !actor.pixels) return Infinity;
      if (stale || !model) {
        if (!mayBuild) return 0;
        stale = false;
        // With one still waiting, this one was never drawn.
        if (outgoing) model?.dispose();
        else outgoing = model;
        tier = tierOf(actor.pixels);
        model = modelOf(settings, skin(settings.skin), actor.pixels);
        expression = settings.expression;
        face = model.setFace(expression);
        changed = true;
        compiled = false;
        const built = model;
        // The graphics card needs a moment for a material it has not seen. Waiting for it here keeps the page moving.
        prepare(built).then(() => {
          if (model !== built) return;
          compiled = true;
          wake();
        });
      }
      if (!compiled) return Infinity;
      const quiet = still();
      const step = Math.min(0.1, now - last);
      last = now;
      nextBlink ||= now + 1 + Math.random() * 4;

      const { motion, type } = settings;
      const { gait, face: at, screen } = BODIES[type];
      if (restart) {
        restart = false;
        motionSince = now;
        from = atRest(pose) ? null : settled(pose);
        fromAt = now;
      }
      const since = now - motionSince;
      pose = poseAt(quiet ? 'still' : motion, gait, now + phase, since, model.hop);
      if (from) {
        if (now - fromAt < 0.3) pose = between(from, pose, (now - fromAt) / 0.3);
        else from = null;
      }
      const playing = !quiet && since < (LASTS[motion] ?? 0);

      // Blinks hide the change from one expression to the next.
      const blinks = !quiet && motion !== 'still' && !settings.text;
      if (expression !== settings.expression) {
        if (!blinks) blinkAt = now - BLINK / 2;
        else if (now - blinkAt > BLINK) blinkAt = now;
        if (now - blinkAt >= BLINK / 2) {
          expression = settings.expression;
          face = model.setFace(expression);
          changed = true;
        }
      } else if (blinks && now > nextBlink) {
        if (expression !== 'happy' && expression !== 'sleepy') blinkAt = now;
        nextBlink = now + 2.5 + Math.random() * 4;
      }
      const blinking = now - blinkAt < BLINK;

      const working = motion === 'working' && !quiet ? 1 : 0;
      work += (working - work) * Math.min(1, step * 8);
      if (Math.abs(working - work) < 0.004) work = working;

      let lookX = 0;
      let lookY = 0;
      if (settings.follow && pointer.seen && !quiet) {
        const box = canvas.getBoundingClientRect();
        const x = (pointer.x - box.x - box.width / 2) / (box.width * 1.2);
        const y = (box.y + box.height / 2 - pointer.y) / (box.height * 1.2);
        const far = Math.max(1, Math.sqrt(x * x + y * y));
        lookX = x / far;
        lookY = y / far;
      }
      gaze.x = Math.abs(lookX - gaze.x) < 0.002 ? lookX : gaze.x + (lookX - gaze.x) * Math.min(1, step * 9);
      gaze.y = Math.abs(lookY - gaze.y) < 0.002 ? lookY : gaze.y + (lookY - gaze.y) * Math.min(1, step * 9);
      const looking = gaze.x !== lookX || gaze.y !== lookY;

      const open = blinking && blinks ? openness(now - blinkAt) : 1;
      const scan = work * (screen ? 0.045 : 0.1) * Math.sin((now + phase) * 3.4);
      const values = [pose.y, pose.tilt, pose.turn, pose.stretch, pose.spin, gaze.x, gaze.y, open, scan, work];
      let moved = changed || work > 0;
      for (let i = 0; i < values.length; i++) if (Math.abs(values[i]! - seen[i]!) > 5e-4) moved = true;

      // Sixty pictures a second is as smooth as these motions get, also on a faster screen.
      if (moved && mayDraw && now - drawnAt > 1 / 64) {
        drawnAt = now;
        changed = false;
        seen.set(values);
        const { root, body, parts } = model;
        const squeeze = 1 / Math.sqrt(pose.stretch);
        root.scale.set(squeeze, pose.stretch, squeeze);
        // Squash toward the ground, not the middle.
        root.position.y = model.lift + pose.y + (pose.stretch - 1) * 1.2;
        root.rotation.set(-gaze.y * 0.3, pose.turn + gaze.x * 0.45, pose.tilt);
        body.rotation.z = pose.spin;
        model.face.position.x = at.x + gaze.x * 0.07 + scan;
        for (const eye of face?.eyes ?? []) eye.scale.y = open;
        for (const pupil of face?.pupils ?? []) pupil.position.x = gaze.x * 0.12 + scan * 0.8;
        for (const part of parts) part.move?.(now + phase, work);
        actor.ready = model;
      }
      if (moved || working || playing || from || blinking || looking || expression !== settings.expression) return 0;
      return blinks ? nextBlink : Infinity;
    },
  };

  const leave = add(actor);
  return {
    set: (next) => {
      const before = settings;
      settings = next;
      actor.follows = next.follow;
      actor.lettered = Boolean(next.text) || next.type === 'printer';
      actor.color = next.color;
      const pixels = pixelsOf(next.size);
      if (pixels !== actor.pixels) {
        // Resizing a canvas clears it.
        canvas.width = canvas.height = actor.pixels = pixels;
        changed = true;
        model?.fit(pixels);
      }
      if (before) {
        if (before.motion !== next.motion || before.replay !== next.replay) restart = true;
        const rebuilt = ['type', 'skin', 'eyes', 'text', 'textColor', 'font'] as const;
        if (rebuilt.some((name) => before[name] !== next[name]) || tierOf(pixels) !== tier) stale = true;
        else if (before.color !== next.color || before.accent !== next.accent) {
          model?.tint(next.color, next.accent);
          changed = true;
        }
      }
      wake();
    },
    remove: () => {
      leave();
      outgoing?.dispose();
      model?.dispose();
      // A page that swaps one character for another should not pay for a new renderer each time.
      if (stage?.empty())
        closing = setTimeout(() => {
          stage?.close();
          stage = undefined;
        }, 3000);
    },
  };
}
