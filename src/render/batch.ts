import * as THREE from 'three';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';

/** Collects many small pieces per material and merges them into one mesh each: few draw calls on the phone. */
export class Batch {
  private parts = new Map<THREE.Material, THREE.BufferGeometry[]>();
  add(geo: THREE.BufferGeometry, mat: THREE.Material, pos: [number, number, number], rot: [number, number, number] = [0, 0, 0], scale: [number, number, number] = [1, 1, 1]) {
    const g = geo.clone();
    g.applyMatrix4(new THREE.Matrix4().compose(new THREE.Vector3(...pos), new THREE.Quaternion().setFromEuler(new THREE.Euler(...rot)), new THREE.Vector3(...scale)));
    const list = this.parts.get(mat) ?? [];
    list.push(g);
    this.parts.set(mat, list);
  }
  build(into: THREE.Group) {
    for (const [mat, raw] of this.parts) {
      // Merging needs all-indexed or all-non-indexed pieces.
      const list = raw.some((g) => !g.index) ? raw.map((g) => (g.index ? g.toNonIndexed() : g)) : raw;
      const merged = mergeGeometries(list, false);
      if (!merged) continue;
      into.add(new THREE.Mesh(merged, mat));
      for (const g of new Set([...list, ...raw])) g.dispose();
    }
    this.parts.clear();
  }
}
