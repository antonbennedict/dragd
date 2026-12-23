import * as THREE from 'three';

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
  render(renderer: THREE.WebGLRenderer, scene: THREE.Scene, camera: THREE.Camera, blurPx: number, center = new THREE.Vector2(0.5, 0.5)) {
    if (blurPx < 1.5) {
      camera.layers.enableAll();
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
    renderer.setRenderTarget(null);
    // 2) blur + tone map to screen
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
