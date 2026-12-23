// Compress a cleaned car for the web: prune unused data and Meshopt-compress geometry.
// Texture size is capped in the Blender export (race 1024 px, garage 2048 px).
// Usage: node tools/pack-car.mjs <car_id>
// KTX2 textures need KTX-Software's `toktx` on PATH; until then textures stay WebP.
import { execSync } from 'node:child_process';
import { statSync } from 'node:fs';

const id = process.argv[2];
if (!id) throw new Error('usage: node tools/pack-car.mjs <car_id>');
const run = (cmd) => execSync(`npx gltf-transform ${cmd}`, { stdio: 'pipe' });
for (const name of ['race', 'garage']) {
  const f = `public/cars/${id}/${name}.glb`;
  const before = statSync(f).size;
  run(`prune ${f} ${f}`);
  run(`meshopt ${f} ${f} --level medium`);
  console.log(`${name}: ${(before / 1048576).toFixed(2)} MB -> ${(statSync(f).size / 1048576).toFixed(2)} MB`);
}
