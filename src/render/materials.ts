import * as THREE from 'three';

/** Paint finish options (Phase 3 garage exposes these). */
export interface PaintSpec {
  color: string;
  finish: 'gloss' | 'metallic' | 'pearl' | 'matte';
}

let flakeTex: THREE.CanvasTexture | null = null;
/** Fine random normal map: metallic flake under the clearcoat. */
function flakeNormal(): THREE.CanvasTexture {
  if (flakeTex) return flakeTex;
  const c = document.createElement('canvas');
  c.width = c.height = 256;
  const g = c.getContext('2d')!;
  const img = g.createImageData(256, 256);
  let s = 12345;
  const r = () => ((s = (s * 16807) % 2147483647) / 2147483647);
  for (let i = 0; i < img.data.length; i += 4) {
    const x = (r() - 0.5) * 0.9;
    const y = (r() - 0.5) * 0.9;
    img.data[i] = 128 + x * 127;
    img.data[i + 1] = 128 + y * 127;
    img.data[i + 2] = 255;
    img.data[i + 3] = 255;
  }
  g.putImageData(img, 0, 0);
  flakeTex = new THREE.CanvasTexture(c);
  flakeTex.wrapS = flakeTex.wrapT = THREE.RepeatWrapping;
  flakeTex.repeat.set(24, 24);
  return flakeTex;
}

export function paintMaterial(p: PaintSpec): THREE.MeshPhysicalMaterial {
  const m = new THREE.MeshPhysicalMaterial({ name: 'paint' });
  setPaint(m, p);
  return m;
}

/** Apply a colour and finish to an existing paint material (garage changes, no new material). */
export function setPaint(m: THREE.MeshPhysicalMaterial, p: PaintSpec) {
  const hadMap = !!m.normalMap;
  const hadIri = m.iridescence > 0;
  const hadSheen = m.sheen > 0;
  m.color.set(p.color);
  m.clearcoat = 1;
  m.clearcoatRoughness = 0.03;
  m.envMapIntensity = 1.1;
  m.iridescence = 0;
  m.sheen = 0;
  m.normalMap = null;
  switch (p.finish) {
    case 'metallic':
      Object.assign(m, { metalness: 0.7, roughness: 0.38, normalMap: flakeNormal() });
      m.normalScale.set(0.06, 0.06);
      break;
    case 'pearl':
      Object.assign(m, { metalness: 0.25, roughness: 0.3, iridescence: 0.35, iridescenceIOR: 1.6, sheen: 0.3, normalMap: flakeNormal() });
      m.sheenColor.set(0xfff2e6);
      m.normalScale.set(0.03, 0.03);
      break;
    case 'matte':
      Object.assign(m, { metalness: 0.15, roughness: 0.72, clearcoat: 0 });
      break;
    default:
      Object.assign(m, { metalness: 0.05, roughness: 0.22 });
  }
  if (hadMap !== !!m.normalMap || hadIri !== m.iridescence > 0 || hadSheen !== m.sheen > 0) m.needsUpdate = true;
}

/**
 * Turn a model-contract material into a real-time PBR material. Source textures are kept where they carry
 * detail (tyre sidewall, rims, plates, interior); flat colour maps on paint/chrome/plastic are dropped.
 */
export function contractMaterial(src: THREE.MeshStandardMaterial, paint: PaintSpec, lamp: 'front' | 'rear' | null): THREE.Material {
  const name = src.name.replace(/\.\d+$/, '');
  const keepMap = src.map;
  switch (name) {
    case 'paint':
      return paintMaterial(paint);
    case 'chrome':
      return new THREE.MeshStandardMaterial({ name, color: 0xeeeeee, metalness: 1, roughness: 0.06, envMapIntensity: 1.3 });
    case 'rim':
      return new THREE.MeshStandardMaterial({ name, color: 0xc9cdd2, map: keepMap, metalness: 0.9, roughness: 0.26, envMapIntensity: 1.2 });
    case 'rubber':
      return new THREE.MeshStandardMaterial({ name, color: 0x3a3a3a, map: keepMap, normalMap: src.normalMap, metalness: 0, roughness: 0.93 });
    case 'plastic':
      return new THREE.MeshStandardMaterial({ name, color: 0x121214, metalness: 0, roughness: 0.62 });
    case 'trim':
      return new THREE.MeshStandardMaterial({ name, color: 0x2a2c30, metalness: 0.6, roughness: 0.4 });
    case 'trim_red':
      return new THREE.MeshStandardMaterial({ name, color: 0x8a1010, metalness: 0.2, roughness: 0.4 });
    case 'exhaust':
      return new THREE.MeshStandardMaterial({ name, color: 0x9a9690, metalness: 0.9, roughness: 0.35 });
    case 'interior':
      // Behind tinted glass: keep it dark and neutral (source leather maps can read bright red at night).
      return new THREE.MeshStandardMaterial({ name, color: 0x1a1a1c, metalness: 0, roughness: 0.9, envMapIntensity: 0.15 });
    case 'plate':
      return new THREE.MeshStandardMaterial({ name, map: keepMap, metalness: 0.1, roughness: 0.5 });
    case 'glass':
      return new THREE.MeshPhysicalMaterial({ name, color: 0x0a0c0f, metalness: 0, roughness: 0.02, transparent: true, opacity: 0.72, clearcoat: 1, envMapIntensity: 1.6, depthWrite: false });
    case 'light':
    case 'light_red':
    case 'light_amber': {
      // Lenses: glossy, lit from inside. Which lamp it is comes from the node (front / rear).
      const color = name === 'light_amber' ? 0xff9a1a : name === 'light_red' || lamp === 'rear' ? 0xff1a12 : 0xfff4e2;
      // Lens material outside a lamp group (cabin lights, reflectors) does not glow.
      const intensity = lamp === null ? 0 : name === 'light_amber' ? 0.15 : lamp === 'rear' ? 1.1 : 2.2;
      return new THREE.MeshPhysicalMaterial({
        name, color: lamp === 'rear' || name === 'light_red' ? 0x5a0a08 : 0xdedede, emissive: color, emissiveIntensity: intensity,
        metalness: 0, roughness: 0.05, clearcoat: 1, transparent: true, opacity: 0.92,
      });
    }
    default:
      return src;
  }
}

let glowTex: THREE.CanvasTexture | null = null;
export function glowTexture(): THREE.CanvasTexture {
  if (glowTex) return glowTex;
  const c = document.createElement('canvas');
  c.width = c.height = 128;
  const g = c.getContext('2d')!;
  const grd = g.createRadialGradient(64, 64, 0, 64, 64, 64);
  grd.addColorStop(0, 'rgba(255,255,255,1)');
  grd.addColorStop(0.12, 'rgba(255,255,255,0.75)');
  grd.addColorStop(0.35, 'rgba(255,255,255,0.18)');
  grd.addColorStop(1, 'rgba(255,255,255,0)');
  g.fillStyle = grd;
  g.fillRect(0, 0, 128, 128);
  // Thin horizontal streak, like a lens catching a headlight.
  const st = g.createLinearGradient(0, 0, 128, 0);
  st.addColorStop(0, 'rgba(255,255,255,0)');
  st.addColorStop(0.5, 'rgba(255,255,255,0.5)');
  st.addColorStop(1, 'rgba(255,255,255,0)');
  g.fillStyle = st;
  g.fillRect(0, 62, 128, 4);
  glowTex = new THREE.CanvasTexture(c);
  glowTex.colorSpace = THREE.SRGBColorSpace;
  return glowTex;
}

let shadowTex: THREE.CanvasTexture | null = null;
/** Soft rounded-rectangle shadow for under the car: dark core, long soft falloff. */
export function contactShadowTexture(): THREE.CanvasTexture {
  if (shadowTex) return shadowTex;
  const c = document.createElement('canvas');
  c.width = 256;
  c.height = 128;
  const g = c.getContext('2d')!;
  g.filter = 'blur(14px)';
  g.fillStyle = 'rgba(0,0,0,1)';
  g.beginPath();
  g.roundRect(34, 26, 188, 76, 30);
  g.fill();
  g.filter = 'blur(5px)';
  // Darker pads under the tyres.
  for (const [x, y] of [[62, 30], [62, 98], [194, 30], [194, 98]] as const) {
    g.beginPath();
    g.ellipse(x, y, 16, 9, 0, 0, Math.PI * 2);
    g.fill();
  }
  shadowTex = new THREE.CanvasTexture(c);
  return shadowTex;
}

let beamTex: THREE.CanvasTexture | null = null;
/** Headlight pool on the asphalt: bright near the car, long fade ahead. */
export function beamTexture(): THREE.CanvasTexture {
  if (beamTex) return beamTex;
  const c = document.createElement('canvas');
  c.width = 256;
  c.height = 128;
  const g = c.getContext('2d')!;
  for (let i = 0; i < 2; i++) {
    const cy = i === 0 ? 44 : 84;
    const grd = g.createRadialGradient(0, cy, 4, 0, cy, 250);
    grd.addColorStop(0, 'rgba(255,244,226,0.9)');
    grd.addColorStop(0.35, 'rgba(255,244,226,0.35)');
    grd.addColorStop(1, 'rgba(255,244,226,0)');
    g.fillStyle = grd;
    g.save();
    g.beginPath();
    g.moveTo(0, cy - 8);
    g.lineTo(256, cy - 46);
    g.lineTo(256, cy + 46);
    g.lineTo(0, cy + 8);
    g.closePath();
    g.clip();
    g.fillRect(0, 0, 256, 128);
    g.restore();
  }
  beamTex = new THREE.CanvasTexture(c);
  beamTex.colorSpace = THREE.SRGBColorSpace;
  return beamTex;
}
