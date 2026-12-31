// The form of each character: its body as a distance function, where its face sits, and its loose parts.
import {
  CapsuleGeometry,
  CatmullRomCurve3,
  CylinderGeometry,
  Mesh,
  SphereGeometry,
  TorusGeometry,
  TubeGeometry,
  Vector3,
  type BufferGeometry,
  type Material,
  type MeshPhysicalMaterial,
} from 'three';
import { RoundedBoxGeometry } from 'three/addons/geometries/RoundedBoxGeometry.js';
import type { Sdf, Vec3 } from './mesher.ts';

export const CHARACTER_TYPES = [
  'circle',
  'square',
  'triangle',
  'quarter',
  'half',
  'slant',
  'plus',
  'clover',
  'computer',
  'phone',
  'walkie',
  'briefcase',
  'printer',
  'camera',
] as const;
export type CharacterType = (typeof CHARACTER_TYPES)[number];

export type Kit = {
  body: Material;
  light: Material;
  /** A material of its own, so that one part can light up without the others. */
  lamp: (tone: 'accent' | 'light') => MeshPhysicalMaterial;
  paper: () => Mesh;
};
export type Part = {
  object: Mesh;
  /** `work` goes from 0, at rest, to 1, working. */
  move?: (time: number, work: number) => void;
};
export type Screen = { x: number; y: number; w: number; h: number; round: number };
export type Body = {
  sdf: Sdf;
  /** How far a point is inside the outline, seen from the front. */
  inward: (x: number, y: number) => number;
  reach: Vec3;
  face: { x: number; y: number; z: number; scale: number };
  gait: 'squash' | 'step' | 'wobble' | 'turn';
  screen?: Screen;
  parts?: (kit: Kit) => Part[];
};

type Sdf2 = (x: number, y: number) => number;

// Math.hypot is several times slower, and these run a few hundred thousand times for each body.
const len = (x: number, y: number) => Math.sqrt(x * x + y * y);

const smin = (a: number, b: number, k: number) => {
  const h = Math.max(k - Math.abs(a - b), 0) / k;
  return Math.min(a, b) - h * h * k * 0.25;
};
const roundRect = (x: number, y: number, w: number, h: number, r: number) => {
  const qx = Math.abs(x) - w + r;
  const qy = Math.abs(y) - h + r;
  return Math.min(Math.max(qx, qy), 0) + len(Math.max(qx, 0), Math.max(qy, 0)) - r;
};
/** Gives a flat outline thickness, with edges rounded by `r`. */
const puff = (d: number, z: number, h: number, r: number) => {
  const wx = d + r;
  const wy = Math.abs(z) - h + r;
  return Math.min(Math.max(wx, wy), 0) + len(Math.max(wx, 0), Math.max(wy, 0)) - r;
};
const polygon = (points: [number, number][], r: number): Sdf2 => {
  // Each edge as its start, its direction, one over its length squared, and the height of its end.
  const edges = new Float64Array(points.length * 6);
  points.forEach(([ax, ay], i) => {
    const [bx, by] = points[(i + points.length - 1) % points.length]!;
    edges.set([ax, ay, bx - ax, by - ay, 1 / ((bx - ax) ** 2 + (by - ay) ** 2), by], i * 6);
  });
  return (x, y) => {
    let best = Infinity;
    let inside = false;
    for (let i = 0; i < edges.length; i += 6) {
      const ax = edges[i]!;
      const ay = edges[i + 1]!;
      const ex = edges[i + 2]!;
      const ey = edges[i + 3]!;
      const wx = x - ax;
      const wy = y - ay;
      const t = Math.max(0, Math.min(1, (wx * ex + wy * ey) * edges[i + 4]!));
      const dx = wx - ex * t;
      const dy = wy - ey * t;
      best = Math.min(best, dx * dx + dy * dy);
      if (ay > y !== edges[i + 5]! > y && x < ax + (ex * (y - ay)) / ey) inside = !inside;
    }
    return (inside ? -1 : 1) * Math.sqrt(best) - r;
  };
};
const arc = (x: number, y: number, r: number, from: number, to: number) =>
  Array.from({ length: 17 }, (_, i): [number, number] => {
    const angle = from + ((to - from) * i) / 16;
    return [x + r * Math.cos(angle), y + r * Math.sin(angle)];
  });

const DEPTH = 0.45;
const shape = (outline: Sdf2, gait: Body['gait'], y = 0, scale = 1): Body => {
  // The outline is the slow part, and a column of points shares one.
  let atX = NaN;
  let atY = NaN;
  let edge = 0;
  let thick = 0;
  return {
    sdf: (px, py, pz) => {
      if (px !== atX || py !== atY) {
        atX = px;
        atY = py;
        edge = outline(px, py);
        // Domed like a cushion, so that light rolls across the front.
        thick = DEPTH + 0.2 * Math.max(0, 1 - (px * px + py * py) / 1.9);
      }
      return puff(edge, pz, thick, 0.42);
    },
    inward: (x, y) => -outline(x, y),
    reach: [1.55, 1.55, 0.8],
    face: { x: 0, y, z: DEPTH + 0.2, scale },
    gait,
  };
};

const FOOT_Y = -1.02;
type Device = { w: number; h: number; d: number; y: number; r: number; feet: number; screen: Screen };
const SINK = 0.13;
const device = (
  { w, h, d, y, r, feet, screen }: Device,
  parts: Body['parts'],
  extra?: Sdf,
  faceScale = 0.8,
): Body => ({
  sdf: (px, py, pz) => {
    let body = puff(roundRect(px, py - y, w, h, r), pz, d, 0.32);
    if (extra) body = smin(body, extra(px, py, pz), 0.08);
    const foot = puff(roundRect(Math.abs(px) - feet, py - FOOT_Y, 0.21, 0.25, 0.12), pz, 0.26, 0.12);
    body = smin(body, foot, 0.08);
    const hole = Math.max(
      roundRect(px - screen.x, py - screen.y, screen.w, screen.h, screen.round),
      d - SINK - pz,
    );
    return -smin(-body, hole, 0.09);
  },
  reach: [1.4, 1.5, 0.75],
  face: { x: screen.x, y: screen.y, z: d - 0.03, scale: faceScale },
  inward: (px, py) => -roundRect(px, py - y, w, h, r),
  gait: 'step',
  screen,
  ...(parts && { parts }),
});

const put = (geometry: BufferGeometry, material: Material, x: number, y: number, z: number) => {
  const mesh = new Mesh(geometry, material);
  mesh.position.set(x, y, z);
  mesh.castShadow = mesh.receiveShadow = true;
  return mesh;
};
const slab = (w: number, h: number, d: number, r: number) => new RoundedBoxGeometry(w, h, d, 5, r);
const disc = (r: number, flat = 0.45) => new SphereGeometry(r, 32, 20).scale(1, 1, flat);
const pulse = (time: number, speed: number, offset = 0) => 0.5 + 0.5 * Math.sin(time * speed - offset);

/** The dark glass in a device's screen. */
export const glassFor = ({ screen, face }: Body) => {
  if (!screen) return null;
  const round = Math.min(screen.round, screen.w, screen.h);
  const geometry =
    round === screen.w && round === screen.h
      ? new CylinderGeometry(round, round, 0.1, 64).rotateX(Math.PI / 2)
      : slab(screen.w * 2, screen.h * 2, 0.16, 0.075);
  return geometry.translate(screen.x, screen.y, face.z - 0.085);
};

export const BODIES: Record<CharacterType, Body> = {
  circle: shape((x, y) => len(x, y) - 1.18, 'squash', 0, 1.06),
  square: shape((x, y) => roundRect(x, y, 1.13, 1.13, 0.5), 'step', 0.03, 1.12),
  triangle: shape(
    polygon(
      [
        [0, 0.82],
        [0.92, -0.8],
        [-0.92, -0.8],
      ],
      0.36,
    ),
    'step',
    -0.36,
    0.92,
  ),
  quarter: shape(polygon([[-0.84, -0.84], ...arc(-0.84, -0.84, 1.68, 0, Math.PI / 2)], 0.34), 'wobble', -0.25, 0.95),
  half: shape(polygon([[-1.02, -0.6], [1.02, -0.6], ...arc(0, -0.35, 1.02, 0, Math.PI)], 0.33), 'wobble', -0.08, 1.02),
  slant: shape(
    polygon(
      [
        [-0.45, 0.76],
        [1.06, 0.76],
        [0.45, -0.76],
        [-1.06, -0.76],
      ],
      0.32,
    ),
    'step',
  ),
  plus: shape((x, y) => Math.min(smin(roundRect(x, y, 1.3, 0.62, 0.4), roundRect(x, y, 0.62, 1.3, 0.4), 0.2), len(x, y) - 0.8), 'turn', 0, 1.02),
  clover: shape(
    (x, y) => {
      const ax = Math.abs(x);
      const ay = Math.abs(y);
      const lobes = smin(len(ax - 0.62, y) - 0.68, len(x, ay - 0.62) - 0.68, 0.16);
      return Math.min(lobes, len(x, y) - 0.86);
    },
    'turn',
    0.02,
    0.95,
  ),

  computer: device(
    { w: 1.12, h: 1.02, d: 0.55, y: 0.16, r: 0.36, feet: 0.55, screen: { x: 0, y: 0.38, w: 0.77, h: 0.5, round: 0.18 } },
    ({ light, lamp }) => {
      const slot = lamp('light');
      return [
        { object: put(disc(0.11), light, -0.58, -0.45, 0.55) },
        {
          object: put(slab(0.6, 0.13, 0.08, 0.04), slot, 0.45, -0.45, 0.55),
          move: (time, work) => {
            slot.emissiveIntensity = work * (Math.sin(time * 23) * Math.sin(time * 7) > 0 ? 0.9 : 0.1);
          },
        },
      ];
    },
  ),
  phone: device(
    { w: 0.88, h: 1.12, d: 0.42, y: 0.14, r: 0.32, feet: 0.45, screen: { x: 0, y: 0.6, w: 0.61, h: 0.43, round: 0.16 } },
    ({ lamp }) =>
      Array.from({ length: 6 }, (_, i) => {
        const key = lamp('light');
        const object = put(slab(0.34, 0.23, 0.16, 0.075), key, ((i % 3) - 1) * 0.43, i < 3 ? -0.16 : -0.5, 0.45);
        return {
          object,
          move: (time, work) => {
            const press = work * Math.max(0, Math.sin(time * 5 - i * 1.05)) ** 6;
            object.position.z = 0.45 - press * 0.06;
            key.emissiveIntensity = press * 0.7;
          },
        };
      }),
    undefined,
    0.68,
  ),
  walkie: device(
    { w: 0.82, h: 0.98, d: 0.44, y: -0.02, r: 0.3, feet: 0.42, screen: { x: 0, y: 0.26, w: 0.54, h: 0.46, round: 0.16 } },
    ({ body, light, lamp }) => {
      const bulb = lamp('accent');
      const tip = put(new SphereGeometry(0.16, 32, 20), bulb, 0.48, 1.3, 0);
      return [
        { object: put(new CapsuleGeometry(0.1, 0.35, 8, 20), body, 0.48, 1.02, 0) },
        { object: put(slab(0.38, 0.16, 0.12, 0.055), light, 0, -0.55, 0.45) },
        {
          object: tip,
          move: (time, work) => {
            const beat = work * pulse(time, 9);
            bulb.emissiveIntensity = 0.7 + beat * 1.8;
            tip.scale.setScalar(1 + beat * 0.16);
          },
        },
      ];
    },
    undefined,
    0.62,
  ),
  briefcase: device(
    { w: 1.24, h: 0.84, d: 0.46, y: -0.08, r: 0.3, feet: 0.62, screen: { x: 0, y: 0.1, w: 0.82, h: 0.38, round: 0.16 } },
    ({ body, light }) => {
      const path = [
        [-0.5, 0.6],
        [-0.5, 0.95],
        [-0.36, 1.15],
        [0, 1.18],
        [0.36, 1.15],
        [0.5, 0.95],
        [0.5, 0.6],
      ].map(([x, y]) => new Vector3(x, y, 0));
      const handle = put(new TubeGeometry(new CatmullRomCurve3(path), 64, 0.115, 18), body, 0, 0, 0);
      const latch = put(slab(0.38, 0.27, 0.16, 0.06), light, 0, -0.52, 0.46);
      return [
        {
          object: handle,
          move: (time, work) => {
            handle.position.y = work * pulse(time, 10) * 0.1;
          },
        },
        {
          object: latch,
          move: (time, work) => {
            latch.rotation.x = -work * pulse(time, 10) * 0.35;
          },
        },
        ...[-1, 1].flatMap((sx) =>
          [-1, 1].map((sy) => {
            const cap = put(disc(0.13), light, sx * 1.02, -0.08 + sy * 0.63, 0.4);
            cap.rotation.set(-sy * 0.35, sx * 0.35, 0);
            return { object: cap };
          }),
        ),
      ];
    },
  ),
  printer: device(
    { w: 1.2, h: 0.84, d: 0.5, y: -0.12, r: 0.32, feet: 0.6, screen: { x: 0, y: 0.08, w: 0.82, h: 0.38, round: 0.16 } },
    ({ body, lamp, paper }) => {
      const sheet = paper();
      return [
        { object: put(slab(1.36, 0.16, 0.34, 0.07), body, 0, 0.72, 0) },
        {
          object: sheet,
          move: (time, work) => {
            // Rolls out in short pulls, rests, then slides back for the next page.
            const cycle = (time * 0.45) % 1;
            const line = Math.min(1, cycle / 0.7) * 6;
            const out = cycle > 0.92 ? 1 - (cycle - 0.92) / 0.08 : (Math.floor(line) + Math.min(1, (line % 1) * 2)) / 6;
            sheet.position.y = 0.8 - work * (1 - Math.min(1, out)) * 0.7;
          },
        },
        ...Array.from({ length: 5 }, (_, i) => {
          const dot = lamp('light');
          return {
            object: put(disc(0.09), dot, (i - 2) * 0.3, -0.58, 0.5),
            move: (time: number, work: number) => {
              dot.emissiveIntensity = work * Math.max(0, Math.sin(time * 6 - i * 0.9)) ** 3;
            },
          };
        }),
      ];
    },
  ),
  camera: device(
    { w: 1.24, h: 0.9, d: 0.44, y: -0.06, r: 0.34, feet: 0.7, screen: { x: 0, y: 0, w: 0.56, h: 0.56, round: 0.56 } },
    ({ body, lamp }) => {
      const flash = lamp('accent');
      const ring = put(new TorusGeometry(0.63, 0.115, 24, 72), body, 0, 0, 0.47);
      return [
        {
          object: ring,
          move: (time, work) => {
            ring.position.z = 0.47 + work * pulse(time, 5) * 0.12;
          },
        },
        {
          object: put(disc(0.12), flash, 0.93, 0.5, 0.44),
          move: (time, work) => {
            flash.emissiveIntensity = 0.1 + work * (time % 1.1 < 0.12 ? 3 : 0);
          },
        },
      ];
    },
    (x, y, z) => puff(roundRect(x + 0.7, y - 0.88, 0.28, 0.2, 0.12), z, 0.26, 0.12),
    0.62,
  ),
};
