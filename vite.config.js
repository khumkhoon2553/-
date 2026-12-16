import { defineConfig } from 'vite';

// `assets/` is used as Vite's public dir: its files are served as-is at the site root
// (assets/models/x.glb -> /models/x.glb) and copied untouched into dist/ on build.
// Original asset files are never processed or rewritten.
export default defineConfig({
  base: './',
  publicDir: 'assets',
  server: { open: true },
  build: { target: 'es2020', chunkSizeWarningLimit: 1500 },
});
