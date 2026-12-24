import { Reflector } from 'three/examples/jsm/objects/Reflector.js';
import { viewSize } from '../platform/web/view';
import * as THREE from 'three';
import { RGBELoader } from 'three/examples/jsm/loaders/RGBELoader.js';
import type { Quality } from '../game/save';
import { BackgroundBlur, PostFX, SHARP_LAYER } from './post';
import { buildGarageScene } from './garage-scene';

export interface RenderStats {
  fps: number;
  calls: number;
  triangles: number;
  geometries: number;
  textures: number;
  pixelRatio: number;
  quality: Quality;
}

const PIXEL_RATIO: Record<Quality, number> = { low: 1, medium: 1.75, high: 2.5 };

/**
 * Renderer, night environment and camera. WebGL2 by default; WebGPU stays behind a settings flag
 * (Phase 5) because of reported canvas flicker in iOS 26 Safari.
 */
export class SceneRenderer {
  readonly renderer: THREE.WebGLRenderer;
  readonly scene = new THREE.Scene();
  readonly camera = new THREE.PerspectiveCamera(38, 16 / 9, 0.1, 1500);
  quality: Quality;
  contextLost = false;
  onQualityDrop: ((q: Quality) => void) | null = null;
  private frames: number[] = [];
  private slowSince: number | null = null;
  private envTarget: THREE.WebGLRenderTarget | null = null;
  private readonly blur = new BackgroundBlur();
  private post: PostFX | null = null;
  private lastFrame = 0;
  /** Background blur length in screen pixels; set each frame from car speed. */
  blurPx = 0;
  /** Where the background streaks come from (screen UV); the far end of the strip. */
  readonly blurCenter = new THREE.Vector2(0.5, 0.5);
  envSource: 'procedural' | 'hdri' = 'procedural';
  stage: 'track' | 'garage' = 'track';
  private studioTarget: THREE.WebGLRenderTarget | null = null;
  private readonly trackLights = new THREE.Group();
  /** Studio garage: floor, cyclorama wall, softboxes and its own lights. Hidden on the strip. */
  readonly garage = new THREE.Group();

  constructor(readonly canvas: HTMLCanvasElement, quality: Quality) {
    this.quality = quality;
    this.renderer = new THREE.WebGLRenderer({ canvas, antialias: quality !== 'low', powerPreference: 'high-performance', alpha: false });
    this.renderer.outputColorSpace = THREE.SRGBColorSpace;
    // Neutral (Khronos PBR) tone mapping: keeps paint colours true and highlights clean, where ACES
    // shifted silver toward beige and flattened the contrast on the body.
    this.renderer.toneMapping = THREE.NeutralToneMapping;
    this.renderer.toneMappingExposure = 1.0;
    this.applyQuality();
    this.scene.add(this.trackLights);
    this.buildGarage();
    this.scene.add(this.garage);
    this.buildEnvironment();
    canvas.addEventListener('webglcontextlost', (e) => {
      e.preventDefault();
      this.contextLost = true;
    });
    canvas.addEventListener('webglcontextrestored', () => {
      this.contextLost = false;
      this.studioTarget?.dispose();
      this.studioTarget = null;
      this.buildEnvironment();
    });
    window.addEventListener('resize', () => this.resize());
    this.resize();
  }

  private shopSpot: THREE.SpotLight | null = null;
  private carLight: THREE.SpotLight | null = null;
  /** Race only: a soft spot from just above the camera onto the player's car (a TV camera light). */
  aimCarLight(from: THREE.Vector3, at: THREE.Vector3) {
    if (!this.carLight) {
      const l = new THREE.SpotLight(0xfff4e6, 38, 22, 0.3, 0.75, 1.3);
      l.layers.enableAll();
      this.trackLights.add(l, l.target);
      this.carLight = l;
    }
    this.carLight.position.set(from.x, from.y + 1.6, from.z + 0.4);
    this.carLight.target.position.copy(at);
  }
  private shopMirror: Reflector | null = null;
  /** Shadows from Medium up, the floor mirror on High only. */
  private applyShopQuality() {
    const hi = this.quality === 'high';
    this.renderer.shadowMap.enabled = this.quality !== 'low';
    this.renderer.shadowMap.type = THREE.PCFSoftShadowMap;
    if (this.shopSpot) this.shopSpot.castShadow = this.quality !== 'low';
    if (this.shopMirror) {
      this.shopMirror.visible = hi;
      const rt = this.shopMirror.getRenderTarget();
      const s = hi ? 1024 : 4;
      if (rt.width !== s) rt.setSize(s, s);
    }
  }

  private applyQuality() {
    this.applyShopQuality();
    this.renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, PIXEL_RATIO[this.quality]));
    // Medium and High get the post-processing chain (bloom, grade, vignette, MSAA); Low draws directly.
    if (this.quality === 'low') {
      this.post?.dispose();
      this.post = null;
    } else this.post ??= new PostFX(this.renderer, this.blur);
  }

  setQuality(q: Quality) {
    this.quality = q;
    this.applyQuality();
    this.resize();
  }

  resize() {
    const { w, h } = viewSize();
    this.renderer.setSize(w, h, false);
    this.post?.setSize(w, h, this.renderer.getPixelRatio());
    this.camera.aspect = w / Math.max(1, h);
    // Upright phones: keep about the same sideways field of view as a landscape screen (a 38° vertical FOV
    // would show only a sliver of the car), within reason so the picture does not fish-eye.
    const hfov = 2 * Math.atan(Math.tan((38 * Math.PI) / 360) * Math.max(this.camera.aspect, 1.6));
    const vfov = this.camera.aspect >= 1.6 ? 38 : Math.min(78, (2 * Math.atan(Math.tan(hfov / 2) / this.camera.aspect) * 180) / Math.PI);
    this.camera.fov = vfov;
    this.camera.updateProjectionMatrix();
  }

  /**
   * Night sky + sodium-lit horizon + floodlight panels baked into a PMREM, so paint and chrome get
   * real reflections. A real HDRI at public/env/night_strip.hdr replaces it when present.
   */
  private buildEnvironment() {
    const envScene = new THREE.Scene();
    const sky = new THREE.Mesh(
      new THREE.SphereGeometry(50, 48, 24),
      new THREE.ShaderMaterial({
        side: THREE.BackSide,
        vertexShader: 'varying vec3 vP; void main(){ vP = position; gl_Position = projectionMatrix * modelViewMatrix * vec4(position,1.0); }',
        fragmentShader: `varying vec3 vP; void main(){ vec3 d = normalize(vP); float h = d.y;
          vec3 top = vec3(0.010,0.012,0.028); vec3 hor = vec3(0.20,0.12,0.06); vec3 gnd = vec3(0.025,0.024,0.024);
          vec3 c = h > 0.0 ? mix(hor, top, pow(h, 0.35)) : mix(hor * 0.45, gnd, pow(-h, 0.35));
          // Asphalt reflects a faint warm band near the horizon.
          c += vec3(0.05,0.035,0.02) * exp(-abs(h) * 18.0);
          gl_FragColor = vec4(c, 1.0); }`,
      }),
    );
    envScene.add(sky);
    const panel = new THREE.MeshBasicMaterial({ color: new THREE.Color(1, 0.9, 0.72).multiplyScalar(18) });
    const cool = new THREE.MeshBasicMaterial({ color: new THREE.Color(0.85, 0.9, 1).multiplyScalar(9) });
    for (let i = 0; i < 14; i++) {
      const a = (i / 14) * Math.PI * 2;
      const p = new THREE.Mesh(new THREE.PlaneGeometry(3.2, 1.1), i % 3 === 0 ? cool : panel);
      p.position.set(Math.cos(a) * 30, 13 + (i % 2) * 4, Math.sin(a) * 30);
      p.lookAt(0, 0, 0);
      envScene.add(p);
    }
    // A long soft strip overhead: gives the roof and hood a clean highlight line.
    const strip = new THREE.Mesh(new THREE.PlaneGeometry(40, 2), new THREE.MeshBasicMaterial({ color: new THREE.Color(1, 0.95, 0.85).multiplyScalar(2.2) }));
    strip.position.set(0, 25, 0);
    strip.rotation.x = Math.PI / 2;
    envScene.add(strip);
    const pmrem = new THREE.PMREMGenerator(this.renderer);
    this.envTarget?.dispose();
    this.envTarget = pmrem.fromScene(envScene, 0.015);
    pmrem.dispose();
    this.envSource = 'procedural';
    void this.tryHdri();

    this.trackLights.clear();
    const hemi = new THREE.HemisphereLight(0x8d9ab8, 0x1d1813, 0.32);
    hemi.layers.enableAll();
    this.trackLights.add(hemi);
    // Main floodlight: high, warm, from the camera side, so the side of the car the player sees is lit.
    const key = new THREE.DirectionalLight(0xffe7c4, 1.7);
    key.position.set(-15, 28, 30);
    key.layers.enableAll();
    this.trackLights.add(key);
    // Cool rim from behind the cars to separate them from the dark wall.
    const rim = new THREE.DirectionalLight(0xb8c8ff, 0.7);
    rim.position.set(10, 12, -30);
    rim.layers.enableAll();
    this.trackLights.add(rim);
    this.setStage(this.stage);
  }

  /** Studio for the garage: dark floor, curved wall, big softboxes overhead. */
  private buildGarage() {
    const g = this.garage;
    g.add(buildGarageScene(this.quality));
    // Shop lighting: tubes overhead (soft key from above), cool fill, warm bounce off the block walls.
    const hemi = new THREE.HemisphereLight(0xeef2ff, 0x3a3630, 0.75);
    const key = new THREE.DirectionalLight(0xfff6ea, 1.5);
    key.position.set(1, 9, 2);
    const fill = new THREE.DirectionalLight(0xc8d6ff, 0.45);
    fill.position.set(-6, 3, 6);
    const rim = new THREE.DirectionalLight(0xffe2c0, 0.5);
    rim.position.set(6, 3, -7);
    for (const l of [hemi, key, fill, rim]) {
      l.layers.enableAll();
      g.add(l);
    }
    // Overhead spot on the turntable: the car's real shadow on the disc and floor (Medium and High).
    const spot = new THREE.SpotLight(0xfff1dc, 60, 16, 0.62, 0.7, 1.6);
    spot.position.set(0.6, 7.2, 1.4);
    spot.target.position.set(0, 0, 0);
    spot.castShadow = true;
    spot.shadow.mapSize.set(1024, 1024);
    spot.shadow.bias = -0.0005;
    spot.shadow.normalBias = 0.02;
    spot.shadow.radius = 4;
    spot.shadow.camera.near = 2;
    spot.shadow.camera.far = 12;
    spot.layers.enableAll();
    spot.shadow.camera.layers.enableAll();
    g.add(spot, spot.target);
    this.shopSpot = spot;
    // Mirror plane just under the epoxy floor: the car and lights reflect in it (High only).
    const mirror = new Reflector(new THREE.PlaneGeometry(22, 19), { textureWidth: 1024, textureHeight: 1024, color: 0x6f6f74, clipBias: 0.003 });
    mirror.rotation.x = -Math.PI / 2;
    mirror.position.set(0, -0.004, 1.5);
    // Only the car is drawn into the mirror (the reflection you notice); the shop is not drawn twice.
    mirror.camera.layers.set(SHARP_LAYER);
    g.add(mirror);
    this.shopMirror = mirror;
    this.applyShopQuality();
    g.visible = false;
  }

  private studioEnv(): THREE.Texture {
    if (this.studioTarget) return this.studioTarget.texture;
    const env = new THREE.Scene();
    env.add(new THREE.Mesh(new THREE.SphereGeometry(30, 32, 16), new THREE.MeshBasicMaterial({ color: 0x0c0c0e, side: THREE.BackSide })));
    const panel = (w: number, h: number, k: number, pos: [number, number, number]) => {
      const m = new THREE.Mesh(new THREE.PlaneGeometry(w, h), new THREE.MeshBasicMaterial({ color: new THREE.Color(1, 0.97, 0.93).multiplyScalar(k), side: THREE.DoubleSide }));
      m.position.set(...pos);
      m.lookAt(0, 0.8, 0);
      env.add(m);
    };
    // The shop as the paint sees it: rows of fluorescent tubes overhead, light block walls, the roll-up door.
    const tube = (x: number, z: number) => {
      const m = new THREE.Mesh(new THREE.BoxGeometry(1.4, 0.05, 0.12), new THREE.MeshBasicMaterial({ color: new THREE.Color(1, 0.98, 0.94).multiplyScalar(9) }));
      m.position.set(x, 5.1, z);
      env.add(m);
    };
    for (const x of [-6, -2, 2, 6]) for (const z of [-5, -1, 3, 7]) { tube(x, z - 0.08); tube(x, z + 0.08); }
    const wallMat = new THREE.MeshBasicMaterial({ color: 0x4a4946, side: THREE.DoubleSide });
    const lowWall = new THREE.MeshBasicMaterial({ color: 0x15161a, side: THREE.DoubleSide });
    for (const [w, pos, ry] of [[22, [0, 0, -8], 0], [22, [0, 0, 11], 0], [19, [-11, 0, 1.5], Math.PI / 2], [19, [11, 0, 1.5], Math.PI / 2]] as const) {
      const up = new THREE.Mesh(new THREE.PlaneGeometry(w, 3.6), wallMat);
      up.position.set(pos[0], 3.8, pos[2]);
      up.rotation.y = ry;
      env.add(up);
      const lo = new THREE.Mesh(new THREE.PlaneGeometry(w, 2), lowWall);
      lo.position.set(pos[0], 1, pos[2]);
      lo.rotation.y = ry;
      env.add(lo);
    }
    panel(5, 4, 0.8, [-10.9, 2.1, 2.2]);
    const floor = new THREE.Mesh(new THREE.PlaneGeometry(60, 60), new THREE.MeshBasicMaterial({ color: 0x141416 }));
    floor.rotation.x = -Math.PI / 2;
    env.add(floor);
    const pmrem = new THREE.PMREMGenerator(this.renderer);
    this.studioTarget = pmrem.fromScene(env, 0.02);
    pmrem.dispose();
    return this.studioTarget.texture;
  }

  /** Shift the picture's centre sideways (px) so the car sits in the gap between side panels. */
  setCenterOffset(px: number, py = 0) {
    const { w, h } = viewSize();
    if (Math.abs(px) < 1 && Math.abs(py) < 1) this.camera.clearViewOffset();
    else this.camera.setViewOffset(w, h, -px, -py, w, h);
  }

  /** Switch between the night strip and the garage studio (lights, reflections, background). */
  setStage(stage: 'track' | 'garage') {
    this.stage = stage;
    const garage = stage === 'garage';
    this.garage.visible = garage;
    this.trackLights.visible = !garage;
    if (garage) {
      this.scene.environment = this.studioEnv();
      this.scene.background = new THREE.Color(0x0c0c0e);
      this.scene.fog = null;
      this.blurPx = 0;
    } else {
      if (this.envTarget) this.scene.environment = this.envTarget.texture;
      this.scene.background = new THREE.Color(0x05060a);
      this.scene.fog = new THREE.Fog(0x15141a, 160, 760);
    }
  }

  private async tryHdri() {
    // Only if a real file is there (dev servers answer missing files with index.html).
    const head = await fetch('env/night_strip.hdr', { method: 'HEAD' }).catch(() => null);
    if (!head?.ok || (head.headers.get('content-type') ?? '').includes('html')) return;
    new RGBELoader().load('env/night_strip.hdr', (tex) => {
      if (!tex.image) return;
      const pmrem = new THREE.PMREMGenerator(this.renderer);
      tex.mapping = THREE.EquirectangularReflectionMapping;
      this.envTarget?.dispose();
      this.envTarget = pmrem.fromEquirectangular(tex);
      if (this.stage === 'track') this.scene.environment = this.envTarget.texture;
      tex.dispose();
      pmrem.dispose();
      this.envSource = 'hdri';
    }, undefined, () => { /* no HDRI dropped in: keep the procedural one */ });
  }

  render(now: number) {
    if (this.contextLost) return;
    // Count draw calls and triangles for the whole frame (all passes), not just the last one.
    this.renderer.info.autoReset = false;
    this.renderer.info.reset();
    const dt = this.lastFrame ? Math.min(0.1, (now - this.lastFrame) / 1000) : 0.016;
    this.lastFrame = now;
    if (this.post) this.post.render(this.scene, this.camera, this.blurPx, this.blurCenter, this.stage === 'garage' ? 0.22 : 0.45, dt);
    else this.blur.render(this.renderer, this.scene, this.camera, 0, this.blurCenter);
    this.trackFps(now);
  }

  private trackFps(now: number) {
    this.frames.push(now);
    while (this.frames.length && this.frames[0]! < now - 1000) this.frames.shift();
    const fps = this.frames.length;
    // Auto-lower quality if we sit under 50 fps for 3 seconds.
    if (fps > 0 && fps < 50 && this.frames.length > 10) {
      this.slowSince ??= now;
      if (now - this.slowSince > 3000 && this.quality !== 'low') {
        const next: Quality = this.quality === 'high' ? 'medium' : 'low';
        this.setQuality(next);
        this.slowSince = null;
        this.onQualityDrop?.(next);
      }
    } else {
      this.slowSince = null;
    }
  }

  stats(): RenderStats {
    const info = this.renderer.info;
    return {
      fps: this.frames.length,
      calls: info.render.calls,
      triangles: info.render.triangles,
      geometries: info.memory.geometries,
      textures: info.memory.textures,
      pixelRatio: this.renderer.getPixelRatio(),
      quality: this.quality,
    };
  }
}

/** Race cameras: low side view that pulls back with speed, launch close-up, finish-line camera. */
export class CameraDirector {
  mode: 'menu' | 'burnout' | 'stage' | 'launch' | 'chase' | 'finish' = 'menu';
  private pos = new THREE.Vector3(0, 1.4, 12);
  private look = new THREE.Vector3();
  private rel = new THREE.Vector3();
  private aimRel = new THREE.Vector3();
  private modeT = 0;
  private menuAngle = 0;

  constructor(private readonly camera: THREE.PerspectiveCamera) {}

  set(mode: CameraDirector['mode']) {
    if (mode !== this.mode) {
      this.mode = mode;
      this.modeT = 0;
      if (mode !== 'chase' && this.camera.zoom !== 1) {
        this.camera.zoom = 1;
        this.camera.updateProjectionMatrix();
      }
    }
  }

  /** Ease the camera zoom (below 1 widens the view) without touching the FOV the renderer sets. */
  private zoomTo(z: number, dt: number) {
    const next = this.camera.zoom + (z - this.camera.zoom) * (1 - Math.exp(-dt * 2));
    if (Math.abs(next - this.camera.zoom) > 1e-4) {
      this.camera.zoom = next;
      this.camera.updateProjectionMatrix();
    }
  }

  update(dt: number, target: { x: number; z: number; v: number }, rivalX: number | null) {
    this.modeT += dt;
    const p = new THREE.Vector3();
    const l = new THREE.Vector3();
    // Upright phones show a narrow slice sideways: come closer so the car still fills the frame.
    const portraitish = this.camera.aspect < 1 ? 0.72 : this.camera.aspect < 1.6 ? 1.15 : 1;
    switch (this.mode) {
      case 'menu': {
        this.menuAngle += dt * 0.12;
        const r = 8.5 * portraitish;
        // An ellipse that stays between the centre barrier and the near wall.
        const oz = Math.min(5.6, Math.max(0.7, target.z + Math.sin(this.menuAngle) * 3.2));
        p.set(target.x + Math.cos(this.menuAngle) * r, 1.5, oz);
        l.set(target.x, 0.9, target.z);
        break;
      }
      case 'burnout':
        // Front three-quarter: the smoke rolls away behind the car instead of over the lens.
        p.set(target.x + 7.2 * portraitish, 1.35, target.z + 2.9);
        l.set(target.x - 1.2, 0.75, target.z - 0.5);
        break;
      case 'stage':
        // Front three-quarter, with the tree and the beams in view while you creep in.
        p.set(target.x + 6.8 * portraitish, 1.3, target.z + 2.9);
        l.set(target.x - 0.6, 0.8, target.z - 0.8);
        break;
      case 'launch':
        // Low, just behind and outside the rear wheel: the squat and the smoke sell the launch.
        p.set(target.x - 4.8 * Math.min(1, portraitish + 0.1), 0.75, target.z + 2.9);
        l.set(target.x + 1.4, 0.8, target.z - 0.3);
        break;
      case 'chase': {
        // Three-quarter rear chase, inside the strip (outside it the barriers and fence get in the way).
        // Framed relative to the car, so the camera never lags or jitters at speed.
        const k = Math.min(1, target.v / 45);
        const lead = rivalX !== null ? Math.max(-2, Math.min(4, (rivalX - target.x) * 0.3)) : 0;
        // Upright screens are narrow: sit more directly behind the car so it stays centred.
        const side = this.camera.aspect < 1 ? 0.45 : 1;
        // Low, close three-quarter rear: the car fills more of the frame and the HUD bar stays over the sky.
        const rel = new THREE.Vector3((-6.3 - 1.8 * k) * Math.min(1, portraitish + 0.08), 1.75 + 0.2 * k, 2.5 * side);
        const aim = new THREE.Vector3(4.5 + 5 * k + lead, 0.35, (-0.7 - (rivalX !== null ? 0.5 : 0)) * side);
        // Speed shows as a gentle widening of the view (no blur).
        this.zoomTo(1 / (1 + 0.14 * k), dt);
        if (this.modeT <= dt) {
          this.rel.copy(this.pos).sub(new THREE.Vector3(target.x, 0, target.z));
          this.aimRel.copy(this.look).sub(new THREE.Vector3(target.x, 0, target.z));
        }
        const kk = 1 - Math.exp(-dt * 2.5);
        this.rel.lerp(rel, kk);
        this.aimRel.lerp(aim, kk);
        this.pos.set(target.x + this.rel.x, this.rel.y, target.z + this.rel.z);
        this.look.set(target.x + this.aimRel.x, this.aimRel.y, target.z + this.aimRel.z);
        this.camera.position.copy(this.pos);
        this.camera.lookAt(this.look);
        return;
      }
      case 'finish':
        // Trackside at the stripe, just inside the curb: both cars cross in front of it.
        p.set(414, 1.2, 5.6);
        l.set(Math.min(target.x, 432), 0.85, 0);
        break;
    }
    const snap = this.modeT < dt * 1.5 && (this.mode === 'launch' || this.mode === 'finish');
    const k = snap ? 1 : 1 - Math.exp(-dt * 4);
    this.pos.lerp(p, k);
    this.look.lerp(l, k);
    this.camera.position.copy(this.pos);
    this.camera.lookAt(this.look);
  }

  get elapsed() {
    return this.modeT;
  }
}

export type GarageFocus = 'overview' | 'front' | 'rear' | 'side' | 'wheel' | 'top' | 'interior' | 'profile';

const FOCUS: Record<GarageFocus, { az: number; el: number; dist: number; t: [number, number, number] }> = {
  overview: { az: 0.75, el: 0.16, dist: 9.5, t: [0, 0.85, 0] },
  front: { az: 0.38, el: 0.16, dist: 8, t: [1.2, 0.75, 0] },
  rear: { az: Math.PI - 0.5, el: 0.2, dist: 8, t: [-1.2, 0.85, 0] },
  side: { az: Math.PI / 2, el: 0.08, dist: 9.5, t: [0, 0.85, 0] },
  wheel: { az: 1.15, el: 0.06, dist: 5, t: [1.2, 0.5, 0.6] },
  top: { az: 0.6, el: 0.5, dist: 8.5, t: [0.5, 1.1, 0] },
  interior: { az: Math.PI / 2 + 0.1, el: 0.12, dist: 5, t: [-0.3, 1.15, 0] },
  // Home and showroom: dead side-on, slightly above the sills, the whole car on the turntable.
  profile: { az: Math.PI / 2, el: 0.07, dist: 8.6, t: [0, 0.8, 0] },
};

/** Garage camera: drag to orbit, pinch to zoom, glides to the part being edited. */
export class GarageCamera {
  private az = FOCUS.overview.az;
  private el = FOCUS.overview.el;
  private dist = FOCUS.overview.dist;
  private readonly target = new THREE.Vector3(...FOCUS.overview.t);
  private goal = { ...FOCUS.overview, t: new THREE.Vector3(...FOCUS.overview.t) };
  private idle = 0;
  /** Slow turntable drift after 8 s idle. Off for the side-on home and showroom shots. */
  drift = true;

  constructor(private readonly camera: THREE.PerspectiveCamera) {}

  focus(f: GarageFocus) {
    const p = FOCUS[f];
    // Go the short way round.
    let az = p.az;
    while (az - this.az > Math.PI) az -= Math.PI * 2;
    while (this.az - az > Math.PI) az += Math.PI * 2;
    this.goal = { ...p, az, t: new THREE.Vector3(...p.t) };
    this.idle = 0;
  }

  orbit(dx: number, dy: number) {
    this.goal.az += dx * 0.008;
    this.goal.el = Math.max(0.02, Math.min(1.2, this.goal.el + dy * 0.006));
    this.idle = 0;
  }

  zoom(scale: number) {
    this.goal.dist = Math.max(3.5, Math.min(14, this.goal.dist / scale));
    this.idle = 0;
  }

  update(dt: number) {
    this.idle += dt;
    const k = 1 - Math.exp(-dt * 5);
    this.az += (this.goal.az - this.az) * k;
    this.el += (this.goal.el - this.el) * k;
    this.dist += (this.goal.dist - this.dist) * k;
    this.target.lerp(this.goal.t, k);
    // A slow drift when left alone, like a turntable.
    if (this.drift && this.idle > 8) this.goal.az += dt * 0.05;
    const portraitish = this.camera.aspect < 1.6 ? 1.15 : 1;
    const d = this.dist * portraitish;
    this.camera.position.set(
      this.target.x + Math.cos(this.el) * Math.cos(this.az) * d,
      Math.max(0.15, this.target.y + Math.sin(this.el) * d),
      this.target.z + Math.cos(this.el) * Math.sin(this.az) * d,
    );
    this.camera.lookAt(this.target);
  }
}
