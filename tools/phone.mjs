// Build, then serve the game over HTTPS on this PC's Wi-Fi address so an iPhone can install it
// to the Home Screen. Private: nothing leaves your network, so the licensed car model stays off the internet.
//
// First time only, on the iPhone: install and trust the certificate this script makes (it prints the steps).
// After the Home Screen app has opened once with this running, it keeps working without the PC.
import { execFileSync, execSync, spawn } from 'node:child_process';
import { existsSync, mkdirSync, readdirSync, statSync, writeFileSync, copyFileSync, readFileSync } from 'node:fs';
import { networkInterfaces } from 'node:os';
import { join, relative } from 'node:path';

const ips = Object.values(networkInterfaces()).flat()
  .filter((n) => n && n.family === 'IPv4' && !n.internal && !n.address.startsWith('169.254.'))
  .map((n) => n.address);
if (!ips.length) { console.error('No Wi-Fi/LAN address found. Connect this PC to the same Wi-Fi as the phone.'); process.exit(1); }

// ---- certificate: one self-signed root per PC, covering its current addresses ----
const dir = '.cert';
const crt = join(dir, 'drag-diesel.crt');
const key = join(dir, 'drag-diesel.key');
const ipsFile = join(dir, 'ips.txt');
const want = ips.slice().sort().join(',');
const have = existsSync(ipsFile) ? readFileSync(ipsFile, 'utf8') : '';
if (!existsSync(crt) || !existsSync(key) || have !== want) {
  mkdirSync(dir, { recursive: true });
  const openssl = ['openssl', 'C:/Program Files/Git/usr/bin/openssl.exe', 'C:/Program Files/Git/mingw64/bin/openssl.exe']
    .find((p) => { try { execFileSync(p, ['version'], { stdio: 'ignore' }); return true; } catch { return false; } });
  if (!openssl) { console.error('openssl not found. Install Git for Windows (it includes openssl) and run again.'); process.exit(1); }
  const san = ['DNS:localhost', 'IP:127.0.0.1', ...ips.map((ip) => `IP:${ip}`)].join(',');
  execFileSync(openssl, ['req', '-x509', '-newkey', 'rsa:2048', '-nodes', '-sha256', '-days', '800',
    '-keyout', key, '-out', crt, '-subj', '/CN=Drag Diesel (this PC)',
    '-addext', `subjectAltName=${san}`, '-addext', 'basicConstraints=critical,CA:TRUE',
    '-addext', 'keyUsage=critical,digitalSignature,keyCertSign',
    '-addext', 'extendedKeyUsage=serverAuth'], { stdio: 'ignore' });
  writeFileSync(ipsFile, want);
  console.log('Made a new certificate. If you trusted an older one on the phone, install this new one too.');
}

// ---- build, then add the certificate (public part only) and the precache list ----
execSync('npx vite build', { stdio: 'inherit' });
copyFileSync(crt, 'dist/drag-diesel.crt');
const files = [];
const walk = (d) => {
  for (const f of readdirSync(d)) {
    const p = join(d, f);
    if (statSync(p).isDirectory()) walk(p);
    else files.push(relative('dist', p).replaceAll('\\', '/'));
  }
};
walk('dist');
const list = files.filter((f) => !f.endsWith('.crt') && f !== 'precache.json' && f !== 'sw.js');
// The version changes with every build, so the phone picks up a new build the next time it is online.
writeFileSync('dist/precache.json', JSON.stringify({ version: Date.now().toString(36), files: ['./', ...list] }));

const port = 5443;
console.log(`
==================================================================
 Drag Diesel is running. Phone and PC must be on the same Wi-Fi.

 FIRST TIME ONLY (trust this PC):
  1. iPhone Safari: https://${ips[0]}:${port}/drag-diesel.crt
     (tap "Show Details" > "visit this website" if Safari warns, then Allow)
  2. Settings > General > VPN & Device Management > "Drag Diesel (this PC)" > Install
  3. Settings > General > About > Certificate Trust Settings > turn it ON

 INSTALL THE GAME:
  4. Safari: https://${ips[0]}:${port}/
  5. Share button > Add to Home Screen > Add
  6. Open it from the Home Screen and wait for "Ready to play offline"

 After that it plays without this PC. Leave this window open while installing.
==================================================================
`);
spawn('npx', ['vite', 'preview', '--host', '--port', String(port), '--strictPort'], {
  stdio: 'inherit', shell: true, env: { ...process.env, DD_PHONE: '1', DD_CERT: crt, DD_KEY: key },
});
