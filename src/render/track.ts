import * as THREE from 'three';
import { setOccluder } from './post';
import { Batch } from './batch';
import { BoardFace, rubberTexture } from './textures';
import { AD_COUNT, adTexture, asphaltMaps, chainLinkTexture, concreteTexture, distanceBoard, finishBanner, towerTexture } from './track-textures';

export const LANE_Z = { player: 2.75, rival: -2.75 };
const START = -80;
const END = 660;
const LEN = END - START;
const HALF_W = 6.3;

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

/** Concrete jersey barrier profile (metres): 0.61 m base, 0.81 m tall, the shape real drag strips use. */
function jerseyGeometry(length: number, twoSided = false): THREE.BufferGeometry {
  const s = new THREE.Shape();
  const pts: [number, number][] = twoSided
    ? [[-0.3, 0], [-0.3, 0.075], [-0.125, 0.33], [-0.075, 0.81], [0.075, 0.81], [0.125, 0.33], [0.3, 0.075], [0.3, 0]]
    : [[0, 0], [0, 0.075], [0.175, 0.33], [0.23, 0.81], [0.38, 0.81], [0.435, 0.33], [0.61, 0.075], [0.61, 0]];
  s.moveTo(...pts[0]!);
  for (const p of pts.slice(1)) s.lineTo(...p);
  const g = new THREE.ExtrudeGeometry(s, { depth: length, bevelEnabled: false });
  // Extrusion along +x; profile u points away from the track (−z).
  g.rotateY(Math.PI / 2);
  return g;
}

/** Night drag strip: concrete launch pad, rubbered lanes, jersey barriers with boards, catch fence, tower and stands. */
export function buildTrack(quality: 'low' | 'medium' | 'high'): Track {
  const group = new THREE.Group();
  const batch = new Batch();
  const hi = quality !== 'low';

  // ---- sky dome: deep blue overhead, warm town glow on the horizon behind the stands ----
  const sky = new THREE.Mesh(
    new THREE.SphereGeometry(1400, 32, 16),
    new THREE.ShaderMaterial({
      side: THREE.BackSide, depthWrite: false, fog: false,
      vertexShader: 'varying vec3 vD; void main(){ vD = normalize(position); gl_Position = projectionMatrix * modelViewMatrix * vec4(position,1.0); }',
      fragmentShader: `varying vec3 vD; void main(){
        float h = max(vD.y, 0.0);
        vec3 top = vec3(0.012, 0.016, 0.04);
        vec3 hor = vec3(0.09, 0.07, 0.07);
        vec3 c = mix(hor, top, pow(h, 0.45));
        // Town glow low on the horizon, strongest behind the stands (−z).
        float glow = exp(-h * 14.0) * (0.55 + 0.45 * max(0.0, -vD.z));
        c += vec3(0.22, 0.12, 0.05) * glow;
        if (vD.y < 0.0) c = hor * 0.5;
        gl_FragColor = vec4(c, 1.0);
        #include <colorspace_fragment>
      }`,
    }),
  );
  sky.renderOrder = -10;
  group.add(sky);
  if (hi) {
    const n = 500;
    const pos = new Float32Array(n * 3);
    const r = rngLocal(17);
    for (let i = 0; i < n; i++) {
      const az = r() * Math.PI * 2;
      const el = 0.12 + Math.pow(r(), 0.7) * 1.3;
      pos.set([Math.cos(az) * Math.cos(el) * 1300, Math.sin(el) * 1300, Math.sin(az) * Math.cos(el) * 1300], i * 3);
    }
    const sg = new THREE.BufferGeometry();
    sg.setAttribute('position', new THREE.BufferAttribute(pos, 3));
    group.add(new THREE.Points(sg, new THREE.PointsMaterial({ color: 0xc8d0ff, size: 1.6, sizeAttenuation: false, fog: false, transparent: true, opacity: 0.7 })));
  }

  // ---- surfaces ----
  const { map: aMap, rough: aRough, normal: aNormal } = asphaltMaps();
  // Slightly less rough than before plus a grain normal map: the floodlights now streak across the strip.
  const asphaltMat = new THREE.MeshStandardMaterial({
    map: aMap, roughnessMap: aRough, roughness: 0.86, metalness: 0,
    normalMap: quality === 'low' ? null : aNormal, normalScale: new THREE.Vector2(0.6, 0.6),
  });
  const surface = (x0: number, x1: number, z0: number, z1: number, mat: THREE.MeshStandardMaterial, tile: number, y = 0) => {
    const g = new THREE.PlaneGeometry(x1 - x0, z1 - z0);
    const uv = g.getAttribute('uv') as THREE.BufferAttribute;
    for (let i = 0; i < uv.count; i++) uv.setXY(i, (uv.getX(i) * (x1 - x0) + x0) / tile, (uv.getY(i) * (z1 - z0)) / tile);
    const m = new THREE.Mesh(g, mat);
    m.rotation.x = -Math.PI / 2;
    m.position.set((x0 + x1) / 2, y, (z0 + z1) / 2);
    group.add(m);
    return m;
  };
  surface(START, -25, -HALF_W, HALF_W, asphaltMat, 8);
  surface(100, END, -HALF_W, HALF_W, asphaltMat, 8);
  // First 100 m is a concrete launch pad, like most strips.
  surface(-25, 100, -HALF_W, HALF_W, new THREE.MeshStandardMaterial({ map: concreteTexture(), roughness: 0.82 }), 4);
  // Rubber laydown: dark tyre tracks from the line downtrack.
  const rubber = new THREE.Mesh(
    new THREE.PlaneGeometry(260, 16),
    new THREE.MeshStandardMaterial({ map: rubberTexture(), transparent: true, roughness: 0.42, depthWrite: false, polygonOffset: true, polygonOffsetFactor: -1 }),
  );
  rubber.rotation.x = -Math.PI / 2;
  rubber.position.set(-60 + 130, 0.004, 0);
  group.add(rubber);
  // Burnout box: wet, dark, shiny where the water is.
  const wet = new THREE.MeshStandardMaterial({ color: 0x0c0d0f, roughness: 0.12, metalness: 0, transparent: true, opacity: 0.85, depthWrite: false, polygonOffset: true, polygonOffsetFactor: -2 });
  for (const z of [LANE_Z.player, LANE_Z.rival]) surface(-24, -6.5, z - 2.2, z + 2.2, wet, 4, 0.005);
  // Ground outside the strip.
  surface(START - 300, END + 300, HALF_W + 0.3, 220, new THREE.MeshStandardMaterial({ color: 0x15180f, roughness: 1 }), 50, -0.02);
  surface(START - 300, END + 300, -260, -HALF_W - 0.6, new THREE.MeshStandardMaterial({ color: 0x141414, roughness: 1 }), 50, -0.02);

  // ---- paint ----
  const white = new THREE.MeshBasicMaterial({ color: 0xd9d9d2 });
  const yellow = new THREE.MeshBasicMaterial({ color: 0xd9a21a });
  const line = (x: number, z: number, w: number, d: number, mat: THREE.Material) =>
    batch.add(new THREE.PlaneGeometry(w, d), mat, [x, 0.007, z], [-Math.PI / 2, 0, 0]);
  line(START + LEN / 2, HALF_W - 0.25, LEN, 0.12, white);
  line(START + LEN / 2, -HALF_W + 0.25, LEN, 0.12, white);
  line(-27, 0, 52, 0.12, white);
  for (const z of [LANE_Z.player, LANE_Z.rival]) {
    line(0, z, 0.15, 5.0, white); // start line
    line(-0.6, z, 0.08, 5.0, white); // pre-stage reference
    // Lane centre guide stripes for the first 60 ft.
    for (let x = 1; x < 18; x += 3) line(x, z, 1.5, 0.1, yellow);
  }
  line(402.336, 0, 0.6, HALF_W * 2 - 0.4, white);
  line(201.168, 0, 0.3, HALF_W * 2 - 0.4, white);
  for (const x of [18.288, 100.584, 304.8]) {
    line(x, HALF_W - 0.6, 0.15, 0.7, white);
    line(x, -HALF_W + 0.6, 0.15, 0.7, white);
  }

  // ---- barriers ----
  const concrete = new THREE.MeshStandardMaterial({ color: 0x9a9893, roughness: 0.88 });
  const far = new THREE.Mesh(jerseyGeometry(LEN), concrete);
  far.position.set(START, 0, -HALF_W);
  group.add(far);
  const centre = new THREE.Mesh(jerseyGeometry(END - 25, true), concrete);
  centre.position.set(25, 0, 0);
  setOccluder(centre);
  group.add(centre);
  // Near side: the same barrier, mirrored (the cameras now ride inside the strip).
  const near = new THREE.Mesh(jerseyGeometry(LEN), concrete);
  near.position.set(END, 0, HALF_W);
  near.rotation.y = Math.PI;
  group.add(near);
  // Reflector stripe along the far barrier top so speed reads at a glance.
  const stripeMat = new THREE.MeshBasicMaterial({ color: 0xffb020 });
  for (let x = START; x < END; x += 12) {
    batch.add(new THREE.PlaneGeometry(4, 0.06), stripeMat, [x, 0.74, -HALF_W - 0.22], [-0.08, 0, 0]);
    batch.add(new THREE.PlaneGeometry(4, 0.06), stripeMat, [x + 6, 0.74, HALF_W + 0.22], [0, Math.PI, 0]);
  }
  // Advertising boards on the far barrier (fictional brands).
  const adMats = Array.from({ length: AD_COUNT }, (_, i) => new THREE.MeshBasicMaterial({ map: adTexture(i), toneMapped: true }));
  let k = 0;
  for (let x = -40; x < 520; x += 7.5) {
    batch.add(new THREE.PlaneGeometry(6, 0.42), adMats[k++ % AD_COUNT]!, [x, 0.56, -HALF_W - 0.19], [-0.1, 0, 0]);
    batch.add(new THREE.PlaneGeometry(6, 0.42), adMats[(k + 3) % AD_COUNT]!, [x + 3.5, 0.56, HALF_W + 0.19], [0, Math.PI, 0]);
  }
  // Catch fence on top of the far barrier.
  const link = chainLinkTexture();
  link.repeat.set(LEN / 0.5, 3.2 / 0.5);
  // Blended rather than alpha-tested: with mipmaps the mesh fades to a fine haze at distance instead of shimmering.
  const fence = new THREE.Mesh(new THREE.PlaneGeometry(LEN, 3.2), new THREE.MeshBasicMaterial({ map: link, transparent: true, depthWrite: false, side: THREE.DoubleSide, color: 0x6a6e74 }));
  fence.position.set(START + LEN / 2, 0.81 + 1.6, -HALF_W - 0.33);
  group.add(fence);
  // Near fence: right next to the camera, so it is kept faint or its mesh reads as coarse diamonds.
  const fenceNear = new THREE.Mesh(fence.geometry, new THREE.MeshBasicMaterial({ map: link, transparent: true, opacity: 0.35, depthWrite: false, side: THREE.DoubleSide, color: 0x6a6e74 }));
  fenceNear.position.set(fence.position.x, fence.position.y, HALF_W + 0.33);
  group.add(fenceNear);
  const steel = new THREE.MeshStandardMaterial({ color: 0x5c5f63, roughness: 0.5, metalness: 0.7 });
  for (const zf of [-HALF_W - 0.33, HALF_W + 0.33]) {
    for (let x = START; x <= END; x += 4) batch.add(new THREE.CylinderGeometry(0.03, 0.03, 3.3, 6), steel, [x, 0.81 + 1.65, zf]);
    batch.add(new THREE.CylinderGeometry(0.025, 0.025, LEN, 6), steel, [START + LEN / 2, 4.0, zf], [0, 0, Math.PI / 2]);
  }

  // ---- staging beams and timing blocks ----
  const beamBox = new THREE.MeshStandardMaterial({ color: 0x1a1a1c, roughness: 0.6 });
  const beamLens = new THREE.MeshBasicMaterial({ color: 0xffcc33 });
  for (const zl of [LANE_Z.player, LANE_Z.rival]) {
    for (const side of [1, -1]) {
      const z = zl + side * 2.55;
      for (const x of [-0.18, 0]) {
        batch.add(new THREE.BoxGeometry(0.12, 0.18, 0.14), beamBox, [x, 0.12, z]);
        batch.add(new THREE.PlaneGeometry(0.06, 0.06), beamLens, [x, 0.14, z - side * 0.071], [0, side > 0 ? Math.PI : 0, 0]);
      }
      for (const x of [18.288, 100.584, 201.168, 304.8, 402.336]) batch.add(new THREE.BoxGeometry(0.12, 0.18, 0.14), beamBox, [x, 0.12, z]);
    }
  }

  // ---- distance boards behind the far fence ----
  const boardsAt: [number, string, string][] = [[18.288, '60', 'FEET'], [100.584, '330', 'FEET'], [201.168, '1/8', 'MILE'], [304.8, '1000', 'FEET'], [402.336, '1/4', 'MILE']];
  for (const [x, top, bottom] of boardsAt) {
    const b = new THREE.Mesh(new THREE.PlaneGeometry(1.5, 1.9), new THREE.MeshBasicMaterial({ map: distanceBoard(top, bottom) }));
    b.position.set(x, 3.4, -HALF_W - 1.1);
    group.add(b);
    batch.add(new THREE.BoxGeometry(0.12, 3.4, 0.12), steel, [x, 1.7, -HALF_W - 1.15]);
  }

  // ---- finish gantry ----
  const truss = new THREE.MeshStandardMaterial({ color: 0x2b2c30, roughness: 0.5, metalness: 0.6 });
  for (const z of [HALF_W + 0.9, -HALF_W - 0.9]) batch.add(new THREE.BoxGeometry(0.6, 6.6, 0.6), truss, [402.336, 3.3, z]);
  batch.add(new THREE.BoxGeometry(0.7, 0.7, HALF_W * 2 + 2.4), truss, [402.336, 6.5, 0]);
  const banner = new THREE.MeshBasicMaterial({ map: finishBanner(), side: THREE.DoubleSide });
  const ban = new THREE.Mesh(new THREE.PlaneGeometry(HALF_W * 2, 1.25), banner);
  ban.position.set(402.336 - 0.36, 5.6, 0);
  ban.rotation.y = -Math.PI / 2;
  group.add(ban);
  const ban2 = ban.clone();
  ban2.position.x = 402.336 + 0.36;
  group.add(ban2);

  // ---- finish scoreboards ----
  const boards: [BoardFace, BoardFace] = [new BoardFace(), new BoardFace()];
  for (const [i, z] of [[0, 9.2], [1, -9.6]] as const) {
    const b = new THREE.Mesh(new THREE.PlaneGeometry(6, 3), new THREE.MeshBasicMaterial({ map: boards[i].texture, toneMapped: false }));
    b.position.set(425, 6.2, z);
    b.rotation.y = -Math.PI / 2 + (z > 0 ? -0.5 : 0.5);
    group.add(b);
    batch.add(new THREE.BoxGeometry(0.3, 4.8, 0.3), truss, [425.2, 2.4, z]);
  }

  // ---- light poles: pole, cross arm, twin heads, fake light pools ----
  const headMat = new THREE.MeshBasicMaterial({ color: new THREE.Color(1, 0.94, 0.82).multiplyScalar(1.6), toneMapped: false });
  const poolTex = radialTexture('rgba(255,236,200,0.5)');
  const poolMat = new THREE.MeshBasicMaterial({ map: poolTex, transparent: true, blending: THREE.AdditiveBlending, depthWrite: false });
  const step = quality === 'low' ? 60 : 40;
  for (let x = START + 10; x < END; x += step) {
    for (const z of [-HALF_W - 3, HALF_W + 3]) {
      batch.add(new THREE.CylinderGeometry(0.12, 0.2, 15, 8), steel, [x, 7.5, z]);
      batch.add(new THREE.BoxGeometry(0.15, 0.15, 2.6), steel, [x, 14.8, z]);
      for (const dz of [-1.1, 1.1]) batch.add(new THREE.BoxGeometry(0.9, 0.3, 0.7), headMat, [x, 14.6, z + dz], [0.25 * Math.sign(-z), 0, 0]);
      batch.add(new THREE.PlaneGeometry(26, 18), poolMat, [x, 0.012, z > 0 ? 4 : -3], [-Math.PI / 2, 0, 0]);
    }
  }

  // ---- timing tower and grandstand behind the far fence near the start ----
  const towerMats = [0, 1, 2, 3, 4, 5].map((i) => (i === 4 ? new THREE.MeshBasicMaterial({ map: towerTexture() }) : new THREE.MeshStandardMaterial({ color: 0x24252a, roughness: 0.8 })));
  const tower = new THREE.Mesh(new THREE.BoxGeometry(12, 11, 8), towerMats);
  tower.position.set(-14, 5.5, -26);
  group.add(tower);
  const standMat = new THREE.MeshStandardMaterial({ color: 0x45464b, roughness: 0.9 });
  const seatMat = new THREE.MeshStandardMaterial({ color: 0x2a3550, roughness: 0.8 });
  for (let row = 0; row < 8; row++) {
    batch.add(new THREE.BoxGeometry(120, 0.5, 1.4), row % 2 ? standMat : seatMat, [52, 0.4 + row * 0.55, -10.5 - row * 1.4]);
  }
  batch.add(new THREE.BoxGeometry(122, 0.3, 14), standMat, [52, 8.8, -15.5], [0.12, 0, 0]);
  for (let x = -6; x <= 110; x += 12) batch.add(new THREE.CylinderGeometry(0.12, 0.12, 8.4, 6), steel, [x, 4.2, -21.5]);
  const crowdCount = quality === 'low' ? 250 : quality === 'medium' ? 700 : 1100;
  const person = new THREE.CapsuleGeometry(0.2, 0.42, 2, 6);
  const crowd = new THREE.InstancedMesh(person, new THREE.MeshStandardMaterial({ roughness: 0.9 }), crowdCount);
  const m = new THREE.Matrix4();
  const col = new THREE.Color();
  const palette = [0x2d3a4a, 0x5b2a2a, 0x3d3d3d, 0xb08a3a, 0x1f4d3a, 0x6a6a72, 0x8a3a1a, 0xdddddd, 0x111111, 0xc9c2b0];
  // Shirts are capsules; heads are separate spheres in skin tones so the stands read as people, not pegs.
  const heads = new THREE.InstancedMesh(new THREE.SphereGeometry(0.12, 8, 6), new THREE.MeshStandardMaterial({ roughness: 0.8 }), crowdCount);
  const skins = [0x8d5a3b, 0xa86f4c, 0xc68c64, 0x6b4430, 0xe0b08a];
  const cr = rngLocal(23);
  for (let i = 0; i < crowdCount; i++) {
    const row = Math.floor(cr() * 8);
    const x = -6 + cr() * 116;
    const y = 0.95 + row * 0.55 + (cr() - 0.5) * 0.12;
    const z = -10.6 - row * 1.4;
    m.makeTranslation(x, y, z);
    crowd.setMatrixAt(i, m);
    crowd.setColorAt(i, col.setHex(palette[i % palette.length]!).multiplyScalar(0.55 + cr() * 0.5));
    m.makeTranslation(x, y + 0.5, z);
    heads.setMatrixAt(i, m);
    heads.setColorAt(i, col.setHex(skins[Math.floor(cr() * skins.length)]!));
  }
  crowd.scale.set(1, 1, 1);
  group.add(crowd, heads);

  // ---- pits: a row of team canopies and trailers behind the near side ----
  const canopyMats = [0xb3141b, 0x1f4fbf, 0xffb020, 0xe9eaec].map((c) => new THREE.MeshStandardMaterial({ color: c, roughness: 0.8 }));
  const pr = rngLocal(31);
  for (let x = -40; x < 260; x += 14 + pr() * 8) {
    const z = 34 + pr() * 10;
    batch.add(new THREE.BoxGeometry(5, 0.4, 5), canopyMats[Math.floor(pr() * canopyMats.length)]!, [x, 3, z]);
    for (const [dx, dz] of [[-2.3, -2.3], [2.3, -2.3], [-2.3, 2.3], [2.3, 2.3]]) batch.add(new THREE.CylinderGeometry(0.05, 0.05, 3, 4), steel, [x + dx!, 1.5, z + dz!]);
    batch.add(new THREE.BoxGeometry(8, 2.8, 2.5), standMat, [x + 4, 1.4, z + 6]);
  }

  // ---- shutdown: sand trap and catch net ----
  batch.add(new THREE.BoxGeometry(30, 0.3, HALF_W * 2), new THREE.MeshStandardMaterial({ color: 0x6b5a40, roughness: 1 }), [END - 15, 0.05, 0]);
  const net = new THREE.Mesh(new THREE.PlaneGeometry(HALF_W * 2, 4), new THREE.MeshStandardMaterial({ map: (() => { const t = chainLinkTexture(); t.repeat.set(24, 8); return t; })(), alphaTest: 0.45, side: THREE.DoubleSide, color: 0xffb020 }));
  net.position.set(END, 2, 0);
  net.rotation.y = Math.PI / 2;
  group.add(net);

  // ---- tree line on the horizon: rounded canopies (mango, acacia), hazed by distance ----
  if (hi) {
    const n = quality === 'high' ? 360 : 220;
    const blob = new THREE.IcosahedronGeometry(1, 1);
    blob.translate(0, 1, 0);
    const trees = new THREE.InstancedMesh(blob, new THREE.MeshBasicMaterial({ color: 0x10141a, fog: true }), n);
    const tr = rngLocal(41);
    const q = new THREE.Quaternion();
    for (let i = 0; i < n; i++) {
      const far = i % 3 !== 0;
      const w = 6 + tr() * 9;
      m.compose(
        new THREE.Vector3(START - 300 + tr() * (LEN + 600), -2 + tr() * 2, far ? -230 - tr() * 120 : 200 + tr() * 100),
        q.setFromAxisAngle(new THREE.Vector3(0, 1, 0), tr() * 6), new THREE.Vector3(w, 3 + tr() * 4, w * (0.7 + tr() * 0.5)),
      );
      trees.setMatrixAt(i, m);
    }
    group.add(trees);
  }

  batch.build(group);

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

function rngLocal(seed: number) {
  let s = seed;
  return () => {
    s = (s * 16807) % 2147483647;
    return s / 2147483647;
  };
}

function radialTexture(inner: string): THREE.CanvasTexture {
  const c = document.createElement('canvas');
  c.width = c.height = 128;
  const g = c.getContext('2d')!;
  const grd = g.createRadialGradient(64, 64, 0, 64, 64, 64);
  grd.addColorStop(0, inner);
  grd.addColorStop(1, 'rgba(0,0,0,0)');
  g.fillStyle = grd;
  g.fillRect(0, 0, 128, 128);
  const t = new THREE.CanvasTexture(c);
  t.colorSpace = THREE.SRGBColorSpace;
  return t;
}

function buildTree(): Tree {
  const group = new THREE.Group();
  const housing = new THREE.MeshStandardMaterial({ color: 0x111114, roughness: 0.5 });
  const body = new THREE.Mesh(new THREE.BoxGeometry(0.35, 2.4, 0.9), housing);
  body.position.y = 2.2;
  group.add(body);
  const pole = new THREE.Mesh(new THREE.CylinderGeometry(0.07, 0.09, 1.0), new THREE.MeshStandardMaterial({ color: 0x333338, metalness: 0.5, roughness: 0.5 }));
  pole.position.y = 0.5;
  group.add(pole);
  // Visors over each bulb row, like a real tree.
  for (const y of [3.25, 3.08, 2.8, 2.52, 2.24, 1.92, 1.62]) {
    for (const sx of [-1, 1]) {
      const v = new THREE.Mesh(new THREE.BoxGeometry(0.08, 0.02, 0.86), housing);
      v.position.set(sx * 0.21, y + 0.1, 0);
      group.add(v);
    }
  }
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
