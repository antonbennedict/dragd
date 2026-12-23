import * as THREE from 'three';

/**
 * Pooled soft-particle smoke. Exhaust smoke density comes from the sim's AFR-based smoke value;
 * tyre smoke from wheel slip. Phase 1 version: soft round sprites with growth, rise, drift and fade.
 * Phase 2 replaces the sprite with a lit flipbook and half-resolution rendering.
 */
export class Smoke {
  readonly points: THREE.Points;
  private readonly pos: Float32Array;
  private readonly vel: Float32Array;
  private readonly age: Float32Array;
  private readonly life: Float32Array;
  private readonly size0: Float32Array;
  private readonly grow: Float32Array;
  private readonly shade: Float32Array;
  private readonly alpha0: Float32Array;
  private readonly sizeAttr: THREE.BufferAttribute;
  private readonly alphaAttr: THREE.BufferAttribute;
  private readonly shadeAttr: THREE.BufferAttribute;
  private next = 0;
  private carry = new Map<string, number>();

  constructor(readonly max: number) {
    const geo = new THREE.BufferGeometry();
    this.pos = new Float32Array(max * 3);
    this.vel = new Float32Array(max * 3);
    this.age = new Float32Array(max).fill(1e9);
    this.life = new Float32Array(max).fill(1);
    this.size0 = new Float32Array(max);
    this.grow = new Float32Array(max);
    this.shade = new Float32Array(max);
    this.alpha0 = new Float32Array(max);
    geo.setAttribute('position', new THREE.BufferAttribute(this.pos, 3).setUsage(THREE.DynamicDrawUsage));
    this.sizeAttr = new THREE.BufferAttribute(new Float32Array(max), 1).setUsage(THREE.DynamicDrawUsage);
    this.alphaAttr = new THREE.BufferAttribute(new Float32Array(max), 1).setUsage(THREE.DynamicDrawUsage);
    this.shadeAttr = new THREE.BufferAttribute(new Float32Array(max), 1).setUsage(THREE.DynamicDrawUsage);
    geo.setAttribute('size', this.sizeAttr);
    geo.setAttribute('alpha', this.alphaAttr);
    geo.setAttribute('shade', this.shadeAttr);
    const mat = new THREE.ShaderMaterial({
      transparent: true,
      depthWrite: false,
      uniforms: { uScale: { value: 400 } },
      vertexShader: `
        attribute float size; attribute float alpha; attribute float shade;
        varying float vA; varying float vS; uniform float uScale;
        void main() {
          vec4 mv = modelViewMatrix * vec4(position, 1.0);
          gl_Position = projectionMatrix * mv;
          gl_PointSize = size * uScale / -mv.z;
          vA = alpha; vS = shade;
        }`,
      fragmentShader: `
        varying float vA; varying float vS;
        void main() {
          vec2 d = gl_PointCoord - 0.5;
          float r = length(d) * 2.0;
          if (r > 1.0) discard;
          float soft = pow(1.0 - r, 2.2);
          // Lumpy edge so it reads as smoke, not a disc.
          float n = sin(d.x * 19.0 + vS * 40.0) * sin(d.y * 17.0 - vS * 30.0) * 0.18;
          float a = clamp(soft + n * soft, 0.0, 1.0) * vA;
          vec3 c = mix(vec3(0.05, 0.05, 0.055), vec3(0.82, 0.82, 0.84), vS);
          gl_FragColor = vec4(c, a);
        }`,
    });
    this.points = new THREE.Points(geo, mat);
    this.points.frustumCulled = false;
  }

  setViewportHeight(px: number, fovDeg: number) {
    (this.points.material as THREE.ShaderMaterial).uniforms.uScale!.value = px / (2 * Math.tan((fovDeg * Math.PI) / 360));
  }

  private spawn(p: THREE.Vector3, v: THREE.Vector3, life: number, size: number, grow: number, shade: number, alpha: number) {
    const i = this.next;
    this.next = (this.next + 1) % this.max;
    this.pos.set([p.x, p.y, p.z], i * 3);
    this.vel.set([v.x, v.y, v.z], i * 3);
    this.age[i] = 0;
    this.life[i] = life;
    this.size0[i] = size;
    this.grow[i] = grow;
    this.shade[i] = shade;
    this.alpha0[i] = alpha;
  }

  /**
   * Emit for one car this frame. `density` 0..1 from the sim (black exhaust), `tire` 0..1 (white tyre smoke).
   */
  emit(key: string, dt: number, exhaust: THREE.Vector3, rearWheels: THREE.Vector3[], carVel: number, density: number, tire: number, rate: number) {
    const k = this.carry.get(key) ?? 0;
    let budget = k + dt * rate * (density * 1.2 + tire * 1.6);
    const tmp = new THREE.Vector3();
    while (budget >= 1) {
      budget -= 1;
      if (Math.random() < density / Math.max(1e-3, density + tire)) {
        tmp.set(-1.5 - Math.random() * 1.5 + carVel * 0.55, 0.15 + Math.random() * 0.5, (Math.random() - 0.5) * 0.8);
        this.spawn(exhaust, tmp, 2 + Math.random() * 2, 0.4, 1.8 + density * 1.8, 0.05 + 0.1 * Math.random(), 0.06 + 0.4 * density);
      } else {
        const w = rearWheels[Math.floor(Math.random() * rearWheels.length)]!;
        tmp.set(-2 - Math.random() * 2 + carVel * 0.6, 0.2 + Math.random() * 0.4, (Math.random() - 0.5) * 2.2);
        this.spawn(w, tmp, 3 + Math.random() * 2.5, 0.9, 2.4, 0.85 + Math.random() * 0.15, 0.13 * Math.min(1, tire + 0.25));
      }
    }
    this.carry.set(key, budget);
  }

  update(dt: number, wind = 0.4) {
    const sizes = this.sizeAttr.array as Float32Array;
    const alphas = this.alphaAttr.array as Float32Array;
    const shades = this.shadeAttr.array as Float32Array;
    for (let i = 0; i < this.max; i++) {
      const a = (this.age[i]! += dt);
      const life = this.life[i]!;
      if (a >= life) { alphas[i] = 0; sizes[i] = 0; continue; }
      const t = a / life;
      const drag = Math.exp(-dt * 1.6);
      const j = i * 3;
      this.vel[j] = this.vel[j]! * drag + wind * dt * 0.6;
      this.vel[j + 1] = this.vel[j + 1]! * drag + 0.35 * dt;
      this.vel[j + 2] = this.vel[j + 2]! * drag;
      this.pos[j] = this.pos[j]! + this.vel[j]! * dt;
      this.pos[j + 1] = Math.max(0.15, this.pos[j + 1]! + this.vel[j + 1]! * dt);
      this.pos[j + 2] = this.pos[j + 2]! + this.vel[j + 2]! * dt;
      sizes[i] = this.size0[i]! + this.grow[i]! * Math.sqrt(a);
      alphas[i] = this.alpha0[i]! * (t < 0.08 ? t / 0.08 : 1 - Math.pow((t - 0.08) / 0.92, 1.4));
      shades[i] = this.shade[i]!;
    }
    (this.points.geometry.getAttribute('position') as THREE.BufferAttribute).needsUpdate = true;
    this.sizeAttr.needsUpdate = true;
    this.alphaAttr.needsUpdate = true;
    this.shadeAttr.needsUpdate = true;
  }

  clear() {
    this.age.fill(1e9);
  }
}
