// Materials. A skin is a few physical numbers plus small pieces of GLSL, drawn from the position on the body, so there are no images to load.
import { Color, MeshPhysicalMaterial, type WebGLProgramParametersWithUniforms } from 'three';

export type SkinName =
  | 'clay'
  | 'fuzzy'
  | 'velvet'
  | 'knit'
  | 'leather'
  | 'ribbed'
  | 'jelly'
  | 'metal'
  | 'chrome'
  | 'glow'
  | 'ceramic'
  | 'terrazzo'
  | 'marble'
  | 'stone'
  | 'wood'
  | 'holographic'
  | (string & {});

/**
 * Each GLSL field is the body of a function. All of them can read `p` (position, about -1.5 to 1.5), `n` (normal), and
 * the helpers `noise(vec3)`, `fbm(vec3)` (0 to 1), `cells(vec3)` (distance to the nearest and second nearest cell
 * centre, then a random number for the cell), `wrap(p, n)` (the pattern, wrapped around the body) and
 * `deepen(vec3 color, float light)` (a darker colour that stays rich). `color` and `height` can also read `inward`, how
 * far the point is inside the outline of the body, seen from the front.
 */
export type Skin = {
  roughness: number;
  metalness?: number;
  clearcoat?: number;
  sheen?: number;
  iridescence?: number;
  /** Returns a `float` for a point `uv` on a flat sheet, which `wrap(p, n)` then lays over the body without stretching. */
  pattern?: string;
  /** Returns a `vec3`. Can also read `base` and `accent`. */
  color?: string;
  /** Returns a `float`, the height of the surface. */
  height?: string;
  /** How strongly the height shows. */
  bump?: number;
  /** Returns the `vec3` of light given off. Can also read `base` and `rim`, which is 0 facing the viewer and 1 at the edge, and `v`, the direction to the viewer. */
  glow?: string;
  /** Size of the halo around the character, from 0 to 1. */
  halo?: number;
  /** Hairs of some length, so many per unit. `cover` is how much of the surface they hide, from 0 to 1. */
  fur?: { length: number; density: number; cover?: number };
};

const skins = new Map<string, Skin>();
const versions = new Map<string, number>();
const trusted = new Set<string>();
const refused = new Map<string, number>();
const missing = new Set<string>();
const watchers = new Set<() => void>();

function add(name: string, skin: Skin) {
  skins.set(name, skin);
  versions.set(name, (versions.get(name) ?? 0) + 1);
  for (const watcher of watchers) watcher();
}
/** Adds a skin, or replaces one. Characters that use the name are drawn again with it. */
export function registerSkin(name: SkinName, skin: Skin): void {
  trusted.delete(name);
  add(name, skin);
}
/** For the skins of this package, whose GLSL needs no checking. */
export function builtIn(name: SkinName, skin: Skin): void {
  trusted.add(name);
  add(name, skin);
}
export const skinNames = (): string[] => [...skins.keys()];
/** Calls `watcher` whenever a skin is added or replaced. Returns how to stop. */
export function watchSkins(watcher: () => void): () => void {
  watchers.add(watcher);
  return () => watchers.delete(watcher);
}

builtIn('clay', {
  roughness: 0.62,
  clearcoat: 0.12,
  sheen: 0.25,
  color: 'return deepen(base, 0.88 + 0.2 * fbm(p * 3.0));',
  height: 'return fbm(p * 2.6) + 0.045 * noise(p * 30.0);',
  bump: 0.03,
});

export const skinOf = (name: SkinName): Skin => skins.get(name) ?? skins.get('clay')!;

const HELPERS = /* glsl */ `
float hash1(vec3 p) {
  p = fract(p * 0.3183099 + vec3(0.71, 0.113, 0.419));
  p *= 17.0;
  return fract(p.x * p.y * p.z * (p.x + p.y + p.z));
}
vec3 hash3(vec3 p) {
  return vec3(hash1(p), hash1(p + 19.7), hash1(p + 47.3));
}
float noise(vec3 p) {
  vec3 i = floor(p);
  vec3 f = fract(p);
  f = f * f * (3.0 - 2.0 * f);
  return mix(
    mix(mix(hash1(i), hash1(i + vec3(1, 0, 0)), f.x), mix(hash1(i + vec3(0, 1, 0)), hash1(i + vec3(1, 1, 0)), f.x), f.y),
    mix(mix(hash1(i + vec3(0, 0, 1)), hash1(i + vec3(1, 0, 1)), f.x), mix(hash1(i + vec3(0, 1, 1)), hash1(i + vec3(1, 1, 1)), f.x), f.y),
    f.z);
}
float fbm(vec3 p) {
  return noise(p) * 0.53 + noise(p * 2.03 + 7.1) * 0.27 + noise(p * 4.1 + 3.7) * 0.13 + noise(p * 8.2 + 1.3) * 0.07;
}
vec3 cells(vec3 p) {
  vec3 i = floor(p);
  vec3 f = fract(p);
  vec3 best = vec3(9.0, 9.0, 0.0);
  for (int x = -1; x <= 1; x++) for (int y = -1; y <= 1; y++) for (int z = -1; z <= 1; z++) {
    vec3 g = vec3(x, y, z);
    float d = length(g + hash3(i + g) - f);
    if (d < best.x) best = vec3(d, best.x, hash1(i + g + 5.5));
    else if (d < best.y) best.y = d;
  }
  return best;
}
vec3 deepen(vec3 color, float light) {
  return light > 1.0 ? color * light : mix(color * mix(color, vec3(max(color.r, max(color.g, color.b))), 0.35) * 0.4, color, light);
}
`;

const functionsOf = (skin: Skin) => /* glsl */ `
float pattern(vec2 uv) { ${skin.pattern ?? 'return 0.0;'} }
float wrap(vec3 p, vec3 n) {
  vec3 w = pow(abs(n), vec3(10.0));
  w /= w.x + w.y + w.z;
  float sum = 0.0;
  if (w.z > 0.01) sum += w.z * pattern(p.xy);
  if (w.x > 0.01) sum += w.x * pattern(p.zy);
  if (w.y > 0.01) sum += w.y * pattern(p.xz);
  return sum;
}
vec3 skinColor(vec3 p, vec3 n, float inward, vec3 base, vec3 accent) { ${skin.color ?? 'return base;'} }
float skinHeight(vec3 p, vec3 n, float inward) { ${skin.height ?? 'return 0.0;'} }
vec3 skinGlow(vec3 p, vec3 n, vec3 v, vec3 base, float rim) { ${skin.glow ?? 'return vec3(0.0);'} }
`;

/**
 * The name of the skin to draw with: the one asked for, or clay when it does not exist or its GLSL does not compile.
 * Says why once, in the console.
 */
export function usable(gl: WebGL2RenderingContext, name: SkinName): string {
  const skin = skins.get(name);
  if (!skin) {
    if (!missing.has(name)) {
      missing.add(name);
      console.warn(
        `@onekind/bloop: there is no skin called "${name}", so clay is used. Import "@onekind/bloop/skins", or add your own with registerSkin().`,
      );
    }
    return 'clay';
  }
  if (trusted.has(name)) return name;
  if (refused.get(name) === versions.get(name)) return 'clay';
  const shader = gl.createShader(gl.FRAGMENT_SHADER);
  if (!shader) return name;
  gl.shaderSource(
    shader,
    `#version 300 es
    precision highp float;
    ${HELPERS}
    ${functionsOf(skin)}
    out vec4 result;
    void main() {
      vec3 p = vec3(0.5);
      result = vec4(skinColor(p, p, 0.0, p, p) + skinGlow(p, p, p, p, 0.5), skinHeight(p, p, 0.0));
    }`,
  );
  gl.compileShader(shader);
  const fine = gl.getShaderParameter(shader, gl.COMPILE_STATUS) as boolean;
  if (fine) trusted.add(name);
  else if (!gl.isContextLost()) {
    refused.set(name, versions.get(name)!);
    console.error(`@onekind/bloop: the skin "${name}" does not compile, so clay is used.\n${gl.getShaderInfoLog(shader)}`);
  }
  gl.deleteShader(shader);
  return fine || gl.isContextLost() ? name : 'clay';
}

/** Where the skins hook into three's own shader, and the names they read there. A test checks them against three. */
export const ANCHORS = {
  vertex: ['#include <common>', '#include <begin_vertex>'],
  fragment: [
    '#include <common>',
    '#include <color_fragment>',
    '#include <normal_fragment_maps>',
    '#include <emissivemap_fragment>',
    '#include <aomap_fragment>',
  ],
  names: ['diffuseColor', 'totalEmissiveRadiance', 'reflectedLight', 'vViewPosition', 'uniform vec3 diffuse;'],
};
let warned = false;
function after(source: string, anchor: string, addition: string): string {
  if (!source.includes(anchor) && !warned) {
    warned = true;
    console.warn('@onekind/bloop: this version of three is not supported, so skins may be drawn plain.');
  }
  return source.replace(anchor, `${anchor}\n${addition}`);
}

type Options = {
  /** Which layer of fur this is, when it is one. */
  fur?: { length: number; layers: number };
  /** Whether fur will cover this surface, which then only shows between the hairs. */
  covered?: boolean;
};
export type SkinMaterial = MeshPhysicalMaterial & {
  userData: { accent: { value: Color }; density: { value: number } };
};

/** `name` must be a skin that exists: see `usable`. */
export function materialOf(name: string, color: Color, accent: Color, { fur, covered = false }: Options = {}): SkinMaterial {
  const skin = skinOf(name);
  const thick = (skin.fur?.cover ?? 1) > 0.8;
  const material = new MeshPhysicalMaterial({
    color,
    roughness: skin.roughness,
    metalness: skin.metalness ?? 0,
    clearcoat: fur ? 0 : (skin.clearcoat ?? 0),
    clearcoatRoughness: 0.18,
    sheen: skin.sheen ?? 0,
    sheenRoughness: 0.45,
    sheenColor: color.clone().lerp(new Color('#fff'), 0.4),
    iridescence: skin.iridescence ?? 0,
    iridescenceIOR: 1.6,
  }) as SkinMaterial;
  // three 0.187 gave the thickness of the film two new names, and warns about the old one.
  const film = 'iridescenceThicknessMinimum' in material ? { iridescenceThicknessMinimum: 200, iridescenceThicknessMaximum: 480 } : { iridescenceThicknessRange: [200, 480] };
  Object.assign(material, film);
  const uniforms = {
    uAccent: { value: accent.clone() },
    uBump: { value: fur ? 0 : (skin.bump ?? 0) },
    uFur: { value: fur?.length ?? 0 },
    uDensity: { value: skin.fur?.density ?? 1 },
    uLayers: { value: fur?.layers ?? 1 },
  };
  material.userData = { accent: uniforms.uAccent, density: uniforms.uDensity };
  const shared = /* glsl */ `
    varying vec3 vSpot;
    varying vec3 vFacing;
    varying float vShade;
    varying float vInward;
    ${fur ? 'varying float vLayer;' : ''}`;
  material.onBeforeCompile = (shader: WebGLProgramParametersWithUniforms) => {
    Object.assign(shader.uniforms, uniforms);
    let vertex = after(
      shader.vertexShader,
      ANCHORS.vertex[0]!,
      `${shared}
      attribute float shade;
      attribute float inward;
      ${fur ? `attribute float grow; uniform float uFur; uniform float uLayers; ${HELPERS}` : ''}`,
    );
    vertex = after(
      vertex,
      ANCHORS.vertex[1]!,
      `vSpot = position;
      vFacing = normal;
      vShade = shade;
      vInward = inward;
      ${
        fur
          ? `vLayer = float(gl_InstanceID + 1) / uLayers;
      vec3 comb = vec3(noise(position * 3.1), noise(position * 3.1 + 9.0), noise(position * 3.1 + 21.0)) - 0.5;
      comb.y -= 0.22;
      transformed += (normal + comb * vLayer * 0.9) * uFur * vLayer * grow;`
          : ''
      }`,
    );
    shader.vertexShader = vertex;

    let fragment = after(
      shader.fragmentShader,
      ANCHORS.fragment[0]!,
      `${shared}
      uniform vec3 uAccent;
      uniform float uBump;
      uniform float uDensity;
      uniform mat3 normalMatrix;
      uniform mat4 modelViewMatrix;
      ${HELPERS}
      ${functionsOf(skin)}`,
    );
    fragment = after(
      fragment,
      ANCHORS.fragment[1]!,
      fur
        ? `float strand = noise(vSpot * uDensity);
      if (strand < mix(${(0.72 - 0.5 * (skin.fur?.cover ?? 1)).toFixed(2)}, 0.84, vLayer)) discard;
      diffuseColor.rgb = skinColor(vSpot, normalize(vFacing), vInward, diffuseColor.rgb, uAccent);
      ${thick ? 'diffuseColor.rgb = deepen(diffuseColor.rgb, mix(0.1, 1.08, pow(vLayer, 0.8)) * mix(0.78, 1.12, noise(vSpot * uDensity * 0.45 + 3.0)));' : ''}`
        : `diffuseColor.rgb = skinColor(vSpot, normalize(vFacing), vInward, diffuseColor.rgb, uAccent);
      ${covered && thick ? 'diffuseColor.rgb = deepen(diffuseColor.rgb, 0.25);' : ''}`,
    );
    fragment = after(
      fragment,
      ANCHORS.fragment[2]!,
      `if (uBump > 0.0) {
        // Fades out as the detail gets smaller than a pixel, and then costs nothing.
        float blur = length(fwidth(vSpot));
        float sharp = clamp(1.25 - blur * 12.0, 0.0, 1.0);
        if (sharp > 0.0) {
          float e = max(0.004, blur * 0.5);
          vec3 facing = normalize(vFacing);
          float here = skinHeight(vSpot, facing, vInward);
          vec3 slope = vec3(
            skinHeight(vSpot + vec3(e, 0.0, 0.0), facing, vInward),
            skinHeight(vSpot + vec3(0.0, e, 0.0), facing, vInward),
            skinHeight(vSpot + vec3(0.0, 0.0, e), facing, vInward)) - here;
          slope = slope / e * uBump * sharp;
          slope -= dot(slope, facing) * facing;
          normal = normalize(normalMatrix * normalize(facing - slope));
        }
      }`,
    );
    if (!fur && skin.glow)
      fragment = after(
        fragment,
        ANCHORS.fragment[3]!,
        `vec3 toViewer = normalize(vViewPosition);
        totalEmissiveRadiance += skinGlow(vSpot, normalize(vFacing), normalize(toViewer * mat3(modelViewMatrix)), diffuse, 1.0 - clamp(dot(normal, toViewer), 0.0, 1.0));`,
      );
    shader.fragmentShader = after(
      fragment,
      ANCHORS.fragment[4]!,
      `// Corners lose light but keep their colour, as if some still bounced around inside.
      vec3 bounce = mix(vec3(1.0), diffuseColor.rgb * 0.55, vShade);
      reflectedLight.indirectDiffuse *= bounce;
      reflectedLight.directDiffuse *= mix(vec3(1.0), bounce, 0.6);
      reflectedLight.indirectSpecular *= 1.0 - 0.85 * vShade;
      reflectedLight.directSpecular *= 1.0 - 0.6 * vShade;`,
    );
  };
  const key = `${name}:${versions.get(name) ?? 0}:${fur ? 'fur' : covered ? 'covered' : 'body'}`;
  material.customProgramCacheKey = () => key;
  return material;
}
