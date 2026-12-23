import * as THREE from 'three';
import { EffectComposer } from 'three/examples/jsm/postprocessing/EffectComposer.js';
import { Pass } from 'three/examples/jsm/postprocessing/Pass.js';
import { ShaderPass } from 'three/examples/jsm/postprocessing/ShaderPass.js';
import { UnrealBloomPass } from 'three/examples/jsm/postprocessing/UnrealBloomPass.js';

/** Layer for things that must stay sharp: cars, their shadows and glows, smoke. Everything else is background. */
export const SHARP_LAYER = 1;

export function setSharp(obj: THREE.Object3D) {
  obj.traverse((o) => o.layers.set(SHARP_LAYER));
}

/** Background objects that can hide a car (the centre barrier). They stay blurred, but their depth is
 * written at full resolution before the cars draw, so a car behind them is still cut off correctly. */
export const OCCLUDER_LAYER = 2;

export function setOccluder(obj: THREE.Object3D) {
  obj.traverse((o) => o.layers.enable(OCCLUDER_LAYER));
}

/**
 * Motion blur on the background only. The track layer renders at half resolution into an HDR target,
 * gets a directional blur scaled by speed, and is composited to the screen; the cars then render on
 * top with a fresh depth buffer. At low speed it is skipped and the scene renders in one normal pass.
 */
export class BackgroundBlur {
  private rt: THREE.WebGLRenderTarget;
  private readonly quad: THREE.Mesh;
  private readonly quadScene = new THREE.Scene();
  private readonly quadCam = new THREE.OrthographicCamera(-1, 1, 1, -1, 0, 1);
  private readonly mat: THREE.ShaderMaterial;
  private readonly depthOnly = new THREE.MeshBasicMaterial({ colorWrite: false });

  constructor() {
    this.rt = new THREE.WebGLRenderTarget(4, 4, { type: THREE.HalfFloatType, depthBuffer: true });
    this.mat = new THREE.ShaderMaterial({
      uniforms: { tSrc: { value: this.rt.texture }, uCenter: { value: new THREE.Vector2(0.5, 0.5) }, uAmt: { value: 0 }, uAspect: { value: 1 } },
      vertexShader: 'varying vec2 vUv; void main(){ vUv = uv; gl_Position = vec4(position.xy, 0.0, 1.0); }',
      fragmentShader: `
        uniform sampler2D tSrc; uniform vec2 uCenter; uniform float uAmt; uniform float uAspect; varying vec2 vUv;
        void main() {
          // Radial streaks out of the vanishing point: what a forward-moving camera sees.
          // Nothing near the vanishing point moves, the screen edges move most.
          vec2 d = vUv - uCenter;
          float r = length(d * vec2(uAspect, 1.0));
          vec2 off = d * uAmt * smoothstep(0.05, 0.6, r);
          vec4 c = vec4(0.0);
          float w = 0.0;
          for (int i = 0; i <= 10; i++) {
            float t = float(i) / 10.0;
            float k = 1.0 - t * 0.6;
            c += texture2D(tSrc, vUv - off * t) * k;
            w += k;
          }
          gl_FragColor = c / w;
          #include <tonemapping_fragment>
          #include <colorspace_fragment>
        }`,
      toneMapped: true,
      depthTest: false,
      depthWrite: false,
    });
    this.quad = new THREE.Mesh(new THREE.PlaneGeometry(2, 2), this.mat);
    this.quad.frustumCulled = false;
    this.quadScene.add(this.quad);
  }

  /** blurPx: streak length in screen pixels at the screen edge (0 = off); center: vanishing point in UV. */
  /** target: null draws to the screen (tone mapped); a render target receives linear HDR for post-processing. */
  render(renderer: THREE.WebGLRenderer, scene: THREE.Scene, camera: THREE.Camera, blurPx: number, center = new THREE.Vector2(0.5, 0.5), target: THREE.WebGLRenderTarget | null = null) {
    if (blurPx < 1.5) {
      camera.layers.enableAll();
      renderer.setRenderTarget(target);
      renderer.render(scene, camera);
      return;
    }
    const size = renderer.getDrawingBufferSize(new THREE.Vector2());
    const w = Math.max(4, Math.floor(size.x / 2));
    const h = Math.max(4, Math.floor(size.y / 2));
    if (this.rt.width !== w || this.rt.height !== h) this.rt.setSize(w, h);
    // 1) background at half resolution
    camera.layers.set(0);
    renderer.setRenderTarget(this.rt);
    renderer.clear();
    renderer.render(scene, camera);
    renderer.setRenderTarget(target);
    // 2) blur into the target (tone mapped only when that is the screen)
    (this.mat.uniforms.uCenter!.value as THREE.Vector2).copy(center);
    this.mat.uniforms.uAmt!.value = (blurPx / size.x) * 2;
    this.mat.uniforms.uAspect!.value = size.x / size.y;
    renderer.render(this.quadScene, this.quadCam);
    // 3) sharp layer on top
    const bg = scene.background;
    const fog = scene.fog;
    scene.background = null;
    const auto = renderer.autoClear;
    renderer.autoClear = false;
    renderer.clearDepth();
    camera.layers.set(OCCLUDER_LAYER);
    scene.overrideMaterial = this.depthOnly;
    renderer.render(scene, camera);
    scene.overrideMaterial = null;
    camera.layers.set(SHARP_LAYER);
    renderer.render(scene, camera);
    renderer.autoClear = auto;
    scene.background = bg;
    scene.fog = fog;
    camera.layers.enableAll();
  }

  dispose() {
    this.rt.dispose();
    this.mat.dispose();
  }
}

/**
 * The "modern engine" finish for Medium and High: the scene (with the background blur above) renders into a
 * multisampled HDR target, bright lights bloom, then one pass tone maps and adds a soft vignette and fine grain.
 * Low skips all of it and draws straight to the screen.
 */
export class PostFX {
  readonly composer: EffectComposer;
  private readonly bloom: UnrealBloomPass;
  private readonly final: ShaderPass;
  private readonly scenePass: ScenePass;

  constructor(private readonly renderer: THREE.WebGLRenderer, blur: BackgroundBlur) {
    const rt = new THREE.WebGLRenderTarget(4, 4, { type: THREE.HalfFloatType, samples: 4 });
    this.composer = new EffectComposer(renderer, rt);
    this.scenePass = new ScenePass(blur);
    this.bloom = new UnrealBloomPass(new THREE.Vector2(256, 256), 0.45, 0.4, 1.0);
    this.final = new ShaderPass(FINAL_SHADER);
    this.composer.addPass(this.scenePass);
    this.composer.addPass(this.bloom);
    this.composer.addPass(this.final);
  }

  setSize(w: number, h: number, pixelRatio: number) {
    this.composer.setPixelRatio(pixelRatio);
    this.composer.setSize(w, h);
    // Bloom works on a chain of half-size mips; its base at half resolution is plenty and much cheaper.
    this.bloom.setSize(Math.round((w * pixelRatio) / 2), Math.round((h * pixelRatio) / 2));
    (this.final.uniforms.uRes!.value as THREE.Vector2).set(w * pixelRatio, h * pixelRatio);
  }

  /** bloom: strength (0 = off); garage uses less, the night strip more. */
  render(scene: THREE.Scene, camera: THREE.Camera, blurPx: number, center: THREE.Vector2, bloom: number, dt: number) {
    this.scenePass.set(scene, camera, blurPx, center);
    this.bloom.enabled = bloom > 0.01;
    this.bloom.strength = bloom;
    this.final.uniforms.uTime!.value = (this.final.uniforms.uTime!.value as number + dt) % 100;
    this.composer.render(dt);
  }

  dispose() {
    this.composer.dispose();
  }
}

class ScenePass extends Pass {
  private scene: THREE.Scene | null = null;
  private camera: THREE.Camera | null = null;
  private blurPx = 0;
  private center = new THREE.Vector2(0.5, 0.5);

  constructor(private readonly blur: BackgroundBlur) {
    super();
    this.needsSwap = false;
  }

  set(scene: THREE.Scene, camera: THREE.Camera, blurPx: number, center: THREE.Vector2) {
    this.scene = scene;
    this.camera = camera;
    this.blurPx = blurPx;
    this.center.copy(center);
  }

  override render(renderer: THREE.WebGLRenderer, _write: THREE.WebGLRenderTarget, read: THREE.WebGLRenderTarget) {
    if (!this.scene || !this.camera) return;
    renderer.setRenderTarget(read);
    renderer.clear();
    this.blur.render(renderer, this.scene, this.camera, this.blurPx, this.center, read);
  }
}

const FINAL_SHADER = {
  uniforms: {
    tDiffuse: { value: null },
    uTime: { value: 0 },
    uRes: { value: new THREE.Vector2(1, 1) },
  },
  vertexShader: 'varying vec2 vUv; void main(){ vUv = uv; gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0); }',
  fragmentShader: `
    uniform sampler2D tDiffuse; uniform float uTime; uniform vec2 uRes; varying vec2 vUv;
    float hash(vec2 p) { return fract(sin(dot(p, vec2(12.9898, 78.233))) * 43758.5453); }
    void main() {
      vec4 c = texture2D(tDiffuse, vUv);
      // A touch more saturation before tone mapping: night lights stay rich instead of washing out.
      float l = dot(c.rgb, vec3(0.2126, 0.7152, 0.0722));
      c.rgb = max(vec3(0.0), mix(vec3(l), c.rgb, 1.08));
      gl_FragColor = c;
      #include <tonemapping_fragment>
      #include <colorspace_fragment>
      // Vignette: the corners fall off gently, like a real lens.
      vec2 q = (vUv - 0.5) * vec2(uRes.x / uRes.y, 1.0);
      float v = smoothstep(1.15, 0.35, length(q));
      gl_FragColor.rgb *= mix(0.72, 1.0, v);
      // Fine animated grain hides banding in the dark sky and on the asphalt.
      float g = hash(vUv * uRes + fract(uTime) * 91.7) - 0.5;
      gl_FragColor.rgb += g * 0.022;
    }`,
};
