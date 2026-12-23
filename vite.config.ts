import { defineConfig } from 'vite';
import basicSsl from '@vitejs/plugin-basic-ssl';

// `npm run phone` serves over HTTPS on your Wi-Fi so iPhone Safari allows AudioWorklet and storage.
const phone = process.env.DD_PHONE === '1';

export default defineConfig({
  base: './',
  plugins: phone ? [basicSsl()] : [],
  build: { target: 'es2022', assetsInlineLimit: 0, chunkSizeWarningLimit: 1200 },
  server: { host: true },
  preview: { host: true },
  // Dev reports (tests/dev) only run with DD_DEV=1: npm run report
  test: { environment: 'node', include: process.env.DD_DEV === '1' ? ['tests/dev/*.ts'] : ['tests/*.test.ts'] },
} as never);
