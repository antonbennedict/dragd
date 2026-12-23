import * as THREE from 'three';

/** Layer for things that must stay sharp: cars, their shadows and glows, smoke. Everything else is background. */
export const SHARP_LAYER = 1;

export function setSharp(obj: THREE.Object3D) {
  obj.traverse((o) => o.layers.set(SHARP_LAYER));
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

  constructor() {
    this.rt = new THREE.WebGLRenderTarget(4, 4, { type: THREE.HalfFloatType, depthBuffer: true });
    this.mat = new THREE.ShaderMaterial({
      uniforms: { tSrc: { value: this.rt.texture }, uDir: { value: new THREE.Vector2() } },
      vertexShader: 'varying vec2 vUv; void main(){ vUv = uv; gl_Position = vec4(position.xy, 0.0, 1.0); }',
      fragmentShader: `
        uniform sampler2D tSrc; uniform vec2 uDir; varying vec2 vUv;
        void main() {
          vec4 c = vec4(0.0);
          float w = 0.0;
          for (int i = -6; i <= 6; i++) {
            float t = float(i) / 6.0;
            float k = 1.0 - abs(t) * 0.5;
            c += texture2D(tSrc, vUv + uDir * t) * k;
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

  /** blurPx: blur length in screen pixels (0 = off). */
  render(renderer: THREE.WebGLRenderer, scene: THREE.Scene, camera: THREE.Camera, blurPx: number) {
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
    (this.mat.uniforms.uDir!.value as THREE.Vector2).set(blurPx / size.x, 0);
    renderer.render(this.quadScene, this.quadCam);
    // 3) sharp layer on top
    const bg = scene.background;
    const fog = scene.fog;
    scene.background = null;
    const auto = renderer.autoClear;
    renderer.autoClear = false;
    renderer.clearDepth();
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
