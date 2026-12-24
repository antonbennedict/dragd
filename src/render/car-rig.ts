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
  /** Wheel speeds (rad/s) this frame: drives the rim motion blur. */
  setWheelSpeed(driven: number, free: number): void;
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
  addons: Partial<Record<Addon, THREE.Object3D>>;
  /** Hood area for the carbon hood: rear edge x, lowest y, half width (model space). */
  hood?: [number, number, number];
  /** The model's own named pieces the build can show or hide (side steps, roof rails, stock tailpipe). */
  parts: Record<string, THREE.Object3D>;
}

type Addon = 'fmic' | 'cage' | 'n2o' | 'n2oTwin' | 'wmTank' | 'tip3' | 'tip4';

const BLUR_TEX = (() => {
  let t: THREE.CanvasTexture | null = null;
  return () => {
    if (t) return t;
    const c = document.createElement('canvas');
    c.width = c.height = 256;
    const g = c.getContext('2d')!;
    // A spinning rim as the eye sees it: the spokes smeared into a translucent disc, a darker hub,
    // a bright lip. Mostly see-through, so the real rim and the brake behind still read through it.
    const grd = g.createRadialGradient(128, 128, 0, 128, 128, 128);
    grd.addColorStop(0, 'rgba(70,70,74,0.95)');
    grd.addColorStop(0.18, 'rgba(110,110,116,0.9)');
    grd.addColorStop(0.24, 'rgba(60,60,64,0.55)');
    grd.addColorStop(0.5, 'rgba(190,190,196,0.42)');
    grd.addColorStop(0.78, 'rgba(160,160,166,0.48)');
    grd.addColorStop(0.88, 'rgba(235,235,240,0.85)');
    grd.addColorStop(0.95, 'rgba(120,120,126,0.7)');
    grd.addColorStop(1, 'rgba(40,40,44,0)');
    g.fillStyle = grd;
    g.beginPath();
    g.arc(128, 128, 128, 0, Math.PI * 2);
    g.fill();
    // Fine concentric banding: machining marks and spoke edges at speed.
    for (let r = 34; r < 110; r += 3) {
      g.strokeStyle = `rgba(255,255,255,${0.04 + 0.05 * Math.random()})`;
      g.lineWidth = 1;
      g.beginPath();
      g.arc(128, 128, r, 0, Math.PI * 2);
      g.stroke();
    }
    // Lug nuts blur into a ring around the hub.
    g.strokeStyle = 'rgba(200,200,206,0.5)';
    g.lineWidth = 5;
    g.beginPath();
    g.arc(128, 128, 30, 0, Math.PI * 2);
    g.stroke();
    t = new THREE.CanvasTexture(c);
    t.colorSpace = THREE.SRGBColorSpace;
    return t;
  };
})();

/** Sidewall lettering (fictional brand), laid out on a ring that matches RingGeometry's planar UVs. */
function sidewallTexture(text: string, inner: number, outer: number): THREE.CanvasTexture {
  const c = document.createElement('canvas');
  c.width = c.height = 512;
  const g = c.getContext('2d')!;
  const rad = ((inner + outer) / 2 / outer) * 256;
  g.fillStyle = '#f2f2f2';
  g.font = `700 ${Math.round(((outer - inner) / outer) * 256 * 0.55)}px "Barlow Condensed", system-ui, sans-serif`;
  g.textAlign = 'center';
  g.textBaseline = 'middle';
  for (const start of [0, Math.PI]) {
    const span = 1.5;
    [...text].forEach((ch, i) => {
      const a = start + span / 2 - (i / Math.max(1, text.length - 1)) * span;
      g.save();
      g.translate(256 + Math.cos(a) * rad, 256 - Math.sin(a) * rad);
      g.rotate(-a + Math.PI / 2);
      g.fillText(ch, 0, 0);
      g.restore();
    });
  }
  const t = new THREE.CanvasTexture(c);
  t.colorSpace = THREE.SRGBColorSpace;
  return t;
}

interface WheelDeco {
  wheel: THREE.Object3D;
  spin: THREE.Group;
  still: THREE.Group;
  blur: THREE.Mesh;
  ring: THREE.Mesh;
  caliper: THREE.Mesh;
  side: number;
  halfW: number;
  baseScaleZ: number;
  rear: boolean;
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
  let speedDriven = 0;
  let speedFree = 0;
  if (fit.hood) uniforms.uHood.value.set(0, ...fit.hood);
  // Per-wheel extras: rim motion blur, sidewall lettering (turn with the wheel), brake caliper (does not).
  const rimR = wr * 0.6;
  const blurMat = new THREE.MeshStandardMaterial({ map: BLUR_TEX(), transparent: true, opacity: 0, depthWrite: false, metalness: 0.6, roughness: 0.35 });
  const radialTex = sidewallTexture('KAPIT DR RADIAL', rimR * 1.12, wr * 0.95);
  const slickTex = sidewallTexture('KAPIT SLICK', rimR * 1.12, wr * 0.95);
  const ringMat = new THREE.MeshBasicMaterial({ map: radialTex, transparent: true, depthWrite: false, color: 0xcfcfcf });
  const caliperMat = new THREE.MeshStandardMaterial({ color: 0xc41d1d, roughness: 0.35, metalness: 0.2 });
  const rotorMat = new THREE.MeshStandardMaterial({ color: 0x4b4e53, roughness: 0.42, metalness: 0.85 });
  const decos: WheelDeco[] = placeholder ? [] : wheels.map((w, i) => {
    const size = new THREE.Box3().setFromObject(w).getSize(new THREE.Vector3());
    const side = Math.sign(w.position.z) || 1;
    const spin = new THREE.Group();
    const still = new THREE.Group();
    spin.position.copy(w.position);
    still.position.copy(w.position);
    root.add(spin, still);
    const ring = new THREE.Mesh(new THREE.RingGeometry(rimR * 1.12, wr * 0.95, 48), ringMat);
    ring.rotation.y = side > 0 ? 0 : Math.PI;
    ring.visible = false;
    spin.add(ring);
    const blur = new THREE.Mesh(new THREE.CircleGeometry(rimR * 1.04, 40), blurMat);
    blur.rotation.y = side > 0 ? 0 : Math.PI;
    still.add(blur);
    const caliper = new THREE.Mesh(caliperGeometry(rimR), caliperMat);
    caliper.rotation.z = i < 2 ? 0.75 : Math.PI - 0.75;
    caliper.visible = false;
    still.add(caliper);
    // Brake rotor behind the spokes (the model's own disc came off with the suspension parts).
    const rotor = new THREE.Mesh(new THREE.CylinderGeometry(rimR * 0.8, rimR * 0.8, 0.028, 36), rotorMat);
    rotor.rotation.x = Math.PI / 2;
    rotor.name = 'rotor';
    still.add(rotor);
    return { wheel: w, spin, still, blur, ring, caliper, side, halfW: size.z / 2, baseScaleZ: w.scale.z, rear: i >= 2 };
  });
  const placeDecos = (widthRear: number) => {
    for (const d of decos) {
      const f = d.rear ? widthRear : 1;
      d.wheel.scale.z = d.baseScaleZ * f;
      const hw = d.halfW * f;
      d.ring.position.z = d.side * (hw + 0.003);
      d.blur.position.z = d.side * (hw - 0.012);
      d.caliper.position.z = d.side * (hw - 0.08);
      const rotor = d.still.getObjectByName('rotor');
      if (rotor) rotor.position.z = d.side * (hw - 0.11);
    }
  };
  placeDecos(1);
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
    setWheelSpeed(driven, free) {
      speedDriven = driven;
      speedFree = free;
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
      // Above ~10 rad/s the eye sees a blurred rim, not spokes: fade in the blur disc.
      for (const [i, d] of decos.entries()) {
        const front = i < 2;
        const om = Math.abs(front ? (driveFront ? speedDriven : speedFree) : (driveRear ? speedDriven : speedFree));
        const k = Math.min(1, Math.max(0, (om - 8) / 22));
        blurMat.opacity = Math.max(i === 0 ? 0 : blurMat.opacity, k * 0.85);
        d.blur.visible = k > 0.01;
        d.spin.rotation.copy(d.wheel.rotation);
        d.still.rotation.x = d.wheel.rotation.x;
      }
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
      // Forged wheels: satin finish, gunmetal unless a rim colour was chosen.
      const forged = s.has('forged') && visuals.has('forged');
      const rimHex = forged && l.rimColor === '#c9cdd2' ? '#3d4046' : l.rimColor;
      for (const m of fit.rims) {
        if (s.has('rimColor') || forged) m.color.set(rimHex);
        m.roughness = forged ? 0.42 : 0.26;
      }
      blurMat.color.set(s.has('rimColor') || forged ? rimHex : '#c9cdd2');
      // Tyres: drag radials and slicks are wider at the back and carry sidewall lettering.
      const slicks = s.has('slicks') && visuals.has('slicks');
      const radials = s.has('radials') && visuals.has('radials');
      placeDecos(slicks ? 1.18 : radials ? 1.1 : 1);
      ringMat.map = slicks ? slickTex : radialTex;
      for (const d of decos) {
        d.ring.visible = d.rear ? slicks || radials : radials;
        d.caliper.visible = s.has('calipers') && visuals.has('calipers');
      }
      uniforms.uHood.value.x = s.has('carbonHood') && visuals.has('carbonHood') ? 1 : 0;
      const show = (k: Addon, on: boolean) => { if (fit.addons[k]) fit.addons[k]!.visible = on; };
      show('n2o', s.has('n2o') && (visuals.has('n2o') || visuals.has('n2oTwin')));
      show('n2oTwin', s.has('n2o') && visuals.has('n2oTwin'));
      show('wmTank', s.has('wmTank') && visuals.has('wmTank'));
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
      show('tip3', want === 'rear' && s.has('tips') && visuals.has('tip3'));
      show('tip4', want === 'rear' && s.has('tips') && visuals.has('tip4'));
      exhaustTip.copy(exit.tip);
      exhaustDir.copy(exit.dir);
      if (fit.addons.fmic) fit.addons.fmic.visible = s.has('fmic') && visuals.has('fmic');
      if (fit.addons.cage) fit.addons.cage.visible = s.has('cage') && visuals.has('cage');
      // The model's own pieces follow the build: stripping the interior also strips the side steps,
      // a full strip takes the roof rails off too, and a side or hood-stack exit drops the stock tailpipe.
      const part = (name: string, on: boolean) => { const n = fit.parts[name]; if (n) n.visible = on; };
      const stripped = s.has('strip') && (visuals.has('stripSteps') || visuals.has('stripFull'));
      part('SideSteps', !stripped);
      part('RoofRails', !(s.has('strip') && visuals.has('stripFull')));
      part('Exhaust', want === 'rear');
    },
    dispose() {
      root.traverse((o) => {
        const m = o as THREE.Mesh;
        m.geometry?.dispose();
        const mat = m.material as THREE.Material | THREE.Material[] | undefined;
        (Array.isArray(mat) ? mat : mat ? [mat] : []).forEach((x) => x.dispose());
      });
      decal?.dispose();
      radialTex.dispose();
      slickTex.dispose();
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
    paint: [mat], rims: [rim], glass: [], headLenses: [], parts: {},
    exits: { rear: { tip: new THREE.Vector3(-lengthM / 2, 0.35, 0.6), dir: new THREE.Vector3(-1, 0, 0) } },
    addons: {},
  };
  return makeRig({ root, chassis, inner, wheels, rearAxleX, frontTyreX: wheelbase / 2 + wheelRadius, size, fit, supports: new Set(['paint', 'rimColor']) }, true, driveFront, driveRear, lamps);
}

/** Where the model's own exhaust pipe ends: the rearmost point of geometry using the 'exhaust' material. */
function exhaustFromGeometry(root: THREE.Object3D): THREE.Vector3 | null {
  const box = new THREE.Box3();
  const v = new THREE.Vector3();
  root.traverse((o) => {
    const mesh = o as THREE.Mesh;
    if (!mesh.isMesh) return;
    const mats = Array.isArray(mesh.material) ? mesh.material : [mesh.material];
    const pos = mesh.geometry.getAttribute('position');
    const idx = mesh.geometry.index;
    const groups = mesh.geometry.groups.length ? mesh.geometry.groups : [{ start: 0, count: idx ? idx.count : pos.count, materialIndex: 0 }];
    for (const g of groups) {
      if (!mats[g.materialIndex ?? 0]?.name.startsWith('exhaust')) continue;
      for (let i = g.start; i < g.start + g.count; i++) {
        v.fromBufferAttribute(pos, idx ? idx.getX(i) : i).applyMatrix4(mesh.matrixWorld);
        box.expandByPoint(v);
      }
    }
  });
  if (box.isEmpty()) return null;
  // Only the last 12 cm of pipe matter: that is where the gas leaves.
  const end = new THREE.Box3();
  root.traverse((o) => {
    const mesh = o as THREE.Mesh;
    if (!mesh.isMesh) return;
    const mats = Array.isArray(mesh.material) ? mesh.material : [mesh.material];
    const pos = mesh.geometry.getAttribute('position');
    const idx = mesh.geometry.index;
    const groups = mesh.geometry.groups.length ? mesh.geometry.groups : [{ start: 0, count: idx ? idx.count : pos.count, materialIndex: 0 }];
    for (const g of groups) {
      if (!mats[g.materialIndex ?? 0]?.name.startsWith('exhaust')) continue;
      for (let i = g.start; i < g.start + g.count; i++) {
        v.fromBufferAttribute(pos, idx ? idx.getX(i) : i).applyMatrix4(mesh.matrixWorld);
        if (v.x < box.min.x + 0.12) end.expandByPoint(v);
      }
    }
  });
  const c = end.getCenter(new THREE.Vector3());
  return new THREE.Vector3(box.min.x, c.y, c.z);
}

/** First hit of a ray against the car body (glass and lamps ignored). */
/** Brake caliper: a 60-degree curved block over the rotor's outer edge, centred on angle 0, with rounded edges. */
function caliperGeometry(rimR: number): THREE.BufferGeometry {
  const r0 = rimR * 0.5, r1 = rimR * 0.8, half = (30 * Math.PI) / 180;
  const sh = new THREE.Shape();
  sh.absarc(0, 0, r1, -half, half, false);
  sh.absarc(0, 0, r0, half, -half, true);
  const g = new THREE.ExtrudeGeometry(sh, { depth: 0.045, bevelEnabled: true, bevelThickness: 0.008, bevelSize: 0.008, bevelSegments: 2, curveSegments: 12 });
  g.translate(0, 0, -0.0225);
  return g;
}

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
function buildFitment(inner: THREE.Group, solid: THREE.Mesh[], wheels: THREE.Object3D[], glassNode: THREE.Object3D | undefined, size: THREE.Vector3, rearTip: THREE.Vector3): Fitment['exits'] & { addons: Fitment['addons']; hood?: Fitment['hood'] } {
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
  // Scan the nose from low to high: the lower intake is where the ray goes past the paint into the grille.
  const hasGrille = solid.some((o) => (Array.isArray(o.material) ? o.material : [o.material]).some((mm) => /grille/i.test(mm.name)));
  let band: { y: number; x: number }[] = [];
  let best: { y: number; x: number }[] = [];
  for (let y = wr * 0.9; y <= wr * 1.6; y += 0.015) {
    const h = castBody(solid, new THREE.Vector3(size.x, y, 0.15), new THREE.Vector3(-1, 0, 0));
    // The intake is the grille mesh in the bumper (the model names it); fall back to any non-paint surface.
    const m = h ? matName(h) : '';
    if (h && (hasGrille ? /grille/i.test(m) : m !== 'paint' && !/light/.test(m))) band.push({ y, x: h.point.x });
    else {
      if (band.length > best.length) best = band;
      band = [];
    }
  }
  if (band.length > best.length) best = band;
  const coreY = best.length >= 3 ? (best[0]!.y + best[best.length - 1]!.y) / 2 : wr * 1.35;
  const coreH = best.length >= 3 ? Math.min(0.22, Math.max(0.12, best[best.length - 1]!.y - best[0]!.y + 0.04)) : 0.17;
  const frontX = best.length >= 3 ? Math.min(...best.map((b) => b.x)) : null;
  const nose = castBody(solid, new THREE.Vector3(size.x, coreY, 0.3), new THREE.Vector3(-1, 0, 0));
  if (nose) {
    const p = toInner(frontX !== null ? new THREE.Vector3(frontX + 0.09, coreY, 0) : nose.point);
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
    const core = new THREE.Mesh(new THREE.BoxGeometry(0.07, coreH, 0.98), [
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

  // Exhaust tips on the stock rear exit: 3-inch for the cat-back, 4-inch for the straight pipe.
  for (const [k, r] of [['tip3', 0.042], ['tip4', 0.056]] as const) {
    const t = new THREE.Group();
    const pipe = new THREE.Mesh(new THREE.CylinderGeometry(r, r, 0.2, 24, 1, true), chrome);
    pipe.rotation.z = Math.PI / 2;
    const lip = new THREE.Mesh(new THREE.TorusGeometry(r, 0.005, 8, 24), chrome);
    lip.rotation.y = Math.PI / 2;
    lip.position.x = -0.1;
    const dark = new THREE.Mesh(new THREE.CircleGeometry(r * 0.95, 20), new THREE.MeshBasicMaterial({ color: 0x050505 }));
    dark.rotation.y = -Math.PI / 2;
    dark.position.x = -0.06;
    t.add(pipe, lip, dark);
    t.position.set(rearTip.x + 0.02, rearTip.y, rearTip.z);
    t.visible = false;
    inner.add(t);
    addons[k] = t;
  }

  // Roll cage inside the cabin, from the glasshouse bounds: main hoop, halo, door bars, rear stays.
  if (glassNode) {
    const gb = new THREE.Box3().setFromObject(glassNode);
    const lo = toInner(gb.min);
    const hi = toInner(gb.max);
    // Cargo area: nitrous bottle(s) and the water/methanol tank, seen through the rear glass.
    // Find the cargo floor by casting down from just under the roof, behind the second row.
    const cargoX = -size.x / 2 + 0.6;
    const floorHit = castBody(solid, new THREE.Vector3(cargoX, lo.y + 0.05, 0.2), new THREE.Vector3(0, -1, 0));
    const floorY = Math.min(floorHit ? toInner(floorHit.point).y : wr * 2.2, hi.y - 0.85);
    const bottleMat = new THREE.MeshStandardMaterial({ color: 0x1f56c8, roughness: 0.3, metalness: 0.3 });
    const bottle = (z: number) => {
      const b = new THREE.Group();
      const body = new THREE.Mesh(new THREE.CylinderGeometry(0.09, 0.09, 0.56, 20), bottleMat);
      body.position.y = 0.28;
      const cap = new THREE.Mesh(new THREE.SphereGeometry(0.09, 16, 8, 0, Math.PI * 2, 0, Math.PI / 2), bottleMat);
      cap.position.y = 0.56;
      const valve = new THREE.Mesh(new THREE.CylinderGeometry(0.025, 0.025, 0.08, 10), chrome);
      valve.position.y = 0.67;
      b.add(body, cap, valve);
      b.position.set(cargoX, floorY, z);
      b.visible = false;
      inner.add(b);
      return b;
    };
    addons.n2o = bottle(0.42);
    addons.n2oTwin = bottle(0.2);
    const tank = new THREE.Mesh(new THREE.CylinderGeometry(0.15, 0.15, 0.48, 20), new THREE.MeshStandardMaterial({ color: 0xe8e8e4, roughness: 0.5 }));
    tank.position.set(cargoX, floorY + 0.24, -0.25);
    tank.visible = false;
    inner.add(tank);
    addons.wmTank = tank;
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
  // Hood: from the windscreen base forward, above the fender line.
  let hood: Fitment['hood'];
  if (glassNode) {
    const gb = new THREE.Box3().setFromObject(glassNode);
    hood = [toInner(gb.max).x - 0.05, wr * 2.25, 0.74];
  }
  return Object.assign(exits, { addons, hood });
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
    // The source model hangs its coil springs, shocks and knuckles off each wheel, so they spun with it
    // (the broken-looking springs under the car at speed). Keep only tyre, rim and centre cap.
    // Hidden, not removed, so the wheel's measured width (used to place the extras) stays the same.
    w!.traverse((o) => {
      const m = o as THREE.Mesh;
      if (!m.isMesh) return;
      const names = (Array.isArray(m.material) ? m.material : [m.material]).map((x) => x?.name ?? '');
      if (names.every((n) => n === 'plastic' || n === 'interior')) m.visible = false;
    });
  }
  const inNode = (o: THREE.Object3D, name: string) => {
    for (let p: THREE.Object3D | null = o; p; p = p.parent) if (p.name === name) return true;
    return false;
  };
  const fit: Fitment = { paint: [], rims: [], glass: [], headLenses: [], exits: {}, addons: {}, parts: {} };
  // Named pieces of a part-structured model that the build can show or hide.
  for (const n of ['SideSteps', 'RoofRails', 'Exhaust', 'Spoiler', 'HoodScoop']) { const o = byName.get(n); if (o) fit.parts[n] = o; }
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
  const rearTip = tipNode ? tipNode.position.clone() : exhaustFromGeometry(root) ?? new THREE.Vector3(-size.x / 2 + 0.05, 0.4, 0.6);
  const placed = buildFitment(inner, solid, wheels, byName.get('glass'), size, rearTip);
  const { addons, hood, ...exits } = placed;
  fit.exits = exits;
  fit.addons = addons;
  fit.hood = hood;
  const fl = found[0]!.position;
  const wheelR = new THREE.Box3().setFromObject(found[0]!).getSize(new THREE.Vector3()).y / 2;
  const vis = makeRig({ root, chassis, inner, wheels, rearAxleX, frontTyreX: fl.x + wheelR, size, fit, supports: new Set(supports) }, false, driveFront, driveRear, lamps);
  vis.applyLivery(livery, new Set());
  return vis;
}
