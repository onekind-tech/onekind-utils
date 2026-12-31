// Turns a distance function into a smooth mesh (surface nets). Negative is inside.
import { BufferAttribute, BufferGeometry } from 'three';

export type Sdf = (x: number, y: number, z: number) => number;
export type Vec3 = [x: number, y: number, z: number];

const STEP = 1e-3;

/** How far forward the surface reaches at a point. */
export function frontOf(sdf: Sdf, x: number, y: number): number {
  let z = 1;
  for (let i = 0; i < 40; i++) z -= sdf(x, y, z) * 0.8;
  return z;
}

/** `cell` is the size of the smallest detail kept. `inward`, when given, is stored with each vertex. */
export function meshOf(sdf: Sdf, reach: Vec3, cell = 0.045, inward?: (x: number, y: number) => number): BufferGeometry {
  const [nx, ny, nz] = reach.map((r) => Math.ceil((2 * r) / cell) + 1) as Vec3;
  const strides = [1, nx, nx * ny] as const;
  const values = new Float32Array(nx * ny * nz);
  // Depth changes fastest, so that a body with a flat outline can work it out once for each column.
  for (let j = 0; j < ny; j++)
    for (let h = 0; h < nx; h++)
      for (let k = 0, at = h + j * nx; k < nz; k++, at += strides[2])
        values[at] = sdf(h * cell - reach[0], j * cell - reach[1], k * cell - reach[2]);

  const positions: number[] = [];
  const normals: number[] = [];
  const shade: number[] = [];
  const inset: number[] = [];
  const indices: number[] = [];
  const vertexOf = new Int32Array(values.length).fill(-1);

  for (let k = 0; k < nz - 1; k++)
    for (let j = 0; j < ny - 1; j++)
      for (let h = 0; h < nx - 1; h++) {
        const at = h + j * strides[1] + k * strides[2];
        let x = 0;
        let y = 0;
        let z = 0;
        let crossings = 0;
        for (let corner = 0; corner < 8; corner++)
          for (let axis = 0; axis < 3; axis++) {
            if (corner & (1 << axis)) continue;
            const from = [corner & 1, (corner >> 1) & 1, corner >> 2] as Vec3;
            const start = at + from[0] + from[1] * strides[1] + from[2] * strides[2];
            const a = values[start]!;
            const b = values[start + strides[axis]!]!;
            if (a < 0 === b < 0) continue;
            from[axis]! += a / (a - b);
            x += from[0];
            y += from[1];
            z += from[2];
            crossings++;
          }
        if (!crossings) continue;
        vertexOf[at] = positions.length / 3;
        x = (h + x / crossings) * cell - reach[0];
        y = (j + y / crossings) * cell - reach[1];
        z = (k + z / crossings) * cell - reach[2];
        // Pull the vertex onto the true surface, then read the normal there.
        let gx = 0;
        let gy = 0;
        let gz = 0;
        for (let pass = 0; pass < 3; pass++) {
          gx = (sdf(x + STEP, y, z) - sdf(x - STEP, y, z)) / (2 * STEP);
          gy = (sdf(x, y + STEP, z) - sdf(x, y - STEP, z)) / (2 * STEP);
          gz = (sdf(x, y, z + STEP) - sdf(x, y, z - STEP)) / (2 * STEP);
          if (pass === 2) break;
          const push = Math.max(-cell, Math.min(cell, sdf(x, y, z))) / Math.max(0.25, gx * gx + gy * gy + gz * gz);
          x -= gx * push;
          y -= gy * push;
          z -= gz * push;
        }
        const length = Math.sqrt(gx * gx + gy * gy + gz * gz) || 1;
        positions.push(x, y, z);
        normals.push(gx / length, gy / length, gz / length);
        // How closed in the spot is: near surfaces in front of it leave less room than an open one would.
        let closed = 0;
        for (let i = 1; i <= 5; i++) {
          const far = (i * 0.09) / length;
          closed += Math.max(0, i * 0.09 - sdf(x + gx * far, y + gy * far, z + gz * far)) / (i * 0.09) / 5;
        }
        shade.push(Math.min(1, closed * 1.5));
        if (inward) inset.push(inward(x, y));
      }

  for (let k = 1; k < nz - 1; k++)
    for (let j = 1; j < ny - 1; j++)
      for (let h = 1; h < nx - 1; h++) {
        const at = h + j * strides[1] + k * strides[2];
        const inside = values[at]! < 0;
        for (let axis = 0; axis < 3; axis++) {
          if (inside === values[at + strides[axis]!]! < 0) continue;
          const u = strides[(axis + 1) % 3]!;
          const v = strides[(axis + 2) % 3]!;
          const a = vertexOf[at - u - v]!;
          const b = vertexOf[at - v]!;
          const c = vertexOf[at]!;
          const d = vertexOf[at - u]!;
          if (inside) indices.push(a, b, c, a, c, d);
          else indices.push(a, c, b, a, d, c);
        }
      }

  const geometry = new BufferGeometry();
  geometry.setAttribute('position', new BufferAttribute(new Float32Array(positions), 3));
  geometry.setAttribute('normal', new BufferAttribute(new Float32Array(normals), 3));
  geometry.setAttribute('shade', new BufferAttribute(new Float32Array(shade), 1));
  if (inward) geometry.setAttribute('inward', new BufferAttribute(new Float32Array(inset), 1));
  geometry.setIndex(indices);
  return geometry;
}
