import { defineConfig } from 'vite';
import basicSsl from '@vitejs/plugin-basic-ssl';
import { readFileSync } from 'node:fs';

// `npm run phone` serves over HTTPS on your Wi-Fi so iPhone Safari allows AudioWorklet and storage.
const phone = process.env.DD_PHONE === '1';
// tools/phone.mjs passes its own certificate (one the iPhone can trust); otherwise a throwaway one.
const cert = process.env.DD_CERT && process.env.DD_KEY ? { cert: readFileSync(process.env.DD_CERT), key: readFileSync(process.env.DD_KEY) } : null;

export default defineConfig({
  base: './',
  plugins: phone && !cert ? [basicSsl()] : [],
  build: { target: 'es2022', assetsInlineLimit: 0, chunkSizeWarningLimit: 1200 },
  server: { host: true },
  preview: { host: true, ...(cert ? { https: cert } : {}) },
  // Dev reports (tests/dev) only run with DD_DEV=1: npm run report
  test: { environment: 'node', include: process.env.DD_DEV === '1' ? ['tests/dev/*.ts'] : ['tests/*.test.ts'] },
} as never);
