import * as THREE from 'three';
import { GLTFLoader } from 'three/examples/jsm/loaders/GLTFLoader.js';
import { MeshoptDecoder } from 'three/examples/jsm/libs/meshopt_decoder.module.js';
import { beamTexture, contactShadowTexture, contractMaterial, glowTexture, setPaint } from './materials';
import { decalTexture, LIGHT_HEX, liveryUniforms, patchPaint, setLiveryUniforms, TINT_OPACITY, type Livery } from './livery';
import { labelTexture } from './textures';

export interface CarVisual {
  root: THREE.Group;
  /** Wheels + body; set every frame. */
  update(x: number, z: number, wheelAngleDriven: number, wheelAngleFree: number, pitch: number, shake: number): void;
  isPlaceholder: boolean;
  /** Model-space exit of the chosen exhaust, and the direction the gas leaves it. */
  exhaustTip: THREE.Vector3;
  exhaustDir: THREE.Vector3;
  /** Model-space x of the front tyre's leading edge: the point that breaks the stage beam. */
  frontTyreX: number;
  /** Model-space size (length, height, width). */
  size: THREE.Vector3;
  /** Headlight/tail glow strength follows the view angle (bloom on lights only, done with sprites). */
  updateLights(camera: THREE.Camera, brake: boolean, strength?: number): void;
  /** Garage: no headlight pool on the floor. */
  setGarage(on: boolean): void;
  /** Paint, wraps, decals, wheels, tint, lights, stance, exhaust exit, visible parts. */
  applyLivery(l: Livery, visuals: Set<string>): void;
  /** Add-on visuals this model can show cleanly (from data/models.json). */
  supports: Set<string>;
  dispose(): void;
}

interface Lamp { sprite: THREE.Sprite; dir: 1 | -1; base: number; brake: boolean }

/** Contact shadow, lamp glows and headlight pool. Shared by real models and blockouts. */
function addExtras(root: THREE.Group, chassisInner: THREE.Object3D, size: THREE.Vector3, front: THREE.Vector3[], rear: THREE.Vector3[]): Lamp[] {
  const shadow = new THREE.Mesh(
    new THREE.PlaneGeometry(size.x + 0.7, size.z + 0.55),
    new THREE.MeshBasicMaterial({ color: 0x000000, alphaMap: contactShadowTexture(), transparent: true, opacity: 0.85, depthWrite: false }),
  );
  shadow.rotation.x = -Math.PI / 2;
  shadow.position.y = 0.012;
  shadow.renderOrder = 1;
  root.add(shadow);
  const beam = new THREE.Mesh(
    new THREE.PlaneGeometry(16, 7),
    new THREE.MeshBasicMaterial({ map: beamTexture(), transparent: true, opacity: 0.32, blending: THREE.AdditiveBlending, depthWrite: false }),
  );
  beam.name = 'beam';
  beam.rotation.x = -Math.PI / 2;
  beam.position.set(size.x / 2 + 8, 0.015, 0);
  beam.renderOrder = 2;
  root.add(beam);
  const lamps: Lamp[] = [];
  const make = (p: THREE.Vector3, color: number, scale: number, dir: 1 | -1, brake: boolean) => {
    const sp = new THREE.Sprite(new THREE.SpriteMaterial({ map: glowTexture(), color, blending: THREE.AdditiveBlending, depthWrite: false, transparent: true }));
    sp.position.copy(p);
    sp.scale.setScalar(scale);
    sp.renderOrder = 3;
    chassisInner.add(sp);
    lamps.push({ sprite: sp, dir, base: scale, brake });
  };
  for (const p of front) make(p, 0xfff1dc, 1.5, 1, false);
  for (const p of rear) make(p, 0xff2a18, 0.7, -1, true);
  return lamps;
}

const _fwd = new THREE.Vector3();
const _to = new THREE.Vector3();
const _wp = new THREE.Vector3();
function glowUpdate(root: THREE.Object3D, lamps: Lamp[], camera: THREE.Camera, brake: boolean, strength: number) {
  _fwd.set(1, 0, 0).applyQuaternion(root.quaternion);
  for (const l of lamps) {
    l.sprite.getWorldPosition(_wp);
    _to.copy(camera.position).sub(_wp).normalize();
    const facing = Math.max(0, _fwd.dot(_to) * l.dir);
    const k = 0.015 + 0.985 * Math.pow(facing, 1.6);
    const boost = l.brake && brake ? 1.8 : 1;
    l.sprite.scale.setScalar(l.base * (0.5 + 0.5 * k) * boost * (0.5 + 0.5 * strength));
    (l.sprite.material as THREE.SpriteMaterial).opacity = Math.min(1, k * (l.brake ? 0.55 : 0.9) * boost * strength);
  }
}

const WHEEL_NAMES = ['wheel_fl', 'wheel_fr', 'wheel_rl', 'wheel_rr'] as const;
const CHROME = () => new THREE.MeshStandardMaterial({ color: 0xd8d8d8, metalness: 1, roughness: 0.12, envMapIntensity: 1.3 });

/** Exits, add-on parts and the materials a livery touches. Real models fill all of it; blockouts some. */
interface Fitment {
  paint: THREE.MeshPhysicalMaterial[];
  rims: THREE.MeshStandardMaterial[];
  glass: THREE.MeshPhysicalMaterial[];
  headLenses: THREE.MeshPhysicalMaterial[];
  exits: Partial<Record<'rear' | 'side' | 'stack', { tip: THREE.Vector3; dir: THREE.Vector3; mesh?: THREE.Object3D }>>;
  addons: Partial<Record<'fmic' | 'cage', THREE.Object3D>>;
}

interface RigParts {
  root: THREE.Group;
  chassis: THREE.Group;
  inner: THREE.Group;
  wheels: THREE.Object3D[];
  rearAxleX: number;
  frontTyreX: number;
  size: THREE.Vector3;
  fit: Fitment;
  supports: Set<string>;
}

function makeRig(parts: RigParts, placeholder: boolean, driveFront: boolean, driveRear: boolean, lamps: Lamp[]): CarVisual {
  const { root, chassis, inner, wheels, rearAxleX, fit } = parts;
  const uniforms = liveryUniforms();
  for (const m of fit.paint) patchPaint(m, uniforms);
  // Decal rectangle on the doors, between the wheel arches.
  const wx = wheels.map((w) => w.position.x);
  const wr = Math.max(0.3, ...wheels.map((w) => new THREE.Box3().setFromObject(w).getSize(new THREE.Vector3()).y / 2));
  const frontX = Math.max(...wx) - wr * 1.25;
  const rearX = Math.min(...wx) + wr * 1.3;
  uniforms.uDecalRect.value.set(rearX, frontX, wr * 1.35, wr * 1.35 + (frontX - rearX) * 0.31);
  uniforms.uBounds.value.set(-parts.size.x / 2, parts.size.x / 2, 0, parts.size.y);
  uniforms.uSplitY.value = wr * 1.75;
  let decal: THREE.CanvasTexture | null = null;
  let rideY = 0;
  let camber = 0;
  const exhaustTip = new THREE.Vector3();
  const exhaustDir = new THREE.Vector3(-1, 0, 0);
  const tmp = new THREE.Matrix4();
  // Pitch about the rear axle: the body squats at the back and lifts the nose on launch.
  const vis: CarVisual = {
    root,
    isPlaceholder: placeholder,
    exhaustTip,
    exhaustDir,
    frontTyreX: parts.frontTyreX,
    size: parts.size,
    supports: parts.supports,
    updateLights(camera, brake, strength = 1) {
      glowUpdate(root, lamps, camera, brake, strength);
    },
    setGarage(on) {
      const beam = root.getObjectByName('beam');
      if (beam) beam.visible = !on;
    },
    update(x, z, wDriven, wFree, pitch, shake) {
      root.position.set(x, 0, z);
      chassis.position.set(rearAxleX, rideY + shake, 0);
      chassis.rotation.z = pitch;
      wheels.forEach((w, i) => {
        const front = i < 2;
        const driven = front ? driveFront : driveRear;
        w.rotation.z = -(driven ? wDriven : wFree);
        // Negative camber: tops of the tyres lean in toward the body.
        w.rotation.x = -Math.sign(w.position.z) * camber;
      });
      // Decals and wraps are drawn in body space, so they follow the body exactly this frame.
      inner.updateWorldMatrix(true, false);
      uniforms.uCarInv.value.copy(tmp.copy(inner.matrixWorld).invert());
    },
    applyLivery(l, visuals) {
      const s = parts.supports;
      for (const m of fit.paint) setPaint(m, l.paint);
      setLiveryUniforms(uniforms, {
        ...l,
        twoTone: s.has('twoTone') ? l.twoTone : null,
        wrap: s.has('wrap') ? l.wrap : 'none',
        sponsors: s.has('sponsors') && l.sponsors,
        number: s.has('number') ? l.number : null,
      });
      if (uniforms.uDecalOn.value > 0.5) {
        decal = decalTexture(l, decal ?? undefined);
        uniforms.uDecal.value = decal;
      }
      if (s.has('rimColor')) for (const m of fit.rims) m.color.set(l.rimColor);
      if (s.has('tint')) {
        const op = TINT_OPACITY[Math.max(0, Math.min(3, l.tint))]!;
        for (const m of fit.glass) m.opacity = op;
      }
      const lc = s.has('lightColor') ? LIGHT_HEX[l.lightColor] : LIGHT_HEX.halogen;
      for (const m of fit.headLenses) m.emissive.setHex(lc);
      for (const lp of lamps) if (lp.dir === 1) (lp.sprite.material as THREE.SpriteMaterial).color.setHex(lc);
      const lowered = visuals.has('coilovers') || visuals.has('lower30');
      rideY = !s.has('ride') || !lowered ? 0 : -0.03 + (visuals.has('coilovers') ? Math.max(-60, Math.min(0, l.rideMm)) / 1000 : 0);
      camber = s.has('camber') ? (Math.max(0, Math.min(5, -l.camberDeg)) * Math.PI) / 180 : 0;
      // Exhaust exit: rear (stock), side exit or hood stack. Smoke comes out of the one in use.
      const want = l.exhaustExit === 'side' && s.has('exhaustSide') ? 'side' : l.exhaustExit === 'stack' && s.has('exhaustStack') ? 'stack' : 'rear';
      for (const [k, e] of Object.entries(fit.exits)) if (e?.mesh) e.mesh.visible = k === want;
      const exit = fit.exits[want] ?? fit.exits.rear!;
      exhaustTip.copy(exit.tip);
      exhaustDir.copy(exit.dir);
      if (fit.addons.fmic) fit.addons.fmic.visible = s.has('fmic') && visuals.has('fmic');
      if (fit.addons.cage) fit.addons.cage.visible = s.has('cage') && visuals.has('cage');
    },
    dispose() {
      root.traverse((o) => {
        const m = o as THREE.Mesh;
        m.geometry?.dispose();
        const mat = m.material as THREE.Material | THREE.Material[] | undefined;
        (Array.isArray(mat) ? mat : mat ? [mat] : []).forEach((x) => x.dispose());
      });
      decal?.dispose();
    },
  };
  return vis;
}

/** Gray blockout with a visible PLACEHOLDER label. Never presented as finished art. */
export function buildBlockout(lengthM: number, wheelRadius: number, wheelbase: number, driveFront: boolean, driveRear: boolean, tint = 0x8a8a90): CarVisual {
  const root = new THREE.Group();
  const chassis = new THREE.Group();
  root.add(chassis);
  const inner = new THREE.Group();
  chassis.add(inner);
  const rearAxleX = -wheelbase / 2;
  inner.position.x = -rearAxleX;
  const mat = new THREE.MeshPhysicalMaterial({ name: 'paint', color: tint, roughness: 0.55, metalness: 0.1 });
  const body = new THREE.Mesh(new THREE.BoxGeometry(lengthM, 0.95, 1.85), mat);
  body.position.y = wheelRadius + 0.45;
  inner.add(body);
  const cabin = new THREE.Mesh(new THREE.BoxGeometry(lengthM * 0.58, 0.72, 1.7), mat);
  cabin.position.set(-lengthM * 0.08, wheelRadius + 1.28, 0);
  inner.add(cabin);
  const glass = new THREE.Mesh(new THREE.BoxGeometry(lengthM * 0.56, 0.5, 1.72), new THREE.MeshStandardMaterial({ color: 0x1a1d22, roughness: 0.15 }));
  glass.position.copy(cabin.position).y += 0.05;
  inner.add(glass);
  const label = new THREE.Sprite(new THREE.SpriteMaterial({ map: labelTexture('PLACEHOLDER'), depthTest: false }));
  label.scale.set(1.6, 0.4, 1);
  label.position.set(0, wheelRadius + 2.0, 0);
  inner.add(label);
  const wheels: THREE.Object3D[] = [];
  const tyre = new THREE.MeshStandardMaterial({ color: 0x151517, roughness: 0.9 });
  const rim = new THREE.MeshStandardMaterial({ color: 0x9a9aa0, metalness: 0.8, roughness: 0.3 });
  for (const [i, [wx, wz]] of ([[wheelbase / 2, 0.8], [wheelbase / 2, -0.8], [-wheelbase / 2, 0.8], [-wheelbase / 2, -0.8]] as const).entries()) {
    const w = new THREE.Group();
    const t = new THREE.Mesh(new THREE.CylinderGeometry(wheelRadius, wheelRadius, 0.27, 20), tyre);
    t.rotation.x = Math.PI / 2;
    w.add(t);
    // Spokes so the spin is visible.
    for (let k = 0; k < 3; k++) {
      const s = new THREE.Mesh(new THREE.BoxGeometry(wheelRadius * 1.5, 0.08, 0.29), rim);
      s.rotation.z = (k * Math.PI) / 3;
      w.add(s);
    }
    w.position.set(wx, wheelRadius, wz);
    w.name = WHEEL_NAMES[i]!;
    root.add(w);
    wheels.push(w);
  }
  const h = wheelRadius + 0.62;
  const size = new THREE.Vector3(lengthM, wheelRadius + 1.65, 1.85);
  const lamps = addExtras(root, inner, size,
    [new THREE.Vector3(lengthM / 2 + 0.03, h, 0.65), new THREE.Vector3(lengthM / 2 + 0.03, h, -0.65)],
    [new THREE.Vector3(-lengthM / 2 - 0.03, h, 0.72), new THREE.Vector3(-lengthM / 2 - 0.03, h, -0.72)]);
  const fit: Fitment = {
    paint: [mat], rims: [rim], glass: [], headLenses: [],
    exits: { rear: { tip: new THREE.Vector3(-lengthM / 2, 0.35, 0.6), dir: new THREE.Vector3(-1, 0, 0) } },
    addons: {},
  };
  return makeRig({ root, chassis, inner, wheels, rearAxleX, frontTyreX: wheelbase / 2 + wheelRadius, size, fit, supports: new Set(['paint', 'rimColor']) }, true, driveFront, driveRear, lamps);
}

/** First hit of a ray against the car body (glass and lamps ignored). */
function castBody(meshes: THREE.Mesh[], from: THREE.Vector3, dir: THREE.Vector3): THREE.Intersection | null {
  const rc = new THREE.Raycaster(from, dir.clone().normalize(), 0, 20);
  const hits = rc.intersectObjects(meshes, false);
  return hits[0] ?? null;
}

const matName = (hit: THREE.Intersection) => {
  const m = (hit.object as THREE.Mesh).material;
  const mat = Array.isArray(m) ? m[hit.face?.materialIndex ?? 0] : m;
  return (mat as THREE.Material | undefined)?.name ?? '';
};

/**
 * Side exit, hood stack, front-mount intercooler and roll cage, placed by ray casts against this model so they
 * sit on its real surfaces. Only shown where data/models.json lists them as checked for the model.
 */
function buildFitment(inner: THREE.Group, solid: THREE.Mesh[], wheels: THREE.Object3D[], glassNode: THREE.Object3D | undefined, size: THREE.Vector3, rearTip: THREE.Vector3): Fitment['exits'] & { addons: Fitment['addons'] } {
  const exits: Fitment['exits'] = { rear: { tip: rearTip, dir: new THREE.Vector3(-1, 0, 0) } };
  const addons: Fitment['addons'] = {};
  const chrome = CHROME();
  const frontAxle = Math.max(...wheels.map((w) => w.position.x));
  const rearAxle = Math.min(...wheels.map((w) => w.position.x));
  const wr = new THREE.Box3().setFromObject(wheels[0]!).getSize(new THREE.Vector3()).y / 2;
  const toInner = (p: THREE.Vector3) => inner.worldToLocal(p.clone());

  // Side exit: through the sill just ahead of the rear wheel, on the camera side (+z).
  const sx = rearAxle + wr * 1.9;
  const side = castBody(solid, new THREE.Vector3(sx, wr * 1.25, 4), new THREE.Vector3(0, 0, -1));
  if (side) {
    const p = toInner(side.point);
    const pipe = new THREE.Mesh(new THREE.CylinderGeometry(0.048, 0.048, 0.2, 20, 1, true), chrome);
    pipe.rotation.x = Math.PI / 2;
    pipe.position.set(p.x, p.y - 0.04, p.z - 0.06);
    const lip = new THREE.Mesh(new THREE.TorusGeometry(0.048, 0.006, 8, 24), chrome);
    lip.position.set(p.x, p.y - 0.04, p.z + 0.04);
    const g = new THREE.Group();
    g.add(pipe, lip);
    g.visible = false;
    inner.add(g);
    exits.side = { tip: new THREE.Vector3(p.x, p.y - 0.04, p.z + 0.06), dir: new THREE.Vector3(0.1, -0.25, 1).normalize(), mesh: g };
  }

  // Hood stack: find painted hood surface behind the front axle, on the camera side of the bonnet.
  for (let dx = 0.3; dx < 1.3; dx += 0.05) {
    const hit = castBody(solid, new THREE.Vector3(frontAxle - dx, 5, 0.42), new THREE.Vector3(0, -1, 0));
    if (!hit || matName(hit) !== 'paint' || (hit.face && hit.face.normal.clone().transformDirection(hit.object.matrixWorld).y < 0.75)) continue;
    const p = toInner(hit.point);
    const g = new THREE.Group();
    const h = 0.55;
    const pipe = new THREE.Mesh(new THREE.CylinderGeometry(0.06, 0.065, h, 24, 1, true), chrome);
    pipe.position.y = h / 2 - 0.04;
    const flange = new THREE.Mesh(new THREE.CylinderGeometry(0.1, 0.1, 0.012, 24), new THREE.MeshStandardMaterial({ color: 0x1a1a1c, roughness: 0.6 }));
    flange.position.y = 0.004;
    g.add(pipe, flange);
    g.position.copy(p);
    g.rotation.z = 0.12;
    g.visible = false;
    inner.add(g);
    const top = new THREE.Vector3(0, h - 0.04, 0).applyEuler(g.rotation).add(p);
    exits.stack = { tip: top, dir: new THREE.Vector3(-0.2, 1, 0).normalize(), mesh: g };
    break;
  }

  // Front-mount intercooler: a core just behind the lower bumper skin, seen through the lower opening.
  const coreY = wr * 1.35;
  const nose = castBody(solid, new THREE.Vector3(size.x, coreY, 0.3), new THREE.Vector3(-1, 0, 0));
  if (nose) {
    const p = toInner(nose.point);
    const c = document.createElement('canvas');
    c.width = 256;
    c.height = 64;
    const g2 = c.getContext('2d')!;
    g2.fillStyle = '#6d7076';
    g2.fillRect(0, 0, 256, 64);
    g2.fillStyle = '#3a3c40';
    for (let x = 0; x < 256; x += 4) g2.fillRect(x, 0, 2, 64);
    for (let y = 0; y < 64; y += 16) g2.fillRect(0, y, 256, 3);
    const tex = new THREE.CanvasTexture(c);
    tex.colorSpace = THREE.SRGBColorSpace;
    const core = new THREE.Mesh(new THREE.BoxGeometry(0.07, 0.17, 0.98), [
      new THREE.MeshStandardMaterial({ map: tex, metalness: 0.7, roughness: 0.45 }),
      new THREE.MeshStandardMaterial({ color: 0x55585e, metalness: 0.7, roughness: 0.45 }),
      new THREE.MeshStandardMaterial({ color: 0x55585e, metalness: 0.7, roughness: 0.45 }),
      new THREE.MeshStandardMaterial({ color: 0x55585e, metalness: 0.7, roughness: 0.45 }),
      new THREE.MeshStandardMaterial({ color: 0x55585e, metalness: 0.7, roughness: 0.45 }),
      new THREE.MeshStandardMaterial({ color: 0x55585e, metalness: 0.7, roughness: 0.45 }),
    ]);
    // Set back so the bumper skin hides the core's edges; only the face shows through the opening.
    core.position.set(p.x - 0.13, p.y + 0.03, 0);
    core.visible = false;
    inner.add(core);
    addons.fmic = core;
  }

  // Roll cage inside the cabin, from the glasshouse bounds: main hoop, halo, door bars, rear stays.
  if (glassNode) {
    const gb = new THREE.Box3().setFromObject(glassNode);
    const lo = toInner(gb.min);
    const hi = toInner(gb.max);
    const tube = new THREE.MeshStandardMaterial({ color: 0x2b2d31, metalness: 0.6, roughness: 0.4 });
    const cage = new THREE.Group();
    const bar = (a: THREE.Vector3, b: THREE.Vector3) => {
      const len = a.distanceTo(b);
      const m = new THREE.Mesh(new THREE.CylinderGeometry(0.02, 0.02, len, 10), tube);
      m.position.copy(a).add(b).multiplyScalar(0.5);
      m.quaternion.setFromUnitVectors(new THREE.Vector3(0, 1, 0), b.clone().sub(a).normalize());
      cage.add(m);
    };
    const zi = Math.min(Math.abs(lo.z), Math.abs(hi.z)) - 0.16;
    const top = hi.y - 0.1;
    const floor = lo.y - 0.35;
    const xB = lo.x + (hi.x - lo.x) * 0.52;
    const xA = lo.x + (hi.x - lo.x) * 0.8;
    const xR = lo.x + (hi.x - lo.x) * 0.18;
    for (const sz of [1, -1]) {
      const z = zi * sz;
      bar(new THREE.Vector3(xB, floor, z), new THREE.Vector3(xB, top, z));
      bar(new THREE.Vector3(xB, top, z), new THREE.Vector3(xA, top - 0.06, z));
      bar(new THREE.Vector3(xA, top - 0.06, z), new THREE.Vector3(xA + 0.25, floor + 0.15, z));
      bar(new THREE.Vector3(xB, top, z), new THREE.Vector3(xR, floor + 0.1, z));
      bar(new THREE.Vector3(xB, floor + 0.32, z), new THREE.Vector3(xA + 0.1, floor + 0.32, z));
    }
    bar(new THREE.Vector3(xB, top, zi), new THREE.Vector3(xB, top, -zi));
    bar(new THREE.Vector3(xB, top, zi), new THREE.Vector3(xB, floor, -zi));
    cage.visible = false;
    inner.add(cage);
    addons.cage = cage;
  }
  return Object.assign(exits, { addons });
}

/** Load a cleaned car GLB (model contract: named wheels, body etc., +X forward, metres). */
export async function loadCarModel(url: string, driveFront: boolean, driveRear: boolean, livery: Livery, supports: string[] = []): Promise<CarVisual> {
  const loader = new GLTFLoader();
  loader.setMeshoptDecoder(MeshoptDecoder);
  const gltf = await loader.loadAsync(url);
  const scene = gltf.scene;
  const root = new THREE.Group();
  const chassis = new THREE.Group();
  const inner = new THREE.Group();
  chassis.add(inner);
  root.add(chassis);
  const wheels: THREE.Object3D[] = [];
  const byName = new Map<string, THREE.Object3D>();
  scene.traverse((o) => byName.set(o.name, o));
  const found = WHEEL_NAMES.map((n) => byName.get(n));
  if (found.some((w) => !w)) throw new Error(`Model ${url} is missing wheel nodes`);
  const rl = found[2]!.position;
  const rr = found[3]!.position;
  const rearAxleX = (rl.x + rr.x) / 2;
  inner.position.x = -rearAxleX;
  for (const child of [...scene.children]) {
    if ((WHEEL_NAMES as readonly string[]).includes(child.name)) continue;
    inner.add(child);
  }
  for (const w of found) {
    root.add(w!);
    wheels.push(w!);
  }
  const inNode = (o: THREE.Object3D, name: string) => {
    for (let p: THREE.Object3D | null = o; p; p = p.parent) if (p.name === name) return true;
    return false;
  };
  const fit: Fitment = { paint: [], rims: [], glass: [], headLenses: [], exits: {}, addons: {} };
  const cache = new Map<string, THREE.Material>();
  const solid: THREE.Mesh[] = [];
  root.traverse((o) => {
    const mesh = o as THREE.Mesh;
    if (!mesh.isMesh) return;
    const lamp = inNode(mesh, 'lights_f') ? 'front' : inNode(mesh, 'lights_r') ? 'rear' : null;
    const mats = Array.isArray(mesh.material) ? mesh.material : [mesh.material];
    const next = mats.map((m) => {
      const key = m.uuid + '|' + String(lamp);
      if (!cache.has(key)) {
        const made = contractMaterial(m as THREE.MeshStandardMaterial, livery.paint, lamp);
        cache.set(key, made);
        const n = made.name.replace(/\.\d+$/, '');
        if (n === 'paint') fit.paint.push(made as THREE.MeshPhysicalMaterial);
        else if (n === 'rim') fit.rims.push(made as THREE.MeshStandardMaterial);
        else if (n === 'glass') fit.glass.push(made as THREE.MeshPhysicalMaterial);
        else if (n === 'light' && lamp === 'front') fit.headLenses.push(made as THREE.MeshPhysicalMaterial);
      }
      return cache.get(key)!;
    });
    mesh.material = Array.isArray(mesh.material) ? next : next[0]!;
    if (!inNode(mesh, 'glass') && !lamp && !(WHEEL_NAMES as readonly string[]).some((n) => inNode(mesh, n))) solid.push(mesh);
  });
  // Work in model space from here on: put the body where update() will (chassis at the rear axle).
  chassis.position.set(rearAxleX, 0, 0);
  root.updateMatrixWorld(true);
  // Lamp glow positions from the light groups' bounds.
  const lampPoints = (name: string, front: boolean): THREE.Vector3[] => {
    const node = byName.get(name);
    if (!node) return [];
    const box = new THREE.Box3().setFromObject(node);
    const x = front ? box.max.x + 0.02 : box.min.x - 0.02;
    const y = (box.min.y + box.max.y) / 2;
    const inset = (box.max.z - box.min.z) * 0.18;
    return [new THREE.Vector3(x, y, box.min.z + inset), new THREE.Vector3(x, y, box.max.z - inset)];
  };
  const size = new THREE.Box3().setFromObject(root).getSize(new THREE.Vector3());
  const lamps = addExtras(root, inner, size, lampPoints('lights_f', true), lampPoints('lights_r', false));
  const tipNode = byName.get('exhaust_tip');
  const rearTip = tipNode ? tipNode.position.clone() : new THREE.Vector3(-size.x / 2 + 0.05, 0.4, 0.6);
  const placed = buildFitment(inner, solid, wheels, byName.get('glass'), size, rearTip);
  const { addons, ...exits } = placed;
  fit.exits = exits;
  fit.addons = addons;
  const fl = found[0]!.position;
  const wheelR = new THREE.Box3().setFromObject(found[0]!).getSize(new THREE.Vector3()).y / 2;
  const vis = makeRig({ root, chassis, inner, wheels, rearAxleX, frontTyreX: fl.x + wheelR, size, fit, supports: new Set(supports) }, false, driveFront, driveRear, lamps);
  vis.applyLivery(livery, new Set());
  return vis;
}
