import * as THREE from 'three';
import { RGBELoader } from 'three/examples/jsm/loaders/RGBELoader.js';
import type { Quality } from '../game/save';
import { BackgroundBlur } from './post';

export interface RenderStats {
  fps: number;
  calls: number;
  triangles: number;
  geometries: number;
  textures: number;
  pixelRatio: number;
  quality: Quality;
}

const PIXEL_RATIO: Record<Quality, number> = { low: 1, medium: 1.5, high: 2 };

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
  /** Background blur length in screen pixels; set each frame from car speed. */
  blurPx = 0;
  envSource: 'procedural' | 'hdri' = 'procedural';

  constructor(readonly canvas: HTMLCanvasElement, quality: Quality) {
    this.quality = quality;
    this.renderer = new THREE.WebGLRenderer({ canvas, antialias: quality !== 'low', powerPreference: 'high-performance', alpha: false });
    this.renderer.outputColorSpace = THREE.SRGBColorSpace;
    this.renderer.toneMapping = THREE.ACESFilmicToneMapping;
    this.renderer.toneMappingExposure = 1.05;
    this.applyQuality();
    this.buildEnvironment();
    canvas.addEventListener('webglcontextlost', (e) => {
      e.preventDefault();
      this.contextLost = true;
    });
    canvas.addEventListener('webglcontextrestored', () => {
      this.contextLost = false;
      this.buildEnvironment();
    });
    window.addEventListener('resize', () => this.resize());
    this.resize();
  }

  private applyQuality() {
    this.renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, PIXEL_RATIO[this.quality]));
  }

  setQuality(q: Quality) {
    this.quality = q;
    this.applyQuality();
    this.resize();
  }

  resize() {
    const w = window.innerWidth;
    const h = window.innerHeight;
    this.renderer.setSize(w, h, false);
    this.camera.aspect = w / Math.max(1, h);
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
    this.scene.environment = this.envTarget.texture;
    pmrem.dispose();
    this.envSource = 'procedural';
    void this.tryHdri();

    this.scene.background = new THREE.Color(0x05060a);
    this.scene.fog = new THREE.Fog(0x07080c, 140, 700);
    for (const l of this.scene.children.filter((c) => (c as THREE.Light).isLight)) this.scene.remove(l);
    const hemi = new THREE.HemisphereLight(0x8d9ab8, 0x1d1813, 0.32);
    hemi.layers.enableAll();
    this.scene.add(hemi);
    // Main floodlight: high, warm, from the camera side, so the side of the car the player sees is lit.
    const key = new THREE.DirectionalLight(0xffe7c4, 1.7);
    key.position.set(-15, 28, 30);
    key.layers.enableAll();
    this.scene.add(key);
    // Cool rim from behind the cars to separate them from the dark wall.
    const rim = new THREE.DirectionalLight(0xb8c8ff, 0.7);
    rim.position.set(10, 12, -30);
    rim.layers.enableAll();
    this.scene.add(rim);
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
      this.scene.environment = this.envTarget.texture;
      tex.dispose();
      pmrem.dispose();
      this.envSource = 'hdri';
    }, undefined, () => { /* no HDRI dropped in: keep the procedural one */ });
  }

  render(now: number) {
    if (this.contextLost) return;
    this.blur.render(this.renderer, this.scene, this.camera, this.quality === 'low' ? 0 : this.blurPx);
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
  private modeT = 0;
  private menuAngle = 0;

  constructor(private readonly camera: THREE.PerspectiveCamera) {}

  set(mode: CameraDirector['mode']) {
    if (mode !== this.mode) {
      this.mode = mode;
      this.modeT = 0;
    }
  }

  update(dt: number, target: { x: number; z: number; v: number }, rivalX: number | null) {
    this.modeT += dt;
    const p = new THREE.Vector3();
    const l = new THREE.Vector3();
    const portraitish = this.camera.aspect < 1.6 ? 1.15 : 1;
    switch (this.mode) {
      case 'menu': {
        this.menuAngle += dt * 0.12;
        const r = 8.5 * portraitish;
        p.set(target.x + Math.cos(this.menuAngle) * r, 1.6, target.z + Math.sin(this.menuAngle) * r);
        l.set(target.x, 0.9, target.z);
        break;
      }
      case 'burnout':
        p.set(target.x - 6.5, 1.1, target.z + 6.2 * portraitish);
        l.set(target.x - 0.5, 0.8, target.z);
        break;
      case 'stage':
        p.set(target.x + 1.5, 1.25, target.z + 8.5 * portraitish);
        l.set(target.x - 0.3, 0.9, target.z - 1.2);
        break;
      case 'launch':
        // Low, close, just behind the rear wheel: the squat and the smoke sell the launch.
        p.set(target.x - 3.6, 0.55, target.z + 3.2);
        l.set(target.x + 0.5, 0.8, target.z);
        break;
      case 'chase': {
        const k = Math.min(1, target.v / 45);
        const dist = (9 + 7 * k) * portraitish;
        // Lead the car a little so the screen shows where it is going, and keep the rival in frame.
        const lead = 1.2 + 4 * k + (rivalX !== null ? Math.max(-3, Math.min(3, (rivalX - target.x) * 0.25)) : 0);
        p.set(target.x + lead - 2.2, 1.15 + 0.5 * k, target.z + dist);
        l.set(target.x + lead, 0.85, target.z - 2.2);
        break;
      }
      case 'finish':
        p.set(410, 1.4, 9.5);
        l.set(Math.min(target.x, 430), 0.9, 0);
        break;
    }
    const snap = this.modeT < dt * 1.5 && (this.mode === 'launch' || this.mode === 'finish');
    const k = snap ? 1 : 1 - Math.exp(-dt * (this.mode === 'chase' ? 9 : 4));
    this.pos.lerp(p, k);
    this.look.lerp(l, k);
    this.camera.position.copy(this.pos);
    this.camera.lookAt(this.look);
  }

  get elapsed() {
    return this.modeT;
  }
}
