// Deploy to GitHub Pages: build, add the offline precache list, and force-push dist/ to the gh-pages branch.
// Live at https://<user>.github.io/<repo>/ a minute or two later.
// Only models whose licence allows public sharing may be in public/cars/ when you run this (see data/models.json).
import { execSync } from 'node:child_process';
import { existsSync, rmSync, writeFileSync } from 'node:fs';
import { writePrecache } from './precache.mjs';

const remote = execSync('git remote get-url origin').toString().trim();
const sh = (cmd, cwd = 'dist') => execSync(cmd, { cwd, stdio: 'inherit', env: { ...process.env, GIT_TERMINAL_PROMPT: '0' } });

// Start clean: Vite keeps dist/.git between builds, and an old deploy repo must not leak into this one.
rmSync('dist', { recursive: true, force: true });
execSync('npm run build', { stdio: 'inherit' });
if (!existsSync('dist/cars')) console.warn('Warning: no car models in dist/cars; the deployed game will show placeholder boxes.');
const n = writePrecache();
writeFileSync('dist/.nojekyll', '');
const rev = execSync('git rev-parse --short HEAD').toString().trim();
sh('git init -q -b gh-pages');
sh('git add -A');
sh(`git commit -q -m "Deploy ${rev}"`);
sh(`git push -f ${remote} gh-pages`);
console.log(`\nDeployed ${rev} (${n} files) to the gh-pages branch.`);
