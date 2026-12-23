import * as THREE from 'three';
import { Batch } from './batch';

// The player's shop: a diesel tuning garage built from primitives and canvas textures, merged per material.
// Car sits at the origin, nose toward +x. The camera mostly looks at the back (−z) and side walls.

const W = 11; // half width (x)
const BACK = -8;
const FRONT = 11;
const H = 5.6;

function canvas(w: number, h: number): [HTMLCanvasElement, CanvasRenderingContext2D] {
  const c = document.createElement('canvas');
  c.width = w;
  c.height = h;
  return [c, c.getContext('2d')!];
}

function rand(seed: number) {
  let s = seed;
  return () => (s = (s * 16807) % 2147483647) / 2147483647;
}

function tex(c: HTMLCanvasElement, repeat?: [number, number]): THREE.CanvasTexture {
  const t = new THREE.CanvasTexture(c);
  t.colorSpace = THREE.SRGBColorSpace;
  t.anisotropy = 8;
  if (repeat) {
    t.wrapS = t.wrapT = THREE.RepeatWrapping;
    t.repeat.set(...repeat);
  }
  return t;
}

/** Grey epoxy with flake, tyre scuffs and the painted bay outline baked in (whole floor, 22 m × 19 m). */
function floorTexture(): THREE.CanvasTexture {
  const [c, g] = canvas(2048, 1792);
  const r = rand(3);
  const sx = 2048 / (W * 2);
  const sz = 1792 / (FRONT - BACK);
  const px = (x: number) => (x + W) * sx;
  const pz = (z: number) => (z - BACK) * sz;
  g.fillStyle = '#4a4c50';
  g.fillRect(0, 0, 2048, 1792);
  for (let i = 0; i < 26000; i++) {
    const v = 60 + Math.floor(r() * 120);
    g.fillStyle = `rgba(${v},${v},${v + 6},0.55)`;
    g.fillRect(r() * 2048, r() * 1792, 2, 2);
  }
  // Scuffs where cars roll in.
  for (let i = 0; i < 30; i++) {
    g.strokeStyle = `rgba(15,15,15,${0.05 + r() * 0.08})`;
    g.lineWidth = 10 + r() * 16;
    g.beginPath();
    const z = pz(-1.5 + r() * 3);
    g.moveTo(px(-W), z);
    g.bezierCurveTo(px(-4), z + (r() - 0.5) * 60, px(2), z + (r() - 0.5) * 60, px(4 + r() * 3), z);
    g.stroke();
  }
  // Bay outline and the turntable-free parking box.
  g.strokeStyle = '#d9a21a';
  g.lineWidth = 9;
  g.strokeRect(px(-3.4), pz(-1.9), 6.8 * sx, 3.8 * sz);
  g.setLineDash([40, 30]);
  g.strokeRect(px(-4.2), pz(-2.7), 8.4 * sx, 5.4 * sz);
  g.setLineDash([]);
  // Hazard stripes in front of the bench.
  for (let x = -4; x < 4; x += 0.3) {
    g.fillStyle = Math.round((x + 4) / 0.3) % 2 ? '#121316' : '#d9a21a';
    g.beginPath();
    g.moveTo(px(x), pz(-6.6));
    g.lineTo(px(x + 0.3), pz(-6.6));
    g.lineTo(px(x + 0.15), pz(-6.3));
    g.lineTo(px(x - 0.15), pz(-6.3));
    g.fill();
  }
  // Floor drain.
  g.fillStyle = '#1b1c1e';
  g.fillRect(px(0.3), pz(3.4), 1.4 * sx, 0.18 * sz);
  return tex(c);
}

/** Painted concrete block: lower band darker, upper band off-white. One tile = 2.4 m wide, full height. */
function blockTexture(): THREE.CanvasTexture {
  const [c, g] = canvas(512, 1024);
  const r = rand(7);
  const rows = 28;
  const bh = 1024 / rows;
  for (let row = 0; row < rows; row++) {
    const y = 1024 - (row + 1) * bh;
    const lower = row < 6;
    g.fillStyle = lower ? '#3c3f45' : '#c9c7c0';
    g.fillRect(0, y, 512, bh);
    const off = row % 2 ? 0 : 64;
    for (let x = -off; x < 512; x += 128) {
      const v = (r() - 0.5) * 14;
      g.fillStyle = lower ? `rgba(${60 + v},${63 + v},${69 + v},1)` : `rgba(${201 + v},${199 + v},${192 + v},1)`;
      g.fillRect(x + 2, y + 2, 124, bh - 3);
    }
  }
  // Accent stripe between the bands.
  g.fillStyle = '#ffb020';
  g.fillRect(0, 1024 - 6 * bh - 10, 512, 10);
  return tex(c, [1, 1]);
}

/** Pegboard with tool outlines and the tools on them. */
function pegboardTexture(): THREE.CanvasTexture {
  const [c, g] = canvas(1536, 512);
  g.fillStyle = '#8a7255';
  g.fillRect(0, 0, 1536, 512);
  g.fillStyle = 'rgba(40,30,20,0.6)';
  for (let x = 12; x < 1536; x += 24) for (let y = 12; y < 512; y += 24) { g.beginPath(); g.arc(x, y, 3, 0, Math.PI * 2); g.fill(); }
  const r = rand(5);
  const tool = (x: number, y: number, w: number, h: number, color: string, head?: number) => {
    g.fillStyle = 'rgba(20,20,20,0.35)';
    g.fillRect(x + 4, y + 4, w, h);
    g.fillStyle = color;
    g.fillRect(x, y, w, h);
    if (head) { g.fillRect(x - head / 2 + w / 2, y, head, head * 0.6); }
  };
  // Spanners in a row, screwdrivers, pliers, a hammer, a torque wrench.
  for (let i = 0; i < 12; i++) tool(60 + i * 34, 60, 12, 120 + i * 8, '#c8ccd2', 30);
  for (let i = 0; i < 8; i++) tool(520 + i * 30, 70, 10, 110, ['#b3141b', '#ffb020', '#1f4fbf'][i % 3]!);
  tool(820, 60, 18, 230, '#2a2a2a', 70);
  tool(900, 60, 14, 300, '#c8ccd2', 40);
  for (let i = 0; i < 5; i++) tool(980 + i * 50, 80 + r() * 20, 22, 140, '#b3141b', 34);
  for (let i = 0; i < 6; i++) tool(1260 + i * 40, 70, 26, 90, '#2f6fd6');
  // Sockets rail.
  g.fillStyle = '#b3141b';
  g.fillRect(60, 380, 700, 16);
  for (let i = 0; i < 20; i++) { g.fillStyle = '#c8ccd2'; g.fillRect(70 + i * 34, 340, 22, 40 + i); }
  return tex(c);
}

/** Shop banner and posters (fictional names). */
function signTexture(lines: { text: string; size: number; color: string; y: number }[], bg: string, w = 1024, h = 256): THREE.CanvasTexture {
  const [c, g] = canvas(w, h);
  g.fillStyle = bg;
  g.fillRect(0, 0, w, h);
  g.textAlign = 'center';
  g.textBaseline = 'middle';
  for (const l of lines) {
    g.fillStyle = l.color;
    g.font = `italic 700 ${l.size}px "Barlow Condensed", system-ui, sans-serif`;
    g.fillText(l.text, w / 2, l.y, w - 40);
  }
  return tex(c);
}

function dynoPoster(): THREE.CanvasTexture {
  const [c, g] = canvas(512, 700);
  g.fillStyle = '#f2f0ea';
  g.fillRect(0, 0, 512, 700);
  g.fillStyle = '#121316';
  g.font = '700 46px "Barlow Condensed", system-ui, sans-serif';
  g.fillText('DYNO SHEET  1KD-FTV', 30, 60);
  g.strokeStyle = '#c9c7c0';
  for (let i = 0; i < 8; i++) { g.beginPath(); g.moveTo(40, 120 + i * 60); g.lineTo(480, 120 + i * 60); g.stroke(); }
  const curve = (color: string, f: (t: number) => number) => {
    g.strokeStyle = color;
    g.lineWidth = 5;
    g.beginPath();
    for (let i = 0; i <= 60; i++) { const t = i / 60; const y = 560 - f(t) * 420; i ? g.lineTo(40 + t * 440, y) : g.moveTo(40, y); }
    g.stroke();
  };
  curve('#b3141b', (t) => Math.min(1, t * 1.6) * (1 - 0.25 * Math.max(0, t - 0.7)));
  curve('#1f4fbf', (t) => 0.2 + 0.8 * Math.sin(t * 2.2) * (1 - 0.3 * t));
  g.fillStyle = '#121316';
  g.font = '700 64px "Barlow Condensed", system-ui, sans-serif';
  g.fillText('375 WHP', 30, 650);
  return tex(c);
}

function corrugatedTexture(): THREE.CanvasTexture {
  const [c, g] = canvas(256, 512);
  for (let y = 0; y < 512; y += 16) {
    const grd = g.createLinearGradient(0, y, 0, y + 16);
    grd.addColorStop(0, '#9ea2a8');
    grd.addColorStop(0.5, '#d4d7db');
    grd.addColorStop(1, '#7e8288');
    g.fillStyle = grd;
    g.fillRect(0, y, 256, 16);
  }
  return tex(c);
}

/** Intercooler core face: bar-and-plate fins. */
function finTexture(): THREE.CanvasTexture {
  const [c, g] = canvas(256, 128);
  g.fillStyle = '#6d7076';
  g.fillRect(0, 0, 256, 128);
  g.fillStyle = '#3a3c40';
  for (let x = 0; x < 256; x += 4) g.fillRect(x, 0, 2, 128);
  for (let y = 0; y < 128; y += 16) g.fillRect(0, y, 256, 3);
  return tex(c);
}

function boxLabel(brand: string, part: string, bg: string): THREE.CanvasTexture {
  return signTexture([{ text: brand, size: 70, color: '#ffffff', y: 80 }, { text: part, size: 44, color: '#ffffff', y: 170 }], bg, 512, 256);
}

/** Builds the garage group. Lights are added by the caller (they belong with the environment). */
/** Turntable top: brushed dark steel with a ring of fine grooves and the shop name around the rim. */
function turntableTexture(): THREE.CanvasTexture {
  const S = 1024;
  const [c, g] = canvas(S, S);
  g.fillStyle = '#1b1c20';
  g.fillRect(0, 0, S, S);
  for (let r = 40; r < S / 2; r += 3) {
    g.strokeStyle = `rgba(255,255,255,${0.025 + 0.03 * Math.random()})`;
    g.lineWidth = 1;
    g.beginPath();
    g.arc(S / 2, S / 2, r, 0, Math.PI * 2);
    g.stroke();
  }
  g.strokeStyle = 'rgba(255,176,32,0.55)';
  g.lineWidth = 6;
  g.beginPath();
  g.arc(S / 2, S / 2, S * 0.44, 0, Math.PI * 2);
  g.stroke();
  g.font = '700 40px "Barlow Condensed", sans-serif';
  g.fillStyle = 'rgba(244,244,246,0.55)';
  g.textAlign = 'center';
  const text = 'DRAG DIESEL  ·  TALYER NI JUAN  ·  DIESEL PERFORMANCE  ·  ';
  const rad = S * 0.465;
  for (let i = 0, n = text.length; i < n * 2; i++) {
    const a = (i / (n * 2)) * Math.PI * 2;
    g.save();
    g.translate(S / 2 + Math.cos(a) * rad, S / 2 + Math.sin(a) * rad);
    g.rotate(a + Math.PI / 2);
    g.fillText(text[i % n]!, 0, 0);
    g.restore();
  }
  const t = new THREE.CanvasTexture(c);
  t.colorSpace = THREE.SRGBColorSpace;
  t.anisotropy = 8;
  return t;
}

/** Soft amber light spill on the floor around the turntable ring (RingGeometry UVs run 0..1 across the square). */
function ringGlowTexture(): THREE.CanvasTexture {
  const S = 512;
  const [c, g] = canvas(S, S);
  const grd = g.createRadialGradient(S / 2, S / 2, S * 0.35, S / 2, S / 2, S / 2);
  grd.addColorStop(0, 'rgba(255,160,40,0.55)');
  grd.addColorStop(0.25, 'rgba(255,140,30,0.18)');
  grd.addColorStop(1, 'rgba(255,120,20,0)');
  g.fillStyle = grd;
  g.fillRect(0, 0, S, S);
  return new THREE.CanvasTexture(c);
}

export function buildGarageScene(quality: 'low' | 'medium' | 'high'): THREE.Group {
  const g = new THREE.Group();
  const b = new Batch();
  const M = (color: number, roughness = 0.6, metalness = 0) => new THREE.MeshStandardMaterial({ color, roughness, metalness });
  const steel = M(0x8b9096, 0.35, 0.8);
  const darkSteel = M(0x2b2d31, 0.5, 0.6);
  const red = M(0xa8141b, 0.35, 0.2);
  const chrome = M(0xdadada, 0.1, 1);
  const rubber = M(0x161616, 0.85);
  const wood = M(0x7a5a3a, 0.7);
  const blue = M(0x1f56c8, 0.3, 0.3);
  const alu = M(0xb5b9be, 0.3, 0.9);

  // ---- shell ----
  // Epoxy floor: slightly see-through so the mirror plane under it (High quality) shows the car's reflection.
  const floor = new THREE.Mesh(new THREE.PlaneGeometry(W * 2, FRONT - BACK), new THREE.MeshStandardMaterial({ map: floorTexture(), roughness: 0.2, metalness: 0.05, transparent: quality === 'high', opacity: quality === 'high' ? 0.93 : 1 }));
  floor.name = 'floor';
  floor.receiveShadow = true;
  floor.rotation.x = -Math.PI / 2;
  floor.position.set(0, 0, (FRONT + BACK) / 2);
  g.add(floor);
  const block = blockTexture();
  const wall = (w: number, pos: [number, number, number], rotY: number) => {
    const t = block.clone();
    t.repeat.set(w / 2.4, 1);
    t.needsUpdate = true;
    const m = new THREE.Mesh(new THREE.PlaneGeometry(w, H), new THREE.MeshStandardMaterial({ map: t, roughness: 0.9 }));
    m.position.set(...pos);
    m.rotation.y = rotY;
    g.add(m);
  };
  wall(W * 2, [0, H / 2, BACK], 0);
  wall(FRONT - BACK, [-W, H / 2, (FRONT + BACK) / 2], Math.PI / 2);
  wall(FRONT - BACK, [W, H / 2, (FRONT + BACK) / 2], -Math.PI / 2);
  wall(W * 2, [0, H / 2, FRONT], Math.PI);
  const ceiling = new THREE.Mesh(new THREE.PlaneGeometry(W * 2, FRONT - BACK), M(0x1c1d20, 0.9));
  ceiling.rotation.x = Math.PI / 2;
  ceiling.position.set(0, H, (FRONT + BACK) / 2);
  g.add(ceiling);
  for (let x = -W + 1.5; x < W; x += 3) b.add(new THREE.BoxGeometry(0.25, 0.4, FRONT - BACK), darkSteel, [x, H - 0.2, (FRONT + BACK) / 2]);
  // Fluorescent tube fixtures.
  const tube = new THREE.MeshBasicMaterial({ color: new THREE.Color(1, 0.98, 0.94).multiplyScalar(2.2), toneMapped: false });
  for (const x of [-6, -2, 2, 6]) {
    for (const z of [-5, -1, 3, 7]) {
      b.add(new THREE.BoxGeometry(1.5, 0.06, 0.32), darkSteel, [x, H - 0.45, z]);
      b.add(new THREE.BoxGeometry(1.4, 0.04, 0.08), tube, [x, H - 0.49, z - 0.08]);
      b.add(new THREE.BoxGeometry(1.4, 0.04, 0.08), tube, [x, H - 0.49, z + 0.08]);
    }
  }

  // ---- turntable: the car sits on it in every studio shot ----
  {
    const r = 3.05;
    const top = new THREE.Mesh(new THREE.CylinderGeometry(r, r + 0.04, 0.07, 96), new THREE.MeshStandardMaterial({ map: turntableTexture(), roughness: 0.35, metalness: 0.35, transparent: quality === 'high', opacity: quality === 'high' ? 0.9 : 1 }));
    top.receiveShadow = true;
    top.position.y = 0.035;
    g.add(top);
    // LED ring around the edge: bright enough to bloom, and it lights the floor around it.
    const led = new THREE.Mesh(new THREE.TorusGeometry(r + 0.05, 0.022, 8, 160), new THREE.MeshBasicMaterial({ color: new THREE.Color(1, 0.62, 0.12).multiplyScalar(3), toneMapped: false }));
    led.rotation.x = Math.PI / 2;
    led.position.y = 0.05;
    g.add(led);
    const glow = new THREE.Mesh(new THREE.RingGeometry(r, r + 1.3, 96), new THREE.MeshBasicMaterial({ map: ringGlowTexture(), transparent: true, depthWrite: false, blending: THREE.AdditiveBlending }));
    glow.rotation.x = -Math.PI / 2;
    glow.position.y = 0.006;
    g.add(glow);
  }

  // ---- back wall: workbench, pegboard, banner, shelves ----
  b.add(new THREE.BoxGeometry(6.4, 0.07, 0.85), wood, [0, 0.95, BACK + 0.45]);
  b.add(new THREE.BoxGeometry(6.2, 0.04, 0.75), darkSteel, [0, 0.25, BACK + 0.45]);
  for (const x of [-3.1, 0, 3.1]) for (const z of [BACK + 0.1, BACK + 0.8]) b.add(new THREE.BoxGeometry(0.06, 0.95, 0.06), darkSteel, [x, 0.47, z]);
  const peg = new THREE.Mesh(new THREE.PlaneGeometry(6.2, 2.06), new THREE.MeshStandardMaterial({ map: pegboardTexture(), roughness: 0.8 }));
  peg.position.set(0, 2.05, BACK + 0.02);
  g.add(peg);
  const banner = new THREE.Mesh(new THREE.PlaneGeometry(8, 1.3), new THREE.MeshBasicMaterial({ map: signTexture([
    { text: 'TALYER NI JUAN', size: 120, color: '#ffb020', y: 110 },
    { text: 'DIESEL PERFORMANCE · DYNO · DRAG PREP', size: 44, color: '#f2f2f2', y: 205 },
  ], '#121316') }));
  banner.position.set(0, 4.2, BACK + 0.03);
  g.add(banner);
  // Bench clutter: vise, toolbox, injector rail, oil cans.
  b.add(new THREE.BoxGeometry(0.25, 0.18, 0.2), steel, [-2.6, 1.08, BACK + 0.35]);
  b.add(new THREE.BoxGeometry(0.7, 0.3, 0.32), red, [-1.4, 1.14, BACK + 0.4]);
  b.add(new THREE.CylinderGeometry(0.02, 0.02, 0.7, 8), chrome, [0.6, 1.02, BACK + 0.5], [0, 0, Math.PI / 2]);
  for (let i = 0; i < 4; i++) b.add(new THREE.CylinderGeometry(0.03, 0.03, 0.2, 10), chrome, [0.35 + i * 0.17, 1.08, BACK + 0.55]);
  for (let i = 0; i < 3; i++) b.add(new THREE.BoxGeometry(0.16, 0.28, 0.1), [M(0xffb020), M(0x1f4fbf), M(0x1f8a4c)][i]!, [1.8 + i * 0.25, 1.13, BACK + 0.3]);
  // Turbo on the bench.
  addTurbo(b, [2.7, 1.12, BACK + 0.45], 1, steel, darkSteel);

  // Shelving unit right of the bench with boxed parts and turbos.
  const shelfX = 5.6;
  for (const y of [0.15, 1.0, 1.85, 2.7]) b.add(new THREE.BoxGeometry(2.6, 0.04, 0.6), darkSteel, [shelfX, y, BACK + 0.35]);
  for (const x of [shelfX - 1.28, shelfX + 1.28]) for (const z of [BACK + 0.07, BACK + 0.63]) b.add(new THREE.BoxGeometry(0.04, 2.75, 0.04), darkSteel, [x, 1.37, z]);
  const labels = [
    boxLabel('KAPIT', 'DRAG RADIALS', '#b3141b'), boxLabel('USOKWERKS', 'INJECTORS +70%', '#121316'),
    boxLabel('PANDAY', 'FUEL FILTERS', '#0f5c63'), boxLabel('TURBO TAMBAYAN', 'CHRA KIT', '#1f4fbf'),
  ].map((t) => new THREE.MeshStandardMaterial({ map: t, roughness: 0.8 }));
  const cardboard = M(0x9a7b52, 0.9);
  const rr = rand(13);
  for (const [i, y] of [1.0, 1.85].entries()) {
    for (let k = 0; k < 3; k++) {
      const w = 0.5 + rr() * 0.2;
      const hgt = 0.35 + rr() * 0.2;
      const x = shelfX - 0.9 + k * 0.75;
      const box = new THREE.Mesh(new THREE.BoxGeometry(w, hgt, 0.45), [cardboard, cardboard, cardboard, cardboard, labels[(i * 3 + k) % labels.length]!, cardboard]);
      box.position.set(x, y + hgt / 2 + 0.02, BACK + 0.38);
      g.add(box);
    }
  }
  addTurbo(b, [shelfX - 0.7, 2.86, BACK + 0.35], 1.1, steel, darkSteel);
  addTurbo(b, [shelfX + 0.4, 2.86, BACK + 0.35], 1.4, steel, darkSteel);
  for (let k = 0; k < 4; k++) b.add(new THREE.CylinderGeometry(0.11, 0.11, 0.22, 16), [M(0xd0d0d0), M(0xffb020)][k % 2]!, [shelfX - 1 + k * 0.6, 0.28, BACK + 0.35]);

  // Red rolling tool chest left of the bench.
  b.add(new THREE.BoxGeometry(1.5, 1.05, 0.62), red, [-5.3, 0.62, BACK + 0.4]);
  b.add(new THREE.BoxGeometry(1.5, 0.45, 0.55), red, [-5.3, 1.38, BACK + 0.38]);
  for (let i = 0; i < 6; i++) b.add(new THREE.BoxGeometry(1.2, 0.025, 0.03), chrome, [-5.3, 0.25 + i * 0.16, BACK + 0.72]);
  for (let i = 0; i < 3; i++) b.add(new THREE.BoxGeometry(1.2, 0.02, 0.03), chrome, [-5.3, 1.25 + i * 0.12, BACK + 0.66]);
  for (const x of [-5.95, -4.65]) b.add(new THREE.CylinderGeometry(0.05, 0.05, 0.04, 12), rubber, [x, 0.05, BACK + 0.65], [Math.PI / 2, 0, 0]);
  // Posters.
  const poster = new THREE.Mesh(new THREE.PlaneGeometry(0.9, 1.25), new THREE.MeshBasicMaterial({ map: dynoPoster() }));
  poster.position.set(-8.3, 2.3, BACK + 0.02);
  g.add(poster);
  const flag = new THREE.Mesh(new THREE.PlaneGeometry(1.8, 1.0), new THREE.MeshBasicMaterial({ map: signTexture([
    { text: 'KING OF DIESEL', size: 92, color: '#121316', y: 100 }, { text: 'MALAYA DRAGWAY', size: 56, color: '#121316', y: 190 },
  ], '#ffb020', 512, 256) }));
  flag.position.set(-10.97, 3.2, -4.5);
  flag.rotation.y = Math.PI / 2;
  g.add(flag);

  // ---- left wall (−x): roll-up door, tyre rack ----
  const door = new THREE.Mesh(new THREE.PlaneGeometry(5, 4.2), new THREE.MeshStandardMaterial({ map: corrugatedTexture(), roughness: 0.45, metalness: 0.6 }));
  door.position.set(-W + 0.02, 2.1, 2.2);
  door.rotation.y = Math.PI / 2;
  g.add(door);
  b.add(new THREE.BoxGeometry(0.2, 4.4, 0.2), darkSteel, [-W + 0.1, 2.2, -0.4]);
  b.add(new THREE.BoxGeometry(0.2, 4.4, 0.2), darkSteel, [-W + 0.1, 2.2, 4.8]);
  b.add(new THREE.BoxGeometry(0.4, 0.5, 5.4), darkSteel, [-W + 0.2, 4.45, 2.2]);
  // Tyre stack (flat) and a rack of drag radials standing up.
  const tyre = new THREE.TorusGeometry(0.31, 0.13, 10, 28);
  for (let i = 0; i < 4; i++) b.add(tyre, rubber, [-9.6, 0.13 + i * 0.26, -6.2], [Math.PI / 2, 0, 0]);
  for (let i = 0; i < 4; i++) b.add(tyre, rubber, [-10.3, 0.47, 6.2 + i * 0.36], [0, Math.PI / 2, 0], [1, 1, 1.25]);
  for (let i = 0; i < 4; i++) b.add(new THREE.CylinderGeometry(0.22, 0.22, 0.25, 20), alu, [-10.3, 0.47, 6.2 + i * 0.36], [Math.PI / 2, 0, 0]);
  b.add(new THREE.BoxGeometry(0.6, 0.05, 1.8), darkSteel, [-10.3, 0.1, 6.75]);
  // Floor jack.
  b.add(new THREE.BoxGeometry(0.9, 0.16, 0.36), red, [-7.2, 0.12, 3.4]);
  b.add(new THREE.CylinderGeometry(0.02, 0.02, 1.1, 8), steel, [-7.9, 0.5, 3.4], [0, 0, 1.0]);

  // ---- right wall (+x): engine on a stand, intercooler, nitrous bottles, drums, compressor ----
  addEngineOnStand(b, [8, 0, -4.2], { steel, darkSteel, red, chrome, rubber });
  const fin = new THREE.MeshStandardMaterial({ map: finTexture(), roughness: 0.45, metalness: 0.7 });
  const core = new THREE.Mesh(new THREE.BoxGeometry(0.08, 0.32, 1.15), [alu, alu, alu, alu, alu, alu]);
  core.material = [fin, fin, alu, alu, alu, alu];
  core.position.set(W - 0.25, 0.85, 0.6);
  core.rotation.z = 0.12;
  g.add(core);
  for (const z of [0.0, 1.2]) b.add(new THREE.BoxGeometry(0.1, 0.32, 0.12), alu, [W - 0.25, 0.85, z]);
  for (let i = 0; i < 3; i++) {
    b.add(new THREE.CylinderGeometry(0.1, 0.1, 0.9, 18), blue, [W - 0.35, 0.47, -1.8 + i * 0.26]);
    b.add(new THREE.CylinderGeometry(0.025, 0.025, 0.1, 8), chrome, [W - 0.35, 0.97, -1.8 + i * 0.26]);
  }
  b.add(new THREE.BoxGeometry(0.12, 0.05, 0.9), darkSteel, [W - 0.2, 0.7, -1.54]);
  for (const [z, c] of [[6.6, 0x1f4fbf], [7.4, 0xb3141b]] as const) {
    b.add(new THREE.CylinderGeometry(0.29, 0.29, 0.88, 22), M(c, 0.4, 0.4), [W - 0.6, 0.44, z]);
    for (const y of [0.2, 0.68]) b.add(new THREE.TorusGeometry(0.29, 0.015, 6, 22), darkSteel, [W - 0.6, y, z], [Math.PI / 2, 0, 0]);
  }
  b.add(new THREE.CylinderGeometry(0.28, 0.28, 1.1, 20), red, [W - 0.6, 0.45, -7], [Math.PI / 2, 0, 0]);
  b.add(new THREE.BoxGeometry(0.4, 0.3, 0.3), darkSteel, [W - 0.6, 0.85, -7]);
  // Exhaust pipes lying along the wall.
  const bend = new THREE.CatmullRomCurve3([new THREE.Vector3(0, 0, 0), new THREE.Vector3(1.4, 0, 0), new THREE.Vector3(1.9, 0, 0.3), new THREE.Vector3(2.1, 0, 0.9)]);
  const pipe = new THREE.TubeGeometry(bend, 24, 0.05, 12, false);
  b.add(pipe, chrome, [W - 3.2, 0.06, 3.2], [0, 0.4, 0]);
  b.add(pipe, chrome, [W - 3.4, 0.06, 3.5], [0, 0.55, 0]);
  b.add(new THREE.CylinderGeometry(0.05, 0.05, 2.4, 12), chrome, [W - 1.6, 0.06, 4.6], [0, 0, Math.PI / 2]);

  // ---- front wall (behind the camera most of the time): a second door and a window band ----
  const window = new THREE.Mesh(new THREE.PlaneGeometry(10, 0.9), new THREE.MeshBasicMaterial({ color: 0x1a2338 }));
  window.position.set(0, 3.6, FRONT - 0.02);
  window.rotation.y = Math.PI;
  g.add(window);

  if (quality === 'low') {
    // Keep the cheap version lean: no clutter on the shelves' far ends.
  }
  b.build(g);
  return g;
}

function addTurbo(b: Batch, p: [number, number, number], s: number, steel: THREE.Material, dark: THREE.Material) {
  const [x, y, z] = p;
  // Compressor housing (snail) facing +z, turbine housing behind it, centre cartridge between.
  b.add(new THREE.TorusGeometry(0.085 * s, 0.05 * s, 10, 20), steel, [x, y + 0.05 * s, z + 0.05 * s]);
  b.add(new THREE.CylinderGeometry(0.06 * s, 0.07 * s, 0.1 * s, 18), steel, [x, y + 0.05 * s, z + 0.1 * s], [Math.PI / 2, 0, 0]);
  b.add(new THREE.CylinderGeometry(0.05 * s, 0.05 * s, 0.12 * s, 14), dark, [x, y + 0.05 * s, z - 0.03 * s], [Math.PI / 2, 0, 0]);
  b.add(new THREE.TorusGeometry(0.075 * s, 0.045 * s, 10, 20), dark, [x, y + 0.05 * s, z - 0.12 * s]);
  b.add(new THREE.BoxGeometry(0.06 * s, 0.12 * s, 0.06 * s), steel, [x + 0.13 * s, y + 0.1 * s, z + 0.05 * s]);
}

function addEngineOnStand(b: Batch, p: [number, number, number], m: Record<'steel' | 'darkSteel' | 'red' | 'chrome' | 'rubber', THREE.Material>) {
  const [x, y, z] = p;
  // Stand: T base on casters, upright, mounting head.
  b.add(new THREE.BoxGeometry(1.1, 0.07, 0.08), m.red, [x, y + 0.08, z]);
  b.add(new THREE.BoxGeometry(0.08, 0.07, 0.9), m.red, [x - 0.5, y + 0.08, z]);
  b.add(new THREE.BoxGeometry(0.08, 0.95, 0.08), m.red, [x - 0.5, y + 0.55, z]);
  for (const [dx, dz] of [[0.5, 0], [-0.5, 0.42], [-0.5, -0.42]]) b.add(new THREE.CylinderGeometry(0.05, 0.05, 0.05, 10), m.rubber, [x + dx!, y + 0.04, z + dz!], [Math.PI / 2, 0, 0]);
  // 1KD block, head, valve cover, sump, timing cover, turbo and manifold.
  const ex = x + 0.05;
  const ey = y + 1.0;
  b.add(new THREE.BoxGeometry(0.75, 0.42, 0.5), m.darkSteel, [ex, ey, z]);
  b.add(new THREE.BoxGeometry(0.75, 0.16, 0.46), m.steel, [ex, ey + 0.29, z]);
  b.add(new THREE.BoxGeometry(0.72, 0.1, 0.34), m.red, [ex, ey + 0.42, z]);
  b.add(new THREE.BoxGeometry(0.7, 0.18, 0.44), m.darkSteel, [ex, ey - 0.3, z]);
  b.add(new THREE.BoxGeometry(0.06, 0.5, 0.48), m.steel, [ex + 0.4, ey + 0.05, z]);
  for (let i = 0; i < 4; i++) b.add(new THREE.CylinderGeometry(0.03, 0.03, 0.14, 8), m.chrome, [ex - 0.26 + i * 0.17, ey + 0.16, z + 0.3], [Math.PI / 2, 0, 0]);
  addTurbo(b, [ex + 0.05, ey + 0.05, z + 0.42], 1.3, m.steel, m.darkSteel);
  b.add(new THREE.BoxGeometry(0.08, 0.08, 0.3), m.steel, [ex - 0.45, ey, z], [0, 0, 0]);
}
