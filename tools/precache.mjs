// Writes dist/precache.json: every file the service worker downloads so the installed app runs offline.
import { readdirSync, statSync, writeFileSync } from 'node:fs';
import { join, relative, sep } from 'node:path';

export function writePrecache(dist = 'dist') {
  const files = [];
  const walk = (d) => {
    for (const f of readdirSync(d)) {
      if (f === '.git') continue;
      const p = join(d, f);
      if (statSync(p).isDirectory()) walk(p);
      else files.push(relative(dist, p).split(sep).join('/'));
    }
  };
  walk(dist);
  const list = files.filter((f) => !f.endsWith('.crt') && f !== 'precache.json' && f !== 'sw.js' && f !== '.nojekyll' && !f.endsWith('report.json'));
  // A new version per build, so an installed app swaps to the new build the next time it is online.
  writeFileSync(join(dist, 'precache.json'), JSON.stringify({ version: Date.now().toString(36), files: ['./', ...list] }));
  return list.length;
}
