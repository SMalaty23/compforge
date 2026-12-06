/// <reference types="vitest/config" />
import react from '@vitejs/plugin-react';
import { defineConfig } from 'vite';
import { kitsData } from './dev/kits-data.ts';
import { referenceData } from './dev/reference-data.ts';
import { worldData } from './dev/world-data.ts';

// Tauri expects a fixed port and fails if it is taken (tauri.conf.json: build.devUrl).
const PORT = 1420;

export default defineConfig({
  plugins: [react(), referenceData(), worldData(), kitsData()],
  clearScreen: false,
  server: {
    port: PORT,
    strictPort: true,
    watch: { ignored: ['**/src-tauri/**'] },
  },
  envPrefix: ['VITE_', 'TAURI_ENV_'],
  build: {
    target: 'es2022',
    outDir: 'dist',
    emptyOutDir: true,
    // Vite's module-preload polyfill is the only `fetch` it would add to the bundle. The
    // webview preloads modules natively, so leave it out: the built UI then holds no network call at all.
    modulePreload: { polyfill: false },
  },
  test: {
    include: ['test/**/*.test.{ts,tsx}'],
    environment: 'node',
    testTimeout: 60_000,
  },
});
