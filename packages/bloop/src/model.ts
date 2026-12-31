// One character, built to be drawn: its body, the parts on it, its face, and the materials they are made of.
import {
  Box3,
  CanvasTexture,
  Color,
  Float32BufferAttribute,
  Group,
  InstancedBufferGeometry,
  Mesh,
  MeshBasicMaterial,
  MeshPhysicalMaterial,
  PlaneGeometry,
  SRGBColorSpace,
  type BufferGeometry,
  type Material,
} from 'three';
import { BODIES, glassFor, type CharacterType, type Kit, type Part } from './bodies.ts';
import { faceOf, type Expression, type Face } from './face.ts';
import { frontOf, meshOf } from './mesher.ts';
import { clamp } from './motion.ts';
import { materialOf, skinOf, type SkinMaterial } from './skin.ts';
import type { Settings } from './stage.ts';

const INK = '#08080a';
const SCREEN = '#050507';
const CHALK = '#f3f1ea';
const WHITE = new Color('#fff');
export const FRAME = 1.62; // half the height of what the camera sees
const TOP = 1.6; // how high a character may reach before the picture cuts it off
export const MIDDLE = 0.04;

/** Small pictures get a coarser body and shorter fur: 0 below 80 pixels, 1 below 220, then 2. */
export const tierOf = (pixels: number) => (pixels < 80 ? 0 : pixels < 220 ? 1 : 2);
const CELL = [0.085, 0.06, 0.045];
const LAYERS = [10, 18, 30];

const bodies = new Map<string, BufferGeometry>();
const glasses = new Map<string, BufferGeometry | null>();
function bodyOf(type: CharacterType, tier: number) {
  const key = `${type} ${tier}`;
  let body = bodies.get(key);
  if (!body) {
    const { sdf, reach, inward } = BODIES[type];
    body = meshOf(sdf, reach, CELL[tier], inward);
    bodies.set(key, body);
  }
  return body;
}
function glassOf(type: CharacterType) {
  if (!glasses.has(type)) glasses.set(type, glassFor(BODIES[type]));
  return glasses.get(type)!;
}
/** Frees what the graphics card holds of the shapes. They are kept, and sent again when next drawn. */
export function releaseShapes() {
  for (const geometry of [...bodies.values(), ...glasses.values()]) geometry?.dispose();
}

/** The same surface, drawn once for each layer of fur. `grow` says how long the fur is at a point, from 0 to 1. */
function coatOf(surface: BufferGeometry, layers: number, grow: (x: number, y: number, z: number) => number) {
  const at = surface.getAttribute('position');
  const lengths = new Float32BufferAttribute(at.count, 1);
  for (let i = 0; i < at.count; i++) lengths.setX(i, grow(at.getX(i), at.getY(i), at.getZ(i)));
  const coat = new InstancedBufferGeometry();
  coat.index = surface.index;
  for (const name of ['position', 'normal', 'shade', 'inward'])
    if (surface.hasAttribute(name)) coat.setAttribute(name, surface.getAttribute(name));
  coat.setAttribute('grow', lengths);
  coat.instanceCount = layers;
  return coat;
}

function written(text: string, width: number, height: number, ink: string, font = 'ui-rounded, system-ui, sans-serif', paper?: string) {
  const canvas = document.createElement('canvas');
  canvas.width = 512;
  canvas.height = Math.round((512 * height) / width);
  const pen = canvas.getContext('2d')!;
  if (paper) {
    pen.fillStyle = paper;
    pen.fillRect(0, 0, canvas.width, canvas.height);
  }
  pen.fillStyle = ink;
  const pad = 40;
  const words = text.trim().split(/\s+/).filter(Boolean);
  if (words.length) {
    // The largest type that fits, wrapped between words.
    let lines: string[] = [];
    let type = Math.min(240, canvas.height * 0.8);
    for (; type > 14; type *= 0.92) {
      pen.font = `800 ${type}px ${font}`;
      lines = [];
      for (const word of words) {
        const longer = lines.length ? `${lines.at(-1)} ${word}` : word;
        if (lines.length && pen.measureText(longer).width <= canvas.width - pad * 2) lines[lines.length - 1] = longer;
        else lines.push(word);
      }
      const widest = Math.max(...lines.map((line) => pen.measureText(line).width));
      if (widest <= canvas.width - pad * 2 && lines.length * type * 1.05 <= canvas.height - pad) break;
    }
    pen.textAlign = 'center';
    pen.textBaseline = 'middle';
    lines.forEach((line, i) =>
      pen.fillText(line, canvas.width / 2, canvas.height / 2 + (i - (lines.length - 1) / 2) * type * 1.05),
    );
  } else {
    pen.fillStyle = '#b9b5ae';
    [0.72, 0.5, 0.62].forEach((part, i) => {
      pen.beginPath();
      pen.roundRect(canvas.width * 0.14, canvas.height * (0.2 + i * 0.23), canvas.width * part, 26, 13);
      pen.fill();
    });
  }
  const map = new CanvasTexture(canvas);
  map.colorSpace = SRGBColorSpace;
  map.anisotropy = 4;
  return map;
}

export type Model = {
  root: Group;
  body: Group;
  face: Group;
  parts: Part[];
  /** How far to move it so that it sits in the middle of the picture, and how high it can then jump. */
  lift: number;
  hop: number;
  halo: number;
  setFace: (expression: Expression) => Face;
  tint: (color: string, accent: string) => void;
  /** Hairs thinner than a pixel would only flicker. */
  fit: (pixels: number) => void;
  dispose: () => void;
};

type Tone = 'ink' | 'screen' | 'chalk' | 'pale' | 'accent' | 'body';

export function modelOf(settings: Settings, skin: string, pixels: number): Model {
  const { type, eyes, text, font } = settings;
  const { face: at, screen, parts: partsOf, sdf } = BODIES[type];
  const tier = tierOf(pixels);
  const look = skinOf(skin);
  const fur = look.fur;
  const materials = new Set<Material>();
  const own = new Set<BufferGeometry>();
  const keep = <T extends Material>(material: T) => {
    materials.add(material);
    return material;
  };
  const colours = { body: new Color(), pale: new Color(), accent: new Color() };
  const painters: (() => void)[] = [];
  const solid = (tone: Tone, roughness: number, light = 0) => {
    const dark = tone === 'ink' || tone === 'screen';
    const material = keep(
      new MeshPhysicalMaterial({
        roughness,
        // Black parts would turn grey with a full reflection of the room.
        specularIntensity: dark ? 0.25 : 1,
        clearcoat: dark ? 0.22 : 0.6,
        clearcoatRoughness: 0.08,
        emissiveIntensity: light,
      }),
    );
    const paint = () => {
      const colour = tone === 'ink' ? INK : tone === 'screen' ? SCREEN : tone === 'chalk' ? CHALK : colours[tone];
      material.color.set(colour);
      material.emissive.set(colour);
    };
    painters.push(paint);
    return material;
  };
  const coats: SkinMaterial[] = [];
  const skinned = (options?: Parameters<typeof materialOf>[3]) => {
    const material = keep(materialOf(skin, colours.body, colours.accent, options));
    coats.push(material);
    painters.push(() => {
      material.color.copy(colours.body);
      material.sheenColor.copy(colours.body).lerp(WHITE, 0.4);
      material.userData.accent.value.copy(colours.accent);
    });
    return material;
  };

  const root = new Group();
  const body = new Group();
  root.add(body);
  const surface = skinned(fur && { covered: true });
  const layers = fur ? Math.round(LAYERS[tier]! * Math.min(1, 0.3 + fur.length * 8)) : 0;
  const hairs = fur && skinned({ fur: { length: fur.length, layers } });
  const furry = (mesh: Mesh, grow: (x: number, y: number, z: number) => number) => {
    if (!hairs) return;
    const geometry = coatOf(mesh.geometry, layers, grow);
    own.add(geometry);
    const coat = new Mesh(geometry, hairs);
    coat.receiveShadow = true;
    // The fur reaches outside the bounds of the surface it grows on.
    coat.frustumCulled = false;
    mesh.add(coat);
  };
  const skinMesh = new Mesh(bodyOf(type, tier), surface);
  skinMesh.castShadow = skinMesh.receiveShadow = true;
  body.add(skinMesh);
  // Fur grows everywhere but in and just around the screen.
  furry(skinMesh, (x, y, z) => {
    if (!screen || z < at.z - 0.2) return 1;
    const dx = Math.max(0, Math.abs(x - screen.x) - screen.w + screen.round);
    const dy = Math.max(0, Math.abs(y - screen.y) - screen.h + screen.round);
    return clamp((Math.sqrt(dx * dx + dy * dy) - screen.round - 0.02) / 0.14);
  });

  const glass = glassOf(type);
  if (glass) {
    const pane = new Mesh(glass, solid('screen', 0.25));
    pane.receiveShadow = true;
    root.add(pane);
  }
  const kit: Kit = {
    body: surface,
    light: solid('pale', 0.45),
    lamp: (tone) => solid(tone === 'accent' ? 'accent' : 'pale', 0.4),
    paper: () => {
      const [w, h] = [1.06, 0.66];
      const page = written(text, w, h, settings.textColor ?? '#26242a', font, '#fffdf8');
      return new Mesh(new PlaneGeometry(w, h).translate(0, h / 2 + 0.02, 0), keep(new MeshPhysicalMaterial({ map: page, roughness: 0.8 })));
    },
  };
  const parts = partsOf?.(kit) ?? [];
  for (const { object } of parts) {
    own.add(object.geometry);
    if (object.material === surface) furry(object, () => 1);
    const holder = new Group().add(object);
    // Lifts what sits on the front out of the fur.
    if (fur && object.position.z > 0.3) holder.position.z = fur.length * 0.85;
    root.add(holder);
  }

  const face = new Group();
  // Fur would otherwise bury the eyes.
  face.position.set(at.x, at.y, at.z + (fur && !screen ? fur.length * 0.75 : 0));
  face.scale.setScalar(at.scale);
  root.add(face);
  const ink = screen ? solid('chalk', 0.5, 0.55) : solid('ink', 0.16);
  const pupil = screen ? solid('ink', 0.3) : solid(eyes === 'mono' ? 'chalk' : 'body', 0.25, 0.15);

  // Text takes the place of the face. A printer prints it instead.
  let label: Mesh | undefined;
  if (text && type !== 'printer') {
    const [w, h] = screen ? [screen.w * 1.9, screen.h * 1.9] : [1.5 * at.scale, 0.9 * at.scale];
    const words = written(text, w, h, settings.textColor ?? (screen ? CHALK : INK), font);
    label = new Mesh(
      new PlaneGeometry(w / at.scale, h / at.scale).translate(0, 0, 0.03),
      keep(new MeshBasicMaterial({ map: words, transparent: true, toneMapped: false })),
    );
    own.add(label.geometry);
  }

  let drawn: Face | undefined;
  const clearFace = () => {
    face.clear();
    drawn?.group.traverse((object) => {
      if (object instanceof Mesh) object.geometry.dispose();
    });
  };
  const setFace = (expression: Expression) => {
    clearFace();
    drawn = label
      ? { group: new Group().add(label), eyes: [], pupils: [] }
      : faceOf(eyes ?? 'pip', expression, { ink, pupil, mouth: Boolean(screen) });
    // Each eye rests on the curve of the body.
    if (!screen)
      for (const eye of drawn.eyes)
        eye.position.z = (frontOf(sdf, at.x + eye.position.x * at.scale, at.y + eye.position.y * at.scale) - at.z) / at.scale;
    face.add(drawn.group);
    return drawn;
  };

  const tint = (color: string, accent: string) => {
    colours.body.set(color);
    colours.pale.set(color).lerp(WHITE, 0.32);
    colours.accent.set(accent);
    for (const paint of painters) paint();
  };
  tint(settings.color, settings.accent);
  const fit = (size: number) => {
    if (fur) for (const coat of coats) coat.userData.density.value = Math.min(fur.density, size / (FRAME * 2) / 1.25);
  };
  fit(pixels);

  // Below this size the shading of corners that every body carries is all that shows.
  if (tier < 2)
    root.traverse((object) => {
      object.castShadow = false;
    });

  const bounds = new Box3().setFromObject(root);
  const half = (bounds.max.y - bounds.min.y) / 2 + (fur?.length ?? 0);
  return {
    root,
    body,
    face,
    parts,
    lift: MIDDLE - (bounds.max.y + bounds.min.y) / 2,
    // A jump also stretches the character a little.
    hop: Math.max(0.08, Math.min(0.3, TOP - MIDDLE - half * 1.07)),
    halo: look.halo ?? 0,
    setFace,
    tint,
    fit,
    dispose: () => {
      clearFace();
      for (const geometry of own) geometry.dispose();
      for (const material of materials) {
        if ('map' in material) (material.map as CanvasTexture | null)?.dispose();
        material.dispose();
      }
    },
  };
}
