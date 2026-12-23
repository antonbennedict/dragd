// Fails if anything in src/sim imports rendering, audio, UI or DOM code. Keeps the sim testable alone.
import { readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
const bad = [];
for (const f of readdirSync('src/sim')) {
  const text = readFileSync(join('src/sim', f), 'utf8');
  for (const m of text.matchAll(/from\s+['"]([^'"]+)['"]/g)) {
    const p = m[1];
    if (p === 'three' || p.startsWith('three/') || /\/(render|audio|ui|platform|game)\//.test(p) || p.startsWith('../render') || p.startsWith('../ui') || p.startsWith('../audio') || p.startsWith('../game') || p.startsWith('../platform')) bad.push(`${f}: ${p}`);
  }
  if (/\b(document|window|navigator)\./.test(text)) bad.push(`${f}: touches the DOM`);
}
if (bad.length) { console.error('Sim boundary violations:\n' + bad.join('\n')); process.exit(1); }
console.log('sim imports clean');
