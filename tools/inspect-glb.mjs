// Usage: node tools/inspect-glb.mjs <file.glb>  — prints nodes, materials, triangle counts, bounds.
import { readFileSync } from 'node:fs';
const buf = readFileSync(process.argv[2]);
if (buf.readUInt32LE(0) !== 0x46546c67) throw new Error('not a GLB');
const jsonLen = buf.readUInt32LE(12);
const gltf = JSON.parse(buf.subarray(20, 20 + jsonLen).toString('utf8'));
const tris = (prim) => {
  const mode = prim.mode ?? 4;
  const n = prim.indices != null ? gltf.accessors[prim.indices].count : gltf.accessors[prim.attributes.POSITION].count;
  return mode === 4 ? n / 3 : 0;
};
let total = 0;
const meshInfo = (gltf.meshes ?? []).map((m) => {
  const t = m.primitives.reduce((a, p) => a + tris(p), 0);
  total += t;
  return { name: m.name, tris: t, mats: m.primitives.map((p) => gltf.materials?.[p.material]?.name ?? '-') };
});
console.log('asset', gltf.asset, 'extensionsUsed', gltf.extensionsUsed ?? []);
console.log('scenes', gltf.scenes?.length, 'nodes', gltf.nodes?.length, 'meshes', gltf.meshes?.length, 'materials', gltf.materials?.length, 'textures', gltf.textures?.length, 'images', gltf.images?.length);
console.log('TOTAL TRIANGLES', total);
const walk = (i, d) => {
  const n = gltf.nodes[i];
  const extra = [n.mesh != null ? `mesh#${n.mesh}(${meshInfo[n.mesh].tris} tris; ${[...new Set(meshInfo[n.mesh].mats)].join(',')})` : '', n.scale ? `S${JSON.stringify(n.scale)}` : '', n.rotation ? `R${JSON.stringify(n.rotation.map((v) => +v.toFixed(3)))}` : '', n.translation ? `T${JSON.stringify(n.translation.map((v) => +v.toFixed(3)))}` : '', n.matrix ? 'MATRIX' : ''].filter(Boolean).join(' ');
  if (d < 6) console.log('  '.repeat(d) + (n.name ?? `node${i}`) + ' ' + extra);
  (n.children ?? []).forEach((c) => walk(c, d + 1));
};
for (const s of gltf.scenes ?? []) s.nodes.forEach((n) => walk(n, 0));
console.log('MATERIALS:', (gltf.materials ?? []).map((m) => m.name).join(' | '));
// bounds of POSITION accessors (local space, not transformed)
let mn = [Infinity, Infinity, Infinity], mx = [-Infinity, -Infinity, -Infinity];
for (const m of gltf.meshes ?? []) for (const p of m.primitives) { const a = gltf.accessors[p.attributes.POSITION]; if (a.min) for (let k = 0; k < 3; k++) { mn[k] = Math.min(mn[k], a.min[k]); mx[k] = Math.max(mx[k], a.max[k]); } }
console.log('local POSITION bounds min', mn.map((v) => +v.toFixed(3)), 'max', mx.map((v) => +v.toFixed(3)));
