import * as THREE from 'three';

/** 4x4 flipbook of billowing puffs, generated once from layered value noise. Frame = age. */
function makeFlipbook(): THREE.CanvasTexture {
  const N = 4, S = 128;
  const c = document.createElement('canvas');
  c.width = c.height = N * S;
  const g = c.getContext('2d')!;
  const img = g.createImageData(N * S, N * S);
  const L = 64;
  const lat = new Float32Array(L * L * 4);
  let seed = 9;
  for (let i = 0; i < lat.length; i++) lat[i] = (seed = (seed * 16807) % 2147483647) / 2147483647;
  const noise = (x: number, y: number, layer: number) => {
    const xi = Math.floor(x), yi = Math.floor(y), xf = x - xi, yf = y - yi;
    const at = (a: number, b: number) => lat[((((b % L) + L) % L) * L + (((a % L) + L) % L)) * 4 + layer]!;
    const u = xf * xf * (3 - 2 * xf), v = yf * yf * (3 - 2 * yf);
    return (at(xi, yi) * (1 - u) + at(xi + 1, yi) * u) * (1 - v) + (at(xi, yi + 1) * (1 - u) + at(xi + 1, yi + 1) * u) * v;
  };
  for (let f = 0; f < N * N; f++) {
    const t = f / (N * N - 1);
    const ox = (f % N) * S, oy = Math.floor(f / N) * S;
    for (let y = 0; y < S; y++) {
      for (let x = 0; x < S; x++) {
        const dx = (x - S / 2) / (S / 2), dy = (y - S / 2) / (S / 2);
        const r = Math.sqrt(dx * dx + dy * dy);
        // The puff expands and loosens with age.
        const sc = 3 + t * 2;
        let n = 0, amp = 0.5;
        for (let o = 0; o < 4; o++) {
          n += noise(dx * sc * (1 << o) + f * 0.7 + 10, dy * sc * (1 << o) - f * 0.4 + 10, o) * amp;
          amp *= 0.5;
        }
        const edge = 0.55 + 0.4 * n - t * 0.15;
        let a = Math.max(0, Math.min(1, (edge - r) / 0.35));
        a *= 0.55 + 0.6 * n;
        a *= 1 - t * 0.35;
        // Baked lighting: lit from above, darker underneath.
        const lit = 0.75 + 0.175 * -dy + 0.25 * (n - 0.5);
        const i = ((oy + y) * N * S + (ox + x)) * 4;
        const v = Math.max(0, Math.min(255, lit * 255));
        img.data[i] = v;
        img.data[i + 1] = v;
        img.data[i + 2] = v;
        img.data[i + 3] = Math.max(0, Math.min(255, a * 255));
      }
    }
  }
  g.putImageData(img, 0, 0);
  const tex = new THREE.CanvasTexture(c);
  tex.colorSpace = THREE.SRGBColorSpace;
  return tex;
}

/**
 * Pooled smoke on camera-facing instanced quads (no point-size cap, so big close-up clouds work on iPhone).
 * Exhaust density comes from the sim's AFR smoke value, tyre smoke from wheel slip. Particles billow
 * (flipbook), grow, rise, drift with the wind, linger, fade into the ground with no hard edge, and pick up
 * the warm colour of the light poles they pass.
 */
const BACK = new THREE.Vector3(-1, 0, 0);

export class Smoke {
  readonly mesh: THREE.Mesh;
  private readonly geo: THREE.InstancedBufferGeometry;
  private readonly pos: Float32Array;
  private readonly vel: Float32Array;
  private readonly age: Float32Array;
  private readonly life: Float32Array;
  private readonly size0: Float32Array;
  private readonly grow: Float32Array;
  private readonly shade0: Float32Array;
  private readonly alpha0: Float32Array;
  private readonly rotS: Float32Array;
  private readonly aPos: THREE.InstancedBufferAttribute;
  private readonly aSize: THREE.InstancedBufferAttribute;
  private readonly aAlpha: THREE.InstancedBufferAttribute;
  private readonly aShade: THREE.InstancedBufferAttribute;
  private readonly aFrame: THREE.InstancedBufferAttribute;
  private readonly aRot: THREE.InstancedBufferAttribute;
  private next = 0;
  private carry = new Map<string, number>();
  private readonly tmp = new THREE.Vector3();

  constructor(readonly max: number) {
    this.geo = new THREE.InstancedBufferGeometry();
    const base = new THREE.PlaneGeometry(1, 1);
    this.geo.index = base.index;
    this.geo.setAttribute('position', base.getAttribute('position'));
    this.geo.setAttribute('uv', base.getAttribute('uv'));
    const mk = (n: number) => new THREE.InstancedBufferAttribute(new Float32Array(max * n), n).setUsage(THREE.DynamicDrawUsage);
    this.aPos = mk(3);
    this.aSize = mk(1);
    this.aAlpha = mk(1);
    this.aShade = mk(1);
    this.aFrame = mk(1);
    this.aRot = mk(1);
    this.geo.setAttribute('iPos', this.aPos);
    this.geo.setAttribute('iSize', this.aSize);
    this.geo.setAttribute('iAlpha', this.aAlpha);
    this.geo.setAttribute('iShade', this.aShade);
    this.geo.setAttribute('iFrame', this.aFrame);
    this.geo.setAttribute('iRot', this.aRot);
    this.geo.instanceCount = max;
    this.pos = new Float32Array(max * 3);
    this.vel = new Float32Array(max * 3);
    this.age = new Float32Array(max).fill(1e9);
    this.life = new Float32Array(max).fill(1);
    this.size0 = new Float32Array(max);
    this.grow = new Float32Array(max);
    this.shade0 = new Float32Array(max);
    this.alpha0 = new Float32Array(max);
    this.rotS = new Float32Array(max);
    const mat = new THREE.ShaderMaterial({
      transparent: true,
      depthWrite: false,
      uniforms: {
        tFlip: { value: makeFlipbook() },
        uAmbient: { value: new THREE.Color(0.22, 0.23, 0.27) },
        uWarm: { value: new THREE.Color(1.0, 0.78, 0.5) },
        uPoleStep: { value: 40 },
        uPoleStart: { value: -70 },
      },
      vertexShader: `
        attribute vec3 iPos; attribute float iSize; attribute float iAlpha; attribute float iShade; attribute float iFrame; attribute float iRot;
        varying vec2 vUv; varying float vA; varying float vS; varying float vY; varying float vWarm;
        uniform float uPoleStep; uniform float uPoleStart;
        void main() {
          vec3 right = vec3(viewMatrix[0][0], viewMatrix[1][0], viewMatrix[2][0]);
          vec3 up = vec3(viewMatrix[0][1], viewMatrix[1][1], viewMatrix[2][1]);
          float c = cos(iRot), s = sin(iRot);
          vec2 p = vec2(position.x * c - position.y * s, position.x * s + position.y * c);
          vec3 world = iPos + (right * p.x + up * p.y) * iSize;
          vY = world.y;
          // Near a light pole the smoke catches warm floodlight.
          float d = mod(world.x - uPoleStart, uPoleStep);
          d = min(d, uPoleStep - d) / (uPoleStep * 0.5);
          vWarm = (1.0 - smoothstep(0.0, 0.7, d)) * 0.6;
          float f = floor(iFrame);
          vUv = (uv + vec2(mod(f, 4.0), 3.0 - floor(f / 4.0))) / 4.0;
          vA = iAlpha; vS = iShade;
          gl_Position = projectionMatrix * viewMatrix * vec4(world, 1.0);
        }`,
      fragmentShader: `
        uniform sampler2D tFlip; uniform vec3 uAmbient; uniform vec3 uWarm;
        varying vec2 vUv; varying float vA; varying float vS; varying float vY; varying float vWarm;
        void main() {
          vec4 t = texture2D(tFlip, vUv);
          // Soft where it meets the ground: no hard intersection line.
          float ground = smoothstep(0.0, 0.45, vY);
          float a = t.a * vA * ground;
          if (a < 0.003) discard;
          vec3 smokeCol = mix(vec3(0.05, 0.05, 0.055), vec3(0.86, 0.86, 0.88), vS);
          vec3 light = uAmbient + uWarm * vWarm;
          // Thin wisps let floodlight through and glow; dense cores stay shaded (cheap translucency).
          float thin = 1.0 - smoothstep(0.15, 0.85, t.a);
          vec3 col = smokeCol * t.rgb * (light * 2.4 + 0.3) * (1.0 + thin * 0.45 * vS);
          gl_FragColor = vec4(col, a);
          #include <colorspace_fragment>
        }`,
    });
    this.mesh = new THREE.Mesh(this.geo, mat);
    this.mesh.frustumCulled = false;
    this.mesh.renderOrder = 5;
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
    this.shade0[i] = shade;
    this.alpha0[i] = alpha;
    this.rotS[i] = Math.random() * Math.PI * 2;
  }

  /**
   * Emit for one car this frame. `density` 0..1 from the sim (black exhaust), `tire` 0..1 (white tyre smoke).
   * Exhaust exits backwards out of the pipe; tyre smoke rolls out low and wide behind the driven wheels.
   */
  emit(key: string, dt: number, exhaust: THREE.Vector3, rearWheels: THREE.Vector3[], carVel: number, density: number, tire: number, rate: number, dir: THREE.Vector3 = BACK) {
    let budget = (this.carry.get(key) ?? 0) + dt * rate * (density * 1.3 + tire * 1.8);
    const v = this.tmp;
    while (budget >= 1) {
      budget -= 1;
      if (Math.random() < density / Math.max(1e-3, density + tire)) {
        // Out of the pipe along its direction (rear, side exit or hood stack), then carried by the car's wake.
        const out = 2.5 + Math.random() * 2;
        v.set(carVel * 0.6 + dir.x * out, 0.2 + Math.random() * 0.6 + dir.y * out, (Math.random() - 0.5) * 1.2 + dir.z * out);
        this.spawn(exhaust, v, 2.2 + Math.random() * 2.5, 0.35 + density * 0.3, 1.4 + density * 2.2, 0.06 * Math.random(), 0.05 + 0.5 * density);
      } else {
        const w = rearWheels[Math.floor(Math.random() * rearWheels.length)]!;
        v.set(carVel * 0.55 - 1.5 - Math.random() * 2.5, 0.15 + Math.random() * 0.35, (Math.random() - 0.5) * 2.6);
        this.spawn(w, v, 3.5 + Math.random() * 3, 0.9, 2.6, 0.85 + Math.random() * 0.15, 0.16 * Math.min(1, tire + 0.25));
      }
    }
    this.carry.set(key, budget);
  }

  /** One-off cloud: a shift puff or the launch hit before the turbo spools. */
  burst(at: THREE.Vector3, count: number, density: number, carVel: number, dir: THREE.Vector3 = BACK) {
    const v = this.tmp;
    for (let k = 0; k < count; k++) {
      const out = 1 + Math.random() * 2;
      v.set(carVel * 0.5 + dir.x * out, 0.3 + Math.random() * 0.7 + dir.y * out, (Math.random() - 0.5) * 1.4 + dir.z * out);
      this.spawn(at, v, 1.8 + Math.random() * 1.5, 0.4, 1.8 + density * 1.5, 0.05, 0.12 + 0.4 * density);
    }
  }

  update(dt: number, wind = 0.5) {
    const P = this.aPos.array as Float32Array;
    const S = this.aSize.array as Float32Array;
    const A = this.aAlpha.array as Float32Array;
    const H = this.aShade.array as Float32Array;
    const F = this.aFrame.array as Float32Array;
    const R = this.aRot.array as Float32Array;
    const drag = Math.exp(-dt * 1.4);
    for (let i = 0; i < this.max; i++) {
      const a = (this.age[i]! += dt);
      const life = this.life[i]!;
      const j = i * 3;
      if (a >= life) {
        A[i] = 0;
        S[i] = 0;
        continue;
      }
      const t = a / life;
      this.vel[j] = this.vel[j]! * drag + wind * dt * 0.7;
      this.vel[j + 1] = this.vel[j + 1]! * drag + 0.28 * dt;
      this.vel[j + 2] = this.vel[j + 2]! * drag + 0.12 * dt;
      this.pos[j] = this.pos[j]! + this.vel[j]! * dt;
      this.pos[j + 1] = Math.max(0.05, this.pos[j + 1]! + this.vel[j + 1]! * dt);
      this.pos[j + 2] = this.pos[j + 2]! + this.vel[j + 2]! * dt;
      P[j] = this.pos[j]!;
      P[j + 1] = this.pos[j + 1]!;
      P[j + 2] = this.pos[j + 2]!;
      S[i] = this.size0[i]! + this.grow[i]! * Math.sqrt(a);
      A[i] = this.alpha0[i]! * (t < 0.06 ? t / 0.06 : Math.pow(1 - (t - 0.06) / 0.94, 1.3));
      H[i] = this.shade0[i]! + t * 0.25;
      F[i] = Math.min(15, t * 16);
      R[i] = this.rotS[i]! + a * 0.25;
    }
    this.aPos.needsUpdate = true;
    this.aSize.needsUpdate = true;
    this.aAlpha.needsUpdate = true;
    this.aShade.needsUpdate = true;
    this.aFrame.needsUpdate = true;
    this.aRot.needsUpdate = true;
  }

  clear() {
    this.age.fill(1e9);
  }
}
