import * as THREE from 'three';
import { GLTFLoader } from 'three/examples/jsm/loaders/GLTFLoader.js';
import { labelTexture } from './textures';

export interface CarVisual {
  root: THREE.Group;
  /** Wheels + body; set every frame. */
  update(x: number, z: number, wheelAngleDriven: number, wheelAngleFree: number, pitch: number, shake: number): void;
  isPlaceholder: boolean;
  exhaustTip: THREE.Vector3;
  /** Model-space x of the front tyre's leading edge: the point that breaks the stage beam. */
  frontTyreX: number;
  dispose(): void;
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

function makeRig(parts: RigParts, placeholder: boolean, driveFront: boolean, driveRear: boolean): CarVisual {
  const { root, chassis, wheels, rearAxleX } = parts;
  // Pitch about the rear axle: the body squats at the back and lifts the nose on launch.
  return {
    root,
    isPlaceholder: placeholder,
    exhaustTip: parts.exhaustTip,
    frontTyreX: parts.frontTyreX,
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
  return makeRig({ root, chassis, wheels, rearAxleX, exhaustTip: new THREE.Vector3(-lengthM / 2, 0.35, 0.6), frontTyreX: wheelbase / 2 + wheelRadius }, true, driveFront, driveRear);
}

/** Load a cleaned car GLB (model contract: named wheels, body etc., +X forward, metres). */
export async function loadCarModel(url: string, driveFront: boolean, driveRear: boolean, envIntensity = 1): Promise<CarVisual> {
  const gltf = await new GLTFLoader().loadAsync(url);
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
  // Materials: upgrade paint to clearcoat, make glass read as glass. Lamp glow is set per node
  // (front white, rear red) because models often share one lens material front and back.
  const inNode = (o: THREE.Object3D, name: string) => {
    for (let p: THREE.Object3D | null = o; p; p = p.parent) if (p.name === name) return true;
    return false;
  };
  root.traverse((o) => {
    const mesh = o as THREE.Mesh;
    if (!mesh.isMesh) return;
    const front = inNode(mesh, 'lights_f');
    const rear = inNode(mesh, 'lights_r');
    const mats = Array.isArray(mesh.material) ? mesh.material : [mesh.material];
    const next = mats.map((m) => {
      const std = m as THREE.MeshStandardMaterial;
      std.envMapIntensity = envIntensity;
      if (m.name === 'paint') {
        return new THREE.MeshPhysicalMaterial({
          name: 'paint', color: std.color, metalness: 0.55, roughness: 0.32, clearcoat: 1, clearcoatRoughness: 0.04, envMapIntensity: envIntensity,
        });
      }
      if (m.name === 'glass') {
        std.transparent = true;
        std.opacity = 0.55;
        std.roughness = 0.05;
        std.metalness = 0;
        std.color = new THREE.Color(0x14181d);
      }
      if ((front || rear) && std.emissive) {
        const c = std.clone();
        c.emissive = new THREE.Color(front ? 0xfff3e0 : 0xff1a10);
        c.emissiveIntensity = front ? 1.2 : 0.7;
        return c;
      }
      return m;
    });
    mesh.material = Array.isArray(mesh.material) ? next : next[0]!;
  });
  const tipNode = byName.get('exhaust_tip');
  const exhaustTip = tipNode ? tipNode.position.clone() : new THREE.Vector3(-2.3, 0.4, 0.6);
  const fl = found[0]!.position;
  const wheelR = new THREE.Box3().setFromObject(found[0]!).getSize(new THREE.Vector3()).y / 2;
  return makeRig({ root, chassis, wheels, rearAxleX, exhaustTip, frontTyreX: fl.x + wheelR }, false, driveFront, driveRear);
}
