import * as THREE from 'three';

// Procedural textures for the strip. Drawn once on a canvas at load; no image files to download.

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

function tex(c: HTMLCanvasElement, srgb = true): THREE.CanvasTexture {
  const t = new THREE.CanvasTexture(c);
  t.wrapS = t.wrapT = THREE.RepeatWrapping;
  if (srgb) t.colorSpace = THREE.SRGBColorSpace;
  t.anisotropy = 8;
  return t;
}

/**
 * Track asphalt, one tile = 8 m: fine aggregate, darker sealer patches, a few hairline cracks.
 * Returns colour and roughness maps that share the same pattern.
 */
export function asphaltMaps(): { map: THREE.CanvasTexture; rough: THREE.CanvasTexture; normal: THREE.CanvasTexture } {
  const S = 1024;
  const [c, g] = canvas(S, S);
  const [rc, rg] = canvas(S, S);
  const r = rand(11);
  g.fillStyle = '#2c2c2f';
  g.fillRect(0, 0, S, S);
  rg.fillStyle = '#d8d8d8';
  rg.fillRect(0, 0, S, S);
  // Sealer patches and tar repairs: large soft blotches.
  for (let i = 0; i < 26; i++) {
    const x = r() * S;
    const y = r() * S;
    const rad = 40 + r() * 160;
    const dark = r() < 0.6;
    const grd = g.createRadialGradient(x, y, 0, x, y, rad);
    grd.addColorStop(0, dark ? 'rgba(10,10,12,0.28)' : 'rgba(90,90,92,0.12)');
    grd.addColorStop(1, 'rgba(0,0,0,0)');
    g.fillStyle = grd;
    for (const ox of [-S, 0, S]) for (const oy of [-S, 0, S]) { g.save(); g.translate(ox, oy); g.fillRect(x - rad, y - rad, rad * 2, rad * 2); g.restore(); }
    const rgd = rg.createRadialGradient(x, y, 0, x, y, rad);
    rgd.addColorStop(0, dark ? 'rgba(120,120,120,0.5)' : 'rgba(255,255,255,0.2)');
    rgd.addColorStop(1, 'rgba(0,0,0,0)');
    rg.fillStyle = rgd;
    rg.fillRect(x - rad, y - rad, rad * 2, rad * 2);
  }
  // Aggregate: per-pixel speckle with occasional light stones.
  const img = g.getImageData(0, 0, S, S);
  const rimg = rg.getImageData(0, 0, S, S);
  for (let i = 0; i < img.data.length; i += 4) {
    const n = (r() - 0.5) * 30 + (r() < 0.025 ? 38 : 0) - (r() < 0.02 ? 20 : 0);
    img.data[i] = Math.max(0, Math.min(255, img.data[i]! + n));
    img.data[i + 1] = Math.max(0, Math.min(255, img.data[i + 1]! + n));
    img.data[i + 2] = Math.max(0, Math.min(255, img.data[i + 2]! + n * 1.08));
    const rn = (r() - 0.5) * 50;
    rimg.data[i] = rimg.data[i + 1] = rimg.data[i + 2] = Math.max(0, Math.min(255, rimg.data[i]! + rn));
  }
  g.putImageData(img, 0, 0);
  rg.putImageData(rimg, 0, 0);
  // Hairline cracks.
  g.strokeStyle = 'rgba(8,8,8,0.55)';
  g.lineWidth = 1.2;
  for (let i = 0; i < 9; i++) {
    let x = r() * S;
    let y = r() * S;
    g.beginPath();
    g.moveTo(x, y);
    for (let k = 0; k < 14; k++) {
      x += (r() - 0.5) * 40;
      y += r() * 26;
      g.lineTo(x, y);
    }
    g.stroke();
  }
  // Normal map from the aggregate: stones stand proud of the binder, so grazing floodlight picks out grain.
  const lum = g.getImageData(0, 0, S, S).data;
  const [nc, ng] = canvas(S, S);
  const nimg = ng.createImageData(S, S);
  const h = (x: number, y: number) => lum[(((y + S) % S) * S + ((x + S) % S)) * 4]! / 255;
  for (let y = 0; y < S; y++) {
    for (let x = 0; x < S; x++) {
      const dx = (h(x - 1, y) - h(x + 1, y)) * 2.2;
      const dy = (h(x, y - 1) - h(x, y + 1)) * 2.2;
      const len = Math.hypot(dx, dy, 1);
      const o = (y * S + x) * 4;
      nimg.data[o] = ((dx / len) * 0.5 + 0.5) * 255;
      nimg.data[o + 1] = ((dy / len) * 0.5 + 0.5) * 255;
      nimg.data[o + 2] = ((1 / len) * 0.5 + 0.5) * 255;
      nimg.data[o + 3] = 255;
    }
  }
  ng.putImageData(nimg, 0, 0);
  return { map: tex(c), rough: tex(rc, false), normal: tex(nc, false) };
}

/** Concrete launch pad slab, one tile = 4 m × 4 m: broom finish across the track, joint lines, tyre grime. */
export function concreteTexture(): THREE.CanvasTexture {
  const S = 512;
  const [c, g] = canvas(S, S);
  const r = rand(5);
  g.fillStyle = '#7d7c78';
  g.fillRect(0, 0, S, S);
  const img = g.getImageData(0, 0, S, S);
  for (let i = 0; i < img.data.length; i += 4) {
    const n = (r() - 0.5) * 22;
    img.data[i] = img.data[i]! + n;
    img.data[i + 1] = img.data[i + 1]! + n;
    img.data[i + 2] = img.data[i + 2]! + n * 0.95;
  }
  g.putImageData(img, 0, 0);
  // Broom finish: faint lines across the track (texture v runs across).
  g.strokeStyle = 'rgba(40,40,40,0.08)';
  for (let x = 0; x < S; x += 3) {
    g.beginPath();
    g.moveTo(x + (r() - 0.5) * 2, 0);
    g.lineTo(x + (r() - 0.5) * 2, S);
    g.stroke();
  }
  // Slab joints.
  g.fillStyle = 'rgba(20,20,20,0.7)';
  g.fillRect(0, 0, S, 3);
  g.fillRect(0, 0, 3, S);
  // Grime.
  for (let i = 0; i < 40; i++) {
    g.fillStyle = `rgba(20,20,22,${0.04 + r() * 0.06})`;
    g.beginPath();
    g.ellipse(r() * S, r() * S, 20 + r() * 60, 8 + r() * 20, r() * 3, 0, Math.PI * 2);
    g.fill();
  }
  return tex(c);
}

/** Chain-link catch fence (alpha tested). One tile = 0.5 m. */
export function chainLinkTexture(): THREE.CanvasTexture {
  const [c, g] = canvas(64, 64);
  g.clearRect(0, 0, 64, 64);
  g.strokeStyle = 'rgba(200,205,210,0.9)';
  g.lineWidth = 2;
  g.beginPath();
  g.moveTo(0, 32); g.lineTo(32, 0); g.lineTo(64, 32); g.lineTo(32, 64); g.closePath();
  g.stroke();
  const t = tex(c);
  t.anisotropy = 4;
  return t;
}

/** Fictional trackside advertisers only. */
const ADS: { text: string; sub: string; bg: string; fg: string; accent: string }[] = [
  { text: 'USOKWERKS', sub: 'DIESEL PERFORMANCE', bg: '#121316', fg: '#ffb020', accent: '#ffb020' },
  { text: 'KALYE DIESEL LAB', sub: 'TUNING · DYNO · INJECTORS', bg: '#f2f2f0', fg: '#121316', accent: '#b3141b' },
  { text: 'TURBO TAMBAYAN', sub: 'TURBOS REBUILT WHILE YOU WAIT', bg: '#1f4fbf', fg: '#ffffff', accent: '#ffd24a' },
  { text: 'BIGAT MOTORSPORT', sub: 'RACE PREP · CAGES', bg: '#b3141b', fg: '#ffffff', accent: '#121316' },
  { text: 'MALAYA DRAGWAY', sub: 'FRIDAY NIGHT DIESEL', bg: '#ffb020', fg: '#121316', accent: '#121316' },
  { text: 'PANDAY FUEL', sub: 'CLEAN DIESEL', bg: '#0f5c63', fg: '#ffffff', accent: '#e9eaec' },
];
export const AD_COUNT = ADS.length;

/** Barrier advertising board, 6 m × 0.55 m. */
export function adTexture(i: number): THREE.CanvasTexture {
  const a = ADS[i % ADS.length]!;
  const [c, g] = canvas(1024, 96);
  g.fillStyle = a.bg;
  g.fillRect(0, 0, 1024, 96);
  g.fillStyle = a.accent;
  g.fillRect(0, 0, 14, 96);
  g.fillRect(1010, 0, 14, 96);
  g.fillStyle = a.fg;
  g.font = 'italic 700 64px "Barlow Condensed", system-ui, sans-serif';
  g.textBaseline = 'middle';
  g.fillText(a.text, 40, 50, 560);
  g.font = '600 30px "Barlow Condensed", system-ui, sans-serif';
  g.textAlign = 'right';
  g.fillText(a.sub, 990, 52, 380);
  const t = tex(c);
  t.wrapS = t.wrapT = THREE.ClampToEdgeWrapping;
  return t;
}

/** Distance board: black on yellow, the way strips mark 60 ft, 330, 1/8, 1000 and 1/4. */
export function distanceBoard(top: string, bottom: string): THREE.CanvasTexture {
  const [c, g] = canvas(256, 320);
  g.fillStyle = '#121316';
  g.fillRect(0, 0, 256, 320);
  g.fillStyle = '#ffcc1a';
  g.fillRect(10, 10, 236, 300);
  g.fillStyle = '#121316';
  g.textAlign = 'center';
  g.textBaseline = 'middle';
  g.font = '700 150px "Barlow Condensed", system-ui, sans-serif';
  g.fillText(top, 128, 135, 220);
  g.font = '700 54px "Barlow Condensed", system-ui, sans-serif';
  g.fillText(bottom, 128, 262, 220);
  const t = tex(c);
  t.wrapS = t.wrapT = THREE.ClampToEdgeWrapping;
  return t;
}

/** Finish gantry banner: checkers either side of FINISH. */
export function finishBanner(): THREE.CanvasTexture {
  const [c, g] = canvas(1024, 128);
  g.fillStyle = '#0b0b10';
  g.fillRect(0, 0, 1024, 128);
  const sq = 32;
  for (let y = 0; y < 4; y++) {
    for (let x = 0; x < 8; x++) {
      g.fillStyle = (x + y) % 2 ? '#f2f2f2' : '#0b0b10';
      g.fillRect(x * sq, y * sq, sq, sq);
      g.fillRect(1024 - (x + 1) * sq, y * sq, sq, sq);
    }
  }
  g.fillStyle = '#f2f2f2';
  g.font = 'italic 700 100px "Barlow Condensed", system-ui, sans-serif';
  g.textAlign = 'center';
  g.textBaseline = 'middle';
  g.fillText('FINISH', 512, 70);
  const t = tex(c);
  t.wrapS = t.wrapT = THREE.ClampToEdgeWrapping;
  return t;
}

/** Timing tower windows and name: lit windows on a dark facade. */
export function towerTexture(): THREE.CanvasTexture {
  const [c, g] = canvas(512, 512);
  const r = rand(9);
  g.fillStyle = '#1c1d21';
  g.fillRect(0, 0, 512, 512);
  for (let row = 0; row < 3; row++) {
    for (let col = 0; col < 6; col++) {
      const lit = r() < 0.75;
      g.fillStyle = lit ? `rgba(255,${210 + Math.floor(r() * 30)},${150 + Math.floor(r() * 50)},1)` : '#0c0d10';
      g.fillRect(24 + col * 80, 150 + row * 110, 60, 70);
    }
  }
  g.fillStyle = '#ffb020';
  g.fillRect(0, 0, 512, 110);
  g.fillStyle = '#121316';
  g.font = 'italic 700 76px "Barlow Condensed", system-ui, sans-serif';
  g.textAlign = 'center';
  g.textBaseline = 'middle';
  g.fillText('MALAYA DRAGWAY', 256, 58, 480);
  const t = tex(c);
  t.wrapS = t.wrapT = THREE.ClampToEdgeWrapping;
  return t;
}
