import * as THREE from 'three';
import { asphaltTexture, BoardFace, labelTexture, rubberTexture } from './textures';

export const LANE_Z = { player: 2.75, rival: -2.75 };
const START = -60;
const END = 640;

export interface Tree {
  group: THREE.Group;
  set(state: { prestage: [boolean, boolean]; stage: [boolean, boolean]; ambers: number; green: [boolean, boolean]; red: [boolean, boolean] }): void;
}

export interface Track {
  group: THREE.Group;
  tree: Tree;
  boards: [BoardFace, BoardFace];
  dispose(): void;
}

/** Night drag strip. Cheap on purpose: one real light, everything else emissive or baked into textures. */
export function buildTrack(quality: 'low' | 'medium' | 'high'): Track {
  const group = new THREE.Group();
  const len = END - START;

  // ---- surface ----
  const asphalt = asphaltTexture();
  asphalt.repeat.set(len / 6, 16 / 6);
  const ground = new THREE.Mesh(
    new THREE.PlaneGeometry(len, 16),
    new THREE.MeshStandardMaterial({ map: asphalt, roughness: 0.92, metalness: 0, color: 0xffffff }),
  );
  ground.rotation.x = -Math.PI / 2;
  ground.position.set(START + len / 2, 0, 0);
  ground.receiveShadow = false;
  group.add(ground);

  const rubber = new THREE.Mesh(
    new THREE.PlaneGeometry(260, 16),
    new THREE.MeshStandardMaterial({ map: rubberTexture(), transparent: true, roughness: 0.75, depthWrite: false, polygonOffset: true, polygonOffsetFactor: -1 }),
  );
  rubber.rotation.x = -Math.PI / 2;
  rubber.position.set(-60 + 130, 0.004, 0);
  group.add(rubber);

  // Lane lines, start line, finish line.
  const lineMat = new THREE.MeshBasicMaterial({ color: 0xd8d8d0 });
  const addStrip = (x: number, z: number, w: number, d: number, mat: THREE.Material = lineMat) => {
    const m = new THREE.Mesh(new THREE.PlaneGeometry(w, d), mat);
    m.rotation.x = -Math.PI / 2;
    m.position.set(x, 0.006, z);
    group.add(m);
  };
  for (const z of [-5.5, 0, 5.5]) addStrip(START + len / 2, z, len, 0.12);
  addStrip(0, LANE_Z.player, 0.15, 5.2);
  addStrip(0, LANE_Z.rival, 0.15, 5.2);
  addStrip(402.336, 0, 0.6, 11, new THREE.MeshBasicMaterial({ color: 0xffffff }));
  addStrip(201.168, 0, 0.3, 11, new THREE.MeshBasicMaterial({ color: 0x9a9aa6 }));

  // ---- walls ----
  // Far side: full concrete wall. Camera side: a low curb only, so the low side camera sees the cars.
  const concrete = new THREE.MeshStandardMaterial({ color: 0x8b8b88, roughness: 0.85 });
  const farWall = new THREE.Mesh(new THREE.BoxGeometry(len, 1.05, 0.35), concrete);
  farWall.position.set(START + len / 2, 0.52, -6.6);
  group.add(farWall);
  const curb = new THREE.Mesh(new THREE.BoxGeometry(len, 0.22, 0.3), new THREE.MeshStandardMaterial({ color: 0x6d6d6a, roughness: 0.9 }));
  curb.position.set(START + len / 2, 0.11, 6.2);
  group.add(curb);
  const apron = new THREE.Mesh(new THREE.PlaneGeometry(len, 26), new THREE.MeshStandardMaterial({ color: 0x1b1d19, roughness: 1 }));
  apron.rotation.x = -Math.PI / 2;
  apron.position.set(START + len / 2, -0.01, 6.35 + 13);
  group.add(apron);
  // Centre guard wall starts downtrack of the tree.
  const center = new THREE.Mesh(new THREE.BoxGeometry(END - 25, 0.8, 0.3), concrete);
  center.position.set(25 + (END - 25) / 2, 0.4, 0);
  group.add(center);
  // Amber stripe on the outer walls so speed reads at a glance.
  const stripeMat = new THREE.MeshBasicMaterial({ color: 0xffb020 });
  for (let x = START; x < END; x += 12) {
    const stripe = new THREE.Mesh(new THREE.PlaneGeometry(5, 0.12), stripeMat);
    stripe.position.set(x, 0.85, -6.42);
    group.add(stripe);
  }

  // ---- light poles (emissive heads + fake light pools on the asphalt) ----
  const poleMat = new THREE.MeshStandardMaterial({ color: 0x3a3a40, roughness: 0.6, metalness: 0.5 });
  const headMat = new THREE.MeshBasicMaterial({ color: 0xfff1d6 });
  const poolTex = (() => {
    const c = document.createElement('canvas');
    c.width = c.height = 128;
    const g = c.getContext('2d')!;
    const grd = g.createRadialGradient(64, 64, 0, 64, 64, 64);
    grd.addColorStop(0, 'rgba(255,236,200,0.55)');
    grd.addColorStop(1, 'rgba(255,236,200,0)');
    g.fillStyle = grd;
    g.fillRect(0, 0, 128, 128);
    const t = new THREE.CanvasTexture(c);
    t.colorSpace = THREE.SRGBColorSpace;
    return t;
  })();
  const poolMat = new THREE.MeshBasicMaterial({ map: poolTex, transparent: true, blending: THREE.AdditiveBlending, depthWrite: false });
  const step = quality === 'low' ? 60 : 40;
  for (let x = START + 10; x < END; x += step) {
    for (const z of [-9, 30]) {
      const pole = new THREE.Mesh(new THREE.CylinderGeometry(0.12, 0.16, 14, 8), poleMat);
      pole.position.set(x, 7, z);
      group.add(pole);
      const head = new THREE.Mesh(new THREE.BoxGeometry(1.6, 0.35, 0.8), headMat);
      head.position.set(x, 14, z > 0 ? z - 1 : z * 0.88);
      group.add(head);
      const pool = new THREE.Mesh(new THREE.PlaneGeometry(22, 18), poolMat);
      pool.rotation.x = -Math.PI / 2;
      pool.position.set(x, 0.01, z > 0 ? 4 : z * 0.45);
      group.add(pool);
    }
  }

  // ---- grandstand + crowd behind the far wall near the start ----
  const stand = new THREE.Mesh(new THREE.BoxGeometry(120, 4, 10), new THREE.MeshStandardMaterial({ color: 0x24242a, roughness: 0.9 }));
  stand.position.set(30, 2, -16);
  stand.rotation.x = -0.35;
  group.add(stand);
  const crowdCount = quality === 'low' ? 250 : quality === 'medium' ? 600 : 1000;
  const person = new THREE.CapsuleGeometry(0.22, 0.7, 2, 6);
  const crowd = new THREE.InstancedMesh(person, new THREE.MeshStandardMaterial({ roughness: 0.9 }), crowdCount);
  const m = new THREE.Matrix4();
  const col = new THREE.Color();
  const palette = [0x2d3a4a, 0x5b2a2a, 0x3d3d3d, 0xb08a3a, 0x1f4d3a, 0x6a6a72, 0x8a3a1a, 0xdddddd];
  for (let i = 0; i < crowdCount; i++) {
    const x = -28 + Math.random() * 116;
    const row = Math.floor(Math.random() * 6);
    m.makeTranslation(x, 2.0 + row * 0.62, -12.4 - row * 1.4);
    crowd.setMatrixAt(i, m);
    crowd.setColorAt(i, col.setHex(palette[i % palette.length]!).multiplyScalar(0.6 + Math.random() * 0.5));
  }
  group.add(crowd);

  // ---- distance markers ----
  const markers: [number, string][] = [[18.288, '60 FT'], [100.584, '330 FT'], [201.168, '1/8'], [304.8, '1000 FT'], [402.336, '1/4']];
  for (const [x, text] of markers) {
    const sign = new THREE.Mesh(new THREE.PlaneGeometry(2.2, 0.55), new THREE.MeshBasicMaterial({ map: labelTexture(text, { w: 256, h: 64 }) }));
    sign.position.set(x, 0.75, 6.4);
    sign.rotation.y = 0;
    group.add(sign);
    const post = new THREE.Mesh(new THREE.BoxGeometry(0.08, 0.5, 0.08), poleMat);
    post.position.set(x, 0.3, 6.4);
    group.add(post);
  }

  // ---- finish boards ----
  const boards: [BoardFace, BoardFace] = [new BoardFace(), new BoardFace()];
  for (const [i, z] of [[0, 7.6], [1, -7.6]] as const) {
    const b = new THREE.Mesh(new THREE.PlaneGeometry(6, 3), new THREE.MeshBasicMaterial({ map: boards[i].texture, toneMapped: false }));
    b.position.set(420, 5.5, z);
    b.rotation.y = -Math.PI / 2;
    group.add(b);
    const leg = new THREE.Mesh(new THREE.BoxGeometry(0.25, 4.2, 0.25), poleMat);
    leg.position.set(420.1, 2.1, z);
    group.add(leg);
  }

  // ---- timing tree ----
  const tree = buildTree();
  tree.group.position.set(0.8, 0, 0);
  group.add(tree.group);

  return {
    group,
    tree,
    boards,
    dispose() {
      group.traverse((o) => {
        const mesh = o as THREE.Mesh;
        mesh.geometry?.dispose();
        const mat = mesh.material as THREE.Material | THREE.Material[] | undefined;
        (Array.isArray(mat) ? mat : mat ? [mat] : []).forEach((x) => x.dispose());
      });
    },
  };
}

function buildTree(): Tree {
  const group = new THREE.Group();
  const body = new THREE.Mesh(new THREE.BoxGeometry(0.35, 2.4, 0.9), new THREE.MeshStandardMaterial({ color: 0x111114, roughness: 0.5 }));
  body.position.y = 2.2;
  group.add(body);
  const pole = new THREE.Mesh(new THREE.CylinderGeometry(0.07, 0.07, 1.0), new THREE.MeshStandardMaterial({ color: 0x333338 }));
  pole.position.y = 0.5;
  group.add(pole);
  const off = new THREE.Color(0x1d1d20);
  const make = (y: number, z: number, r: number, onColor: number) => {
    const mat = new THREE.MeshBasicMaterial({ color: off, toneMapped: false });
    const s = new THREE.Mesh(new THREE.CircleGeometry(r, 16), mat);
    s.position.set(-0.18, y, z);
    s.rotation.y = -Math.PI / 2;
    group.add(s);
    const s2 = s.clone();
    s2.material = mat;
    s2.position.x = 0.18;
    s2.rotation.y = Math.PI / 2;
    group.add(s2);
    return { mat, on: new THREE.Color(onColor).multiplyScalar(2.2) };
  };
  // Lane 0 (player) bulbs at +z side, lane 1 at -z side.
  const lanes = [0.22, -0.22].map((z) => ({
    pre: make(3.25, z, 0.07, 0xfff3c4),
    stage: make(3.08, z, 0.07, 0xfff3c4),
    ambers: [make(2.8, z, 0.1, 0xffb020), make(2.52, z, 0.1, 0xffb020), make(2.24, z, 0.1, 0xffb020)],
    green: make(1.92, z, 0.11, 0x22c55e),
    red: make(1.62, z, 0.11, 0xef4444),
  }));
  const setBulb = (b: { mat: THREE.MeshBasicMaterial; on: THREE.Color }, on: boolean) => b.mat.color.copy(on ? b.on : off);
  return {
    group,
    set(st) {
      lanes.forEach((l, i) => {
        setBulb(l.pre, st.prestage[i]!);
        setBulb(l.stage, st.stage[i]!);
        l.ambers.forEach((a, k) => setBulb(a, st.ambers > k && !st.green[i] && !st.red[i]));
        setBulb(l.green, st.green[i]!);
        setBulb(l.red, st.red[i]!);
      });
    },
  };
}
