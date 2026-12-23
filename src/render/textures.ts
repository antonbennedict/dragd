import * as THREE from 'three';

function canvas(w: number, h: number): [HTMLCanvasElement, CanvasRenderingContext2D] {
  const c = document.createElement('canvas');
  c.width = w;
  c.height = h;
  return [c, c.getContext('2d')!];
}

function rand(seed: number) {
  let s = seed;
  return () => {
    s = (s * 16807) % 2147483647;
    return s / 2147483647;
  };
}

/** Asphalt tile: fine aggregate noise. Tiled along the strip. */
export function asphaltTexture(): THREE.CanvasTexture {
  const [c, g] = canvas(512, 512);
  const r = rand(7);
  g.fillStyle = '#2b2b2e';
  g.fillRect(0, 0, 512, 512);
  const img = g.getImageData(0, 0, 512, 512);
  for (let i = 0; i < img.data.length; i += 4) {
    const n = (r() - 0.5) * 34 + (r() < 0.02 ? 30 : 0);
    img.data[i] = Math.max(0, Math.min(255, img.data[i]! + n));
    img.data[i + 1] = Math.max(0, Math.min(255, img.data[i + 1]! + n));
    img.data[i + 2] = Math.max(0, Math.min(255, img.data[i + 2]! + n * 1.05));
  }
  g.putImageData(img, 0, 0);
  const t = new THREE.CanvasTexture(c);
  t.wrapS = t.wrapT = THREE.RepeatWrapping;
  t.colorSpace = THREE.SRGBColorSpace;
  t.anisotropy = 4;
  return t;
}

/**
 * Lane overlay for the launch area: two dark rubbered tyre tracks per lane, strongest at the line
 * and fading downtrack. U runs along the strip (0..1 = -60..+200 m), V across (0..1 = -8..+8 m).
 */
export function rubberTexture(): THREE.CanvasTexture {
  const W = 1024, H = 256;
  const [c, g] = canvas(W, H);
  g.clearRect(0, 0, W, H);
  const r = rand(3);
  const lineU = 60 / 260;
  const laneV = (z: number) => ((z + 8) / 16) * H;
  for (const lane of [-2.75, 2.75]) {
    for (const off of [-0.8, 0.8]) {
      const v = laneV(lane + off);
      for (let i = 0; i < 1400; i++) {
        const u = lineU + Math.pow(r(), 1.8) * (1 - lineU) * 0.9 - 0.02;
        const strength = Math.max(0, 1 - (u - lineU) / 0.55);
        g.fillStyle = `rgba(8,8,8,${0.05 + 0.16 * strength})`;
        const w = 4 + r() * 18;
        g.fillRect(u * W, v - 9 + (r() - 0.5) * 4, w, 18);
      }
      // Burnout box: heavy black just behind the line.
      g.fillStyle = 'rgba(6,6,6,0.55)';
      g.fillRect((lineU - 0.03) * W, v - 10, 0.03 * W, 20);
    }
  }
  const t = new THREE.CanvasTexture(c);
  t.colorSpace = THREE.SRGBColorSpace;
  return t;
}

export function labelTexture(text: string, opts: { bg?: string; fg?: string; w?: number; h?: number; font?: string } = {}): THREE.CanvasTexture {
  const [c, g] = canvas(opts.w ?? 512, opts.h ?? 128);
  g.fillStyle = opts.bg ?? '#ffb020';
  g.fillRect(0, 0, c.width, c.height);
  g.fillStyle = opts.fg ?? '#1a1200';
  g.font = opts.font ?? `700 ${Math.floor(c.height * 0.62)}px "Barlow Condensed", system-ui, sans-serif`;
  g.textAlign = 'center';
  g.textBaseline = 'middle';
  g.fillText(text, c.width / 2, c.height / 2 + 2);
  const t = new THREE.CanvasTexture(c);
  t.colorSpace = THREE.SRGBColorSpace;
  return t;
}

/** Finish-line scoreboard face. Redrawn when a car finishes. */
export class BoardFace {
  readonly texture: THREE.CanvasTexture;
  private readonly g: CanvasRenderingContext2D;
  constructor() {
    const [c, g] = canvas(512, 256);
    this.g = g;
    this.texture = new THREE.CanvasTexture(c);
    this.texture.colorSpace = THREE.SRGBColorSpace;
    this.draw(null, null);
  }
  draw(et: number | null, kmh: number | null, win = false) {
    const g = this.g;
    g.fillStyle = '#050507';
    g.fillRect(0, 0, 512, 256);
    g.strokeStyle = win ? '#22c55e' : '#2a2a31';
    g.lineWidth = 8;
    g.strokeRect(4, 4, 504, 248);
    g.fillStyle = '#ffb020';
    g.font = '700 118px "Barlow Condensed", system-ui, sans-serif';
    g.textAlign = 'center';
    g.fillText(et === null ? '-.---' : et.toFixed(3), 256, 130);
    g.fillStyle = '#f4f4f6';
    g.font = '600 64px "Barlow Condensed", system-ui, sans-serif';
    g.fillText(kmh === null ? '--- km/h' : `${kmh.toFixed(1)} km/h`, 256, 222);
    this.texture.needsUpdate = true;
  }
}
