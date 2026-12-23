import * as THREE from 'three';
import { GLTFLoader } from 'three/examples/jsm/loaders/GLTFLoader.js';
import { MeshoptDecoder } from 'three/examples/jsm/libs/meshopt_decoder.module.js';
import { beamTexture, contactShadowTexture, contractMaterial, glowTexture, type PaintSpec } from './materials';
import { labelTexture } from './textures';

export interface CarVisual {
  root: THREE.Group;
  /** Wheels + body; set every frame. */
  update(x: number, z: number, wheelAngleDriven: number, wheelAngleFree: number, pitch: number, shake: number): void;
  isPlaceholder: boolean;
  exhaustTip: THREE.Vector3;
  /** Model-space x of the front tyre's leading edge: the point that breaks the stage beam. */
  frontTyreX: number;
  /** Headlight/tail glow strength follows the view angle (bloom on lights only, done with sprites). */
  updateLights(camera: THREE.Camera, brake: boolean): void;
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
function glowUpdate(root: THREE.Object3D, lamps: Lamp[], camera: THREE.Camera, brake: boolean) {
  _fwd.set(1, 0, 0).applyQuaternion(root.quaternion);
  for (const l of lamps) {
    l.sprite.getWorldPosition(_wp);
    _to.copy(camera.position).sub(_wp).normalize();
    const facing = Math.max(0, _fwd.dot(_to) * l.dir);
    const k = 0.015 + 0.985 * Math.pow(facing, 1.6);
    const boost = l.brake && brake ? 1.8 : 1;
    l.sprite.scale.setScalar(l.base * (0.5 + 0.5 * k) * boost);
    (l.sprite.material as THREE.SpriteMaterial).opacity = Math.min(1, k * (l.brake ? 0.55 : 0.9) * boost);
  }
}

const WHEEL_NAMES = ['wheel_fl', 'wheel_fr', 'wheel_rl', 'wheel_rr'] as const;

interface RigParts {
  root: THREE.Group;
  chassis: THREE.Group;
  wheels: THREE.Object3D[];
  rearAxleX: number;
  exhaustTip: THREE.Vector3;
  frontTyreX: number;
}

function makeRig(parts: RigParts, placeholder: boolean, driveFront: boolean, driveRear: boolean, lamps: Lamp[]): CarVisual {
  const { root, chassis, wheels, rearAxleX } = parts;
  // Pitch about the rear axle: the body squats at the back and lifts the nose on launch.
  return {
    root,
    isPlaceholder: placeholder,
    exhaustTip: parts.exhaustTip,
    frontTyreX: parts.frontTyreX,
    updateLights(camera, brake) {
      glowUpdate(root, lamps, camera, brake);
    },
    update(x, z, wDriven, wFree, pitch, shake) {
      root.position.set(x, 0, z);
      chassis.position.set(rearAxleX, 0.0 + shake, 0);
      chassis.rotation.z = pitch;
      wheels.forEach((w, i) => {
        const front = i < 2;
        const driven = front ? driveFront : driveRear;
        w.rotation.z = -(driven ? wDriven : wFree);
      });
    },
    dispose() {
      root.traverse((o) => {
        const m = o as THREE.Mesh;
        m.geometry?.dispose();
        const mat = m.material as THREE.Material | THREE.Material[] | undefined;
        (Array.isArray(mat) ? mat : mat ? [mat] : []).forEach((x) => x.dispose());
      });
    },
  };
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
  const mat = new THREE.MeshStandardMaterial({ color: tint, roughness: 0.55, metalness: 0.1 });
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
  const lamps = addExtras(root, inner, new THREE.Vector3(lengthM, 1.8, 1.85),
    [new THREE.Vector3(lengthM / 2 + 0.03, h, 0.65), new THREE.Vector3(lengthM / 2 + 0.03, h, -0.65)],
    [new THREE.Vector3(-lengthM / 2 - 0.03, h, 0.72), new THREE.Vector3(-lengthM / 2 - 0.03, h, -0.72)]);
  return makeRig({ root, chassis, wheels, rearAxleX, exhaustTip: new THREE.Vector3(-lengthM / 2, 0.35, 0.6), frontTyreX: wheelbase / 2 + wheelRadius }, true, driveFront, driveRear, lamps);
}

/** Load a cleaned car GLB (model contract: named wheels, body etc., +X forward, metres). */
export async function loadCarModel(url: string, driveFront: boolean, driveRear: boolean, paint: PaintSpec): Promise<CarVisual> {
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
  const cache = new Map<string, THREE.Material>();
  root.traverse((o) => {
    const mesh = o as THREE.Mesh;
    if (!mesh.isMesh) return;
    const lamp = inNode(mesh, 'lights_f') ? 'front' : inNode(mesh, 'lights_r') ? 'rear' : null;
    const mats = Array.isArray(mesh.material) ? mesh.material : [mesh.material];
    const next = mats.map((m) => {
      const key = m.uuid + '|' + String(lamp);
      if (!cache.has(key)) cache.set(key, contractMaterial(m as THREE.MeshStandardMaterial, paint, lamp));
      return cache.get(key)!;
    });
    mesh.material = Array.isArray(mesh.material) ? next : next[0]!;
  });
  // Lamp glow positions from the light groups' bounds (model space, car at the origin).
  const lampPoints = (name: string, front: boolean): THREE.Vector3[] => {
    const node = byName.get(name);
    if (!node) return [];
    const box = new THREE.Box3().setFromObject(node);
    const x = (front ? box.max.x + 0.02 : box.min.x - 0.02) - inner.position.x;
    const y = (box.min.y + box.max.y) / 2;
    const inset = (box.max.z - box.min.z) * 0.18;
    return [new THREE.Vector3(x, y, box.min.z + inset), new THREE.Vector3(x, y, box.max.z - inset)];
  };
  const size = new THREE.Box3().setFromObject(root).getSize(new THREE.Vector3());
  const lamps = addExtras(root, inner, size, lampPoints('lights_f', true), lampPoints('lights_r', false));
  const tipNode = byName.get('exhaust_tip');
  const exhaustTip = tipNode ? tipNode.position.clone() : new THREE.Vector3(-2.3, 0.4, 0.6);
  const fl = found[0]!.position;
  const wheelR = new THREE.Box3().setFromObject(found[0]!).getSize(new THREE.Vector3()).y / 2;
  return makeRig({ root, chassis, wheels, rearAxleX, exhaustTip, frontTyreX: fl.x + wheelR }, false, driveFront, driveRear, lamps);
}
