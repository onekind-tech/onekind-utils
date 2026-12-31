'use client';

// Importing this file adds every skin below.
import { builtIn } from './skin.ts';

builtIn('fuzzy', { roughness: 1, sheen: 0.35, fur: { length: 0.1, density: 62 } });

builtIn('velvet', {
  roughness: 1,
  sheen: 1,
  color: 'return deepen(base, 0.72 + 0.35 * fbm(p * 1.5));',
  fur: { length: 0.022, density: 85, cover: 0.75 },
});

// Rows of V-shaped stitches, each a plump strand that tucks under the one above it.
builtIn('knit', {
  roughness: 0.95,
  sheen: 0.5,
  pattern: /* glsl */ `
    vec2 q = uv * vec2(2.9, 3.9);
    float side = abs(fract(q.x) - 0.5);
    float top = 0.0;
    for (int i = -1; i <= 1; i++) {
      float b = fract(q.y) - 0.5 + float(i) - (side - 0.25) * 1.1;
      vec2 s = vec2(side - 0.25 - b * 0.2, b);
      float d = length(s * vec2(4.0, 1.18));
      float ply = 0.5 + 0.5 * sin((s.y * 1.6 - s.x * 5.0) * 15.0);
      top = max(top, sqrt(max(0.0, 1.0 - d * d)) * (0.975 + 0.025 * ply));
    }
    return top;`,
  color: 'return deepen(base, mix(0.0, 1.04, smoothstep(0.1, 0.8, wrap(p, n))) * mix(0.88, 1.05, noise(p * 50.0)));',
  height: 'return wrap(p, n) + 0.02 * noise(p * 45.0);',
  bump: 0.1,
});

// A seam runs a little inside the outline: a groove with a thread that dips in and out of it.
const SEAM = /* glsl */ `
  float front = smoothstep(0.55, 0.85, n.z);
  float groove = front * smoothstep(0.05, 0.0, abs(inward - 0.17));
  float stitch = front * smoothstep(0.026, 0.01, abs(inward - 0.17)) * smoothstep(0.14, 0.2, abs(fract(atan(p.y, p.x) * 9.0) - 0.5));
  vec3 c = cells(p * 24.0 + noise(p * 6.0));
`;
builtIn('leather', {
  roughness: 0.42,
  clearcoat: 0.2,
  color: `${SEAM} return mix(deepen(base, 0.72 + 0.2 * fbm(p * 2.2) + 0.12 * smoothstep(0.0, 0.25, c.y - c.x) - 0.35 * groove), mix(base, vec3(1.0), 0.45), stitch);`,
  height: `${SEAM} return 0.4 * smoothstep(0.0, 0.5, c.y - c.x) + 1.5 * fbm(p * 2.2) - 2.2 * groove + 3.0 * stitch;`,
  bump: 0.016,
});

builtIn('ribbed', {
  roughness: 0.7,
  sheen: 0.4,
  color: 'float r = abs(sin(p.y * 11.5 + 0.25 * noise(p * 1.6))); return deepen(base, mix(0.3, 1.0, smoothstep(0.0, 0.55, r)));',
  height: 'float r = abs(sin(p.y * 11.5 + 0.25 * noise(p * 1.6))); return sqrt(r * r + 0.03) * (2.0 - r);',
  bump: 0.05,
});

builtIn('jelly', {
  roughness: 0.05,
  clearcoat: 0.6,
  color: 'return deepen(base, 0.1) * 0.35;',
  // Light enters up left and gathers down right. Bubbles sit at two depths, so they shift as it turns.
  glow: /* glsl */ `
    float through = smoothstep(-1.1, 1.3, p.x * 0.45 - p.y);
    vec3 lit = deepen(base, 0.45 + 0.6 * through) * (0.36 + 0.56 * through);
    for (int i = 1; i <= 2; i++) {
      vec3 c = cells((p - v * 0.28 * float(i)) * 1.9 + float(i) * 4.0);
      float r = 0.05 + 0.15 * fract(c.z * 5.0);
      float on = step(0.55, c.z);
      lit += mix(base, vec3(1.0), 0.3) * on * (0.45 * smoothstep(0.035, 0.0, abs(c.x - r)) + 0.1 * smoothstep(r, r - 0.03, c.x));
    }
    return lit + mix(base, vec3(1.0), 0.15) * 0.6 * pow(rim, 2.2);`,
  halo: 0.25,
});

builtIn('metal', {
  roughness: 0.3,
  metalness: 1,
  // Brushed outward from the middle, which gives turned metal its fans of light and its fine streaks.
  color: `
    float a = atan(p.y, p.x);
    float front = smoothstep(0.7, 0.98, n.z);
    float fan = pow(0.5 + 0.5 * cos(a * 2.0 - 1.9), 2.0) * front;
    float streak = (noise(vec3(a * 38.0, length(p.xy) * 1.5, 1.0)) - 0.5) * (0.1 + 0.16 * front);
    return mix(base, vec3(1.0), 0.12 + 0.25 * fan) * (0.85 + 0.5 * fan + streak);`,
});

builtIn('chrome', { roughness: 0.1, metalness: 1, clearcoat: 1, color: 'return mix(base, vec3(1.0), 0.18) * 1.1;' });

builtIn('glow', {
  roughness: 0.2,
  clearcoat: 0.6,
  color: 'return deepen(base, 0.1) * 0.3;',
  glow: 'float edge = pow(rim, 1.6); return deepen(base, 0.4) * (0.32 + 0.3 * smoothstep(1.2, -1.2, p.y)) + mix(base, vec3(1.0), 0.4 * edge) * 1.9 * edge;',
  halo: 1,
});

builtIn('ceramic', {
  roughness: 0.34,
  clearcoat: 0.7,
  color: `
    vec3 big = cells(p * 7.0);
    vec3 fine = cells(p * 19.0);
    float spots = max(smoothstep(0.04, 0.0, big.x - 0.17 * big.z * big.z), 0.7 * smoothstep(0.05, 0.0, fine.x - 0.2 * fine.z * fine.z));
    return mix(mix(base, vec3(1.0), 0.18) * (0.88 + 0.2 * fbm(p * 2.0)), base * base * 0.25, spots * 0.8);`,
  height: 'return fbm(p * 2.4);',
  bump: 0.03,
});

builtIn('terrazzo', {
  roughness: 0.38,
  clearcoat: 0.45,
  color: `
    vec3 field = mix(base, vec3(0.92, 0.89, 0.85), 0.72) * (0.9 + 0.16 * fbm(p * 6.0));
    vec3 q = p + 0.05 * vec3(noise(p * 9.0), noise(p * 9.0 + 5.0), noise(p * 9.0 + 9.0));
    for (int i = 0; i < 2; i++) {
      vec3 c = cells(q * (i == 0 ? 10.0 : 4.6) + float(i) * 3.0);
      float k = fract(c.z * 7.3);
      vec3 chip = k < 0.3 ? accent : k < 0.6 ? base : k < 0.8 ? base * base * 0.4 : vec3(0.97);
      field = mix(field, chip * (0.85 + 0.3 * noise(p * 14.0)), smoothstep(0.02, 0.0, c.x - 0.12 - 0.26 * c.z) * step(0.35, c.z));
    }
    return field;`,
});

builtIn('marble', {
  roughness: 0.16,
  clearcoat: 1,
  color: `
    vec3 q = p + 0.9 * vec3(fbm(p * 1.3), fbm(p * 1.3 + 4.0), fbm(p * 1.3 + 8.0));
    float a = abs(noise(q * 1.7) - 0.5);
    float b = abs(noise(q * 4.2 + 3.0) - 0.5);
    float cloud = fbm(q * 1.6 + 2.0);
    vec3 stone = deepen(base, 0.45 + 0.6 * smoothstep(0.3, 0.7, cloud));
    float vein = max(smoothstep(0.022, 0.0, a), 0.5 * smoothstep(0.03, 0.0, b) * smoothstep(0.45, 0.6, cloud));
    return mix(stone + 0.12 * accent * smoothstep(0.16, 0.0, a), accent, vein);`,
});

builtIn('stone', {
  roughness: 1,
  color: 'vec3 c = cells(p * 5.5 + noise(p * 12.0) * 0.4); float pit = smoothstep(0.05, -0.03, c.x - 0.3 * c.z * c.z); return mix(base, vec3(dot(base, vec3(0.33))), 0.4) * (0.55 + 0.6 * fbm(p * 4.0)) * mix(0.72, 1.15, noise(p * 40.0 + 3.0)) * (1.0 - 0.6 * pit);',
  height: 'vec3 c = cells(p * 5.5 + noise(p * 12.0) * 0.4); float pit = smoothstep(0.1, -0.08, c.x - 0.3 * c.z * c.z); return 1.7 * fbm(p * 4.0) + 0.14 * noise(p * 32.0) - 0.6 * pit;',
  bump: 0.05,
});

// Growth rings of a trunk that runs from side to side, cut a little off its middle.
const GRAIN = /* glsl */ `
  float ring = (length(vec2(p.y + 0.75 + 0.2 * noise(p * vec3(0.7, 0.9, 0.9)), p.z * 0.5 + 0.2 + 0.16 * p.x)) + 0.02 * noise(p * vec3(1.5, 14.0, 14.0))) * 8.0;
  float band = fract(ring);
  float late = pow(1.0 - abs(2.0 * band - 1.0), 2.5);
  float fibre = noise(p * vec3(2.2, 48.0, 48.0));
`;
builtIn('wood', {
  roughness: 0.48,
  clearcoat: 0.3,
  color: `${GRAIN} return deepen(base, 1.03 - 0.62 * late * (0.5 + 0.5 * noise(p * 2.0)) - 0.35 * fibre * fibre) * (0.94 + 0.12 * fbm(p * 1.5));`,
  height: `${GRAIN} return fibre;`,
  bump: 0.0025,
});

builtIn('holographic', {
  roughness: 0.22,
  metalness: 0.3,
  clearcoat: 1,
  iridescence: 0.5,
  color: `
    float t = 0.3 * p.x - 0.22 * p.y + 0.45 * fbm(p * 0.8) + 0.4 * n.x - 0.3 * n.y;
    vec3 hue = 0.66 + 0.34 * cos(6.2831 * (t * 1.5 + vec3(0.0, 0.33, 0.67)));
    return mix(mix(base, vec3(0.95), 0.8), hue, 0.75);`,
  glow: 'return base * 0.12;',
});
