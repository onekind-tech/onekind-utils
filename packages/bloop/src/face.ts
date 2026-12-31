// Eyes and mouth as small solid pieces. Lids cut the eye itself, so they work on any material.
import {
  BufferGeometry,
  ExtrudeGeometry,
  Group,
  Mesh,
  QuadraticBezierCurve3,
  Shape,
  SphereGeometry,
  TubeGeometry,
  Vector2,
  Vector3,
  type Material,
} from 'three';
import { mergeGeometries, mergeVertices } from 'three/addons/utils/BufferGeometryUtils.js';

export const EYES = ['pip', 'visor', 'tall', 'owl', 'block', 'moon', 'mono', 'odd'] as const;
export type Eyes = (typeof EYES)[number];
export const EXPRESSIONS = ['neutral', 'happy', 'sleepy', 'sad', 'angry', 'surprised', 'bored', 'wink'] as const;
export type Expression = (typeof EXPRESSIONS)[number];

type Eye = { x: number; w: number; h: number; r: number };
type Look = { arc?: 1 | -1; scale?: number; lid?: number; slope?: number; y?: number };

const pair = (x: number, w: number, h: number, r: number): Eye[] => [
  { x: -x, w, h, r },
  { x, w, h, r },
];
const FORMS: Record<Eyes, { eyes: Eye[]; pupil?: number; flatTop?: boolean }> = {
  pip: { eyes: pair(0.5, 0.42, 0.42, 0.21) },
  visor: { eyes: [{ x: 0, w: 1.2, h: 0.36, r: 0.18 }] },
  tall: { eyes: pair(0.32, 0.33, 0.78, 0.165) },
  owl: { eyes: pair(0.45, 0.76, 0.76, 0.38), pupil: 0.16 },
  block: { eyes: pair(0.44, 0.52, 0.52, 0.12) },
  moon: { eyes: pair(0.44, 0.7, 0.42, 0.35), flatTop: true },
  mono: { eyes: [{ x: 0, w: 0.96, h: 0.96, r: 0.48 }], pupil: 0.15 },
  odd: {
    eyes: [
      { x: -0.4, w: 0.68, h: 0.68, r: 0.34 },
      { x: 0.46, w: 0.38, h: 0.38, r: 0.19 },
    ],
  },
};
const LOOKS: Record<Expression, Look> = {
  neutral: {},
  happy: { arc: 1 },
  sleepy: { arc: -1, y: -0.06 },
  sad: { lid: 0.3, slope: 0.4, y: -0.1 },
  angry: { lid: 0.3, slope: -0.45 },
  surprised: { scale: 1.22, y: 0.04 },
  bored: { lid: 0.48, y: -0.04 },
  wink: {},
};

function outline({ w, h, r }: Eye, flatTop: boolean): Vector2[] {
  const points: Vector2[] = [];
  const top = flatTop ? 0.05 : r;
  const corners = [
    [w / 2, h / 2, top, 0],
    [-w / 2, h / 2, top, 1],
    [-w / 2, -h / 2, r, 2],
    [w / 2, -h / 2, r, 3],
  ] as const;
  for (const [x, y, radius, quarter] of corners)
    for (let i = 0; i <= 10; i++) {
      const angle = (quarter + i / 10) * (Math.PI / 2);
      points.push(
        new Vector2(
          x - Math.sign(x) * radius + radius * Math.cos(angle),
          y - Math.sign(y) * radius + radius * Math.sin(angle),
        ),
      );
    }
  return points;
}

/** Keeps the part of a convex outline below the line y = top + slope * x. */
function cut(points: Vector2[], top: number, slope: number): Vector2[] {
  const over = (p: Vector2) => p.y - top - slope * p.x;
  return points.flatMap((p, i) => {
    const next = points[(i + 1) % points.length]!;
    const a = over(p);
    const b = over(next);
    return [...(a <= 0 ? [p] : []), ...(a < 0 !== b < 0 && a !== b ? [p.clone().lerp(next, a / (a - b))] : [])];
  });
}

function bead(points: Vector2[]): BufferGeometry {
  const distinct = points.filter((p, i) => p.distanceTo(points[(i + 1) % points.length]!) > 1e-4);
  const solid = new ExtrudeGeometry(new Shape(distinct), {
    depth: 0.02,
    bevelThickness: 0.09,
    bevelSize: 0.05,
    bevelOffset: -0.05,
    bevelSegments: 8,
  });
  solid.deleteAttribute('uv');
  solid.deleteAttribute('normal');
  const smooth = mergeVertices(solid, 1e-4);
  smooth.computeVertexNormals();
  solid.dispose();
  return smooth;
}

function stroke(width: number, rise: number, thick: number): BufferGeometry {
  const half = width / 2;
  const curve = new QuadraticBezierCurve3(
    new Vector3(-half, -rise / 2, 0),
    new Vector3(0, rise * 1.5, 0),
    new Vector3(half, -rise / 2, 0),
  );
  const r = thick / 2;
  const pieces = [
    new TubeGeometry(curve, 24, r, 12),
    new SphereGeometry(r, 16, 12).translate(-half, -rise / 2, 0),
    new SphereGeometry(r, 16, 12).translate(half, -rise / 2, 0),
  ];
  const merged = mergeGeometries(pieces);
  for (const piece of pieces) piece.dispose();
  return merged;
}

export type Face = { group: Group; eyes: Group[]; pupils: Mesh[] };

export function faceOf(
  form: Eyes,
  expression: Expression,
  { ink, pupil, mouth }: { ink: Material; pupil: Material; mouth: boolean },
): Face {
  const { eyes, pupil: pupilSize, flatTop = false } = FORMS[form];
  const group = new Group();
  const face: Face = { group, eyes: [], pupils: [] };
  eyes.forEach((eye, i) => {
    const look: Look = expression === 'wink' && i === eyes.length - 1 ? { arc: 1 } : LOOKS[expression];
    const holder = new Group();
    holder.position.set(eye.x, look.y ?? 0, 0);
    if (look.arc) {
      const width = Math.min(0.62, Math.max(0.42, eye.w * 0.8));
      // Narrow eyes sit close together, so curves need more room.
      if (eye.x) holder.position.x = Math.sign(eye.x) * Math.max(0.46, Math.abs(eye.x));
      // A face with one eye would otherwise wink the way it smiles.
      const rise = expression === 'wink' && eyes.length === 1 ? 0.12 : 0.42;
      holder.add(new Mesh(stroke(width, look.arc * width * rise, 0.15), ink));
    } else {
      const scale = look.scale ?? 1;
      const size = { ...eye, w: eye.w * scale, h: eye.h * scale, r: eye.r * scale };
      let points = outline(size, flatTop);
      if (look.lid) points = cut(points, size.h * (0.5 - look.lid), -Math.sign(eye.x) * (look.slope ?? 0));
      holder.add(new Mesh(bead(points), ink));
      if (pupilSize) {
        const dot = new Mesh(new SphereGeometry(pupilSize, 24, 16).scale(1, 1, 0.5), pupil);
        dot.position.set(0, look.lid ? -0.12 : 0, 0.07);
        holder.add(dot);
        face.pupils.push(dot);
      }
    }
    face.eyes.push(holder);
    group.add(holder);
  });
  if (mouth && expression === 'happy') {
    const smile = new Mesh(stroke(0.2, -0.1, 0.11), ink);
    smile.position.y = -0.3;
    group.add(smile);
  }
  return face;
}
