import * as THREE from 'three';
import type { PaintSpec } from './materials';

export type WrapStyle = 'none' | 'stripes' | 'side' | 'fade';
export type ExhaustExit = 'rear' | 'side' | 'stack';
export type LightColor = 'halogen' | 'white' | 'yellow';

/** Everything visual about one car. Stored in the save; drawn by car-rig. */
export interface Livery {
  paint: PaintSpec;
  /** Lower-body colour, or null for one colour. */
  twoTone: string | null;
  wrap: WrapStyle;
  wrapColor: string;
  sponsors: boolean;
  number: number | null;
  numberColor: string;
  rimColor: string;
  /** 0 = clear .. 3 = limo. */
  tint: number;
  lightColor: LightColor;
  /** Extra lowering on coilovers, mm (negative). */
  rideMm: number;
  /** Negative camber, degrees. */
  camberDeg: number;
  exhaustExit: ExhaustExit;
}

export function defaultLivery(paint: PaintSpec): Livery {
  return {
    paint: { ...paint },
    twoTone: null,
    wrap: 'none',
    wrapColor: '#121316',
    sponsors: false,
    number: null,
    numberColor: '#121316',
    rimColor: '#c9cdd2',
    tint: 1,
    lightColor: 'halogen',
    rideMm: 0,
    camberDeg: 0,
    exhaustExit: 'rear',
  };
}

export const LIGHT_HEX: Record<LightColor, number> = { halogen: 0xfff4e2, white: 0xeef4ff, yellow: 0xffd77a };
export const TINT_OPACITY = [0.45, 0.72, 0.84, 0.93];

/** Fictional sponsors only. No real shops, brands or teams. */
const SPONSORS = ['USOKWERKS', 'KALYE DIESEL LAB', 'TURBO TAMBAYAN', 'BIGAT MOTORSPORT'];

/**
 * Door decal sheet: race number roundel on the front door, fictional sponsor stickers behind it.
 * Laid out left (rear of car) to right (front of car); the shader mirrors it on the far side.
 */
export function decalTexture(l: Livery, old?: THREE.CanvasTexture): THREE.CanvasTexture {
  const c = (old?.image as HTMLCanvasElement | undefined) ?? document.createElement('canvas');
  c.width = 1024;
  c.height = 320;
  const g = c.getContext('2d')!;
  g.clearRect(0, 0, c.width, c.height);
  const ink = l.numberColor;
  const paper = isDark(ink) ? '#f2f2f2' : '#121316';
  if (l.sponsors) {
    g.font = '700 44px "Barlow Condensed", system-ui, sans-serif';
    g.textBaseline = 'middle';
    const stickers = [
      { t: SPONSORS[0]!, x: 40, y: 220, w: 300 },
      { t: SPONSORS[1]!, x: 360, y: 250, w: 300 },
      { t: SPONSORS[2]!, x: 40, y: 280, w: 260 },
    ];
    for (const s of stickers) {
      g.fillStyle = paper;
      g.fillRect(s.x, s.y - 26, s.w, 52);
      g.fillStyle = ink;
      g.fillText(s.t, s.x + 14, s.y + 2, s.w - 28);
    }
    g.font = '700 34px "Barlow Condensed", system-ui, sans-serif';
    g.fillStyle = paper;
    g.fillText(SPONSORS[3]!, 700, 290, 300);
  }
  if (l.number !== null) {
    const cx = 840;
    const cy = 120;
    g.fillStyle = paper;
    g.beginPath();
    g.arc(cx, cy, 104, 0, Math.PI * 2);
    g.fill();
    g.fillStyle = ink;
    g.font = '700 150px "Barlow Condensed", system-ui, sans-serif';
    g.textAlign = 'center';
    g.textBaseline = 'middle';
    g.fillText(String(l.number), cx, cy + 8, 180);
    g.textAlign = 'start';
  }
  const tex = old ?? new THREE.CanvasTexture(c);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.anisotropy = 4;
  tex.needsUpdate = true;
  return tex;
}

function isDark(hex: string): boolean {
  const c = new THREE.Color(hex);
  return c.r * 0.3 + c.g * 0.59 + c.b * 0.11 < 0.25;
}

const WRAP_ID: Record<WrapStyle, number> = { none: 0, stripes: 1, side: 2, fade: 3 };

/** Shared uniforms for every paint material on one car. */
export function liveryUniforms() {
  return {
    uCarInv: { value: new THREE.Matrix4() },
    uLower: { value: new THREE.Color() },
    uTwoTone: { value: 0 },
    uSplitY: { value: 0.8 },
    uWrap: { value: 0 },
    uWrapColor: { value: new THREE.Color() },
    uBounds: { value: new THREE.Vector4(-2.3, 2.3, 0, 1.8) },
    uDecal: { value: null as THREE.Texture | null },
    uDecalOn: { value: 0 },
    uDecalRect: { value: new THREE.Vector4(-0.9, 0.95, 0.52, 1.08) },
    /** on, rear edge x, lowest y, half width */
    uHood: { value: new THREE.Vector4(0, 0.9, 0.9, 0.74) },
  };
}
export type LiveryUniforms = ReturnType<typeof liveryUniforms>;

export function setLiveryUniforms(u: LiveryUniforms, l: Livery) {
  u.uTwoTone.value = l.twoTone ? 1 : 0;
  if (l.twoTone) u.uLower.value.set(l.twoTone);
  u.uWrap.value = WRAP_ID[l.wrap];
  u.uWrapColor.value.set(l.wrapColor);
  u.uDecalOn.value = l.sponsors || l.number !== null ? 1 : 0;
}

/**
 * Two-tone, wraps and door decals drawn in the paint shader from car-local coordinates,
 * so nothing is a separate mesh that could float or clip.
 */
export function patchPaint(mat: THREE.MeshPhysicalMaterial, u: LiveryUniforms) {
  mat.onBeforeCompile = (shader) => {
    Object.assign(shader.uniforms, u);
    shader.vertexShader = shader.vertexShader
      .replace('#include <common>', '#include <common>\nuniform mat4 uCarInv;\nvarying vec3 vCarPos;\nvarying vec3 vCarNrm;')
      .replace('#include <worldpos_vertex>', `#include <worldpos_vertex>
        vCarPos = (uCarInv * modelMatrix * vec4(transformed, 1.0)).xyz;
        vCarNrm = normalize(mat3(uCarInv * modelMatrix) * objectNormal);`);
    shader.fragmentShader = shader.fragmentShader
      .replace('#include <common>', `#include <common>
        varying vec3 vCarPos;
        varying vec3 vCarNrm;
        uniform vec3 uLower; uniform float uTwoTone; uniform float uSplitY;
        uniform float uWrap; uniform vec3 uWrapColor; uniform vec4 uBounds;
        uniform sampler2D uDecal; uniform float uDecalOn; uniform vec4 uDecalRect;
        uniform vec4 uHood;
        float gHood = 0.0;`)
      .replace('#include <color_fragment>', `#include <color_fragment>
        {
          vec3 base = diffuseColor.rgb;
          vec3 p = vCarPos; vec3 n = normalize(vCarNrm);
          float aa = 0.004;
          if (uTwoTone > 0.5) {
            float lower = 1.0 - smoothstep(uSplitY - aa, uSplitY + aa, p.y);
            base = mix(base, uLower, lower);
            // Thin pinstripe on the colour break.
            float pin = 1.0 - smoothstep(0.004, 0.008, abs(p.y - uSplitY - 0.012));
            base = mix(base, vec3(0.75), pin * step(0.4, abs(n.z)));
          }
          float len = uBounds.y - uBounds.x;
          float fx = clamp((p.x - uBounds.x) / len, 0.0, 1.0);
          if (uWrap > 0.5 && uWrap < 1.5) {
            // Twin stripes over hood, roof and tailgate.
            float az = abs(p.z);
            float s = smoothstep(0.09, 0.09 + aa, az) * (1.0 - smoothstep(0.3, 0.3 + aa, az));
            float gap = 1.0 - (smoothstep(0.185, 0.185 + aa, az) * (1.0 - smoothstep(0.205, 0.205 + aa, az)));
            base = mix(base, uWrapColor, s * gap * step(abs(n.z), 0.75));
          } else if (uWrap > 1.5 && uWrap < 2.5) {
            // Side sweep: a band that rises toward the rear.
            float h = uBounds.w;
            float c = h * (0.42 + 0.16 * (1.0 - fx));
            float band = smoothstep(c - 0.06 - aa, c - 0.06, p.y) * (1.0 - smoothstep(c + 0.06, c + 0.06 + aa, p.y));
            float cut = smoothstep(0.86, 0.86 + 0.003, fx + (p.y / h) * 0.12);
            base = mix(base, uWrapColor, band * (1.0 - cut) * step(0.45, abs(n.z)));
          } else if (uWrap > 2.5) {
            // Halftone fade: solid at the rear, dots shrinking toward the front.
            vec2 q = abs(n.y) > 0.6 ? p.xz : (abs(n.z) > abs(n.x) ? p.xy : p.zy);
            vec2 cell = fract(q / 0.045) - 0.5;
            float r = clamp((0.75 - fx) * 1.1, 0.0, 0.75);
            float dot = 1.0 - smoothstep(r - 0.04, r, length(cell));
            base = mix(base, uWrapColor, dot);
          }
          if (uDecalOn > 0.5 && abs(n.z) > 0.55) {
            float u = (p.x - uDecalRect.x) / (uDecalRect.y - uDecalRect.x);
            float v = (p.y - uDecalRect.z) / (uDecalRect.w - uDecalRect.z);
            if (n.z < 0.0) u = 1.0 - u;
            if (u > 0.0 && u < 1.0 && v > 0.0 && v < 1.0) {
              vec4 d = texture2D(uDecal, vec2(u, v));
              base = mix(base, d.rgb, d.a);
            }
          }
          // Carbon hood: 2x2 twill weave, ~1 cm tows, under the clearcoat.
          if (uHood.x > 0.5 && p.x > uHood.y && p.y > uHood.z && abs(p.z) < uHood.w && n.y > 0.35) {
            vec2 q = vec2(p.x + p.z, p.x - p.z) * 70.0;
            vec2 cell = floor(q);
            vec2 f = fract(q);
            float twill = mod(cell.x + floor(cell.y * 0.5), 2.0);
            float tow = twill > 0.5 ? f.x : f.y;
            float sheen = 0.5 + 0.5 * sin(tow * 3.14159);
            base = mix(vec3(0.012), vec3(0.05, 0.05, 0.055), sheen);
            gHood = 1.0;
          }
          diffuseColor.rgb = base;
        }`)
      .replace('#include <metalnessmap_fragment>', `#include <metalnessmap_fragment>
        if (gHood > 0.5) metalnessFactor = 0.15;`)
      .replace('#include <roughnessmap_fragment>', `#include <roughnessmap_fragment>
        if (gHood > 0.5) roughnessFactor = 0.3;`);
  };
  mat.customProgramCacheKey = () => 'livery-paint';
}
