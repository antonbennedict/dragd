// Build, then serve the game over HTTPS on this PC's Wi-Fi address for testing on the iPhone.
import { execSync, spawn } from 'node:child_process';
import { networkInterfaces } from 'node:os';

execSync('npx vite build', { stdio: 'inherit' });
const ips = Object.values(networkInterfaces()).flat().filter((n) => n && n.family === 'IPv4' && !n.internal).map((n) => n.address);
console.log('\nOn your iPhone (same Wi-Fi), open Safari and go to:');
for (const ip of ips) console.log(`   https://${ip}:5443/`);
console.log('Safari will warn about the certificate (it is self-signed): tap "Show Details" > "visit this website".\n');
spawn('npx', ['vite', 'preview', '--host', '--port', '5443'], { stdio: 'inherit', shell: true, env: { ...process.env, DD_PHONE: '1' } });
