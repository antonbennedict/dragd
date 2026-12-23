import { defineConfig } from 'vite';

export default defineConfig({
  base: './',
  build: { target: 'es2022', assetsInlineLimit: 0, chunkSizeWarningLimit: 1200 },
  server: { host: true },
  test: { environment: 'node', include: ['tests/**/*.test.ts'] },
} as never);
