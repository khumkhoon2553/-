import { defineConfig } from 'vite';
import fs from 'node:fs';
import { fileURLToPath } from 'node:url';

// Lists assets/animations/*.fbx at dev/build time as `virtual:animation-manifest`, so new
// animation variations (e.g. RunningVault_05.fbx) join their pool without code changes.
// Dev server: adding/removing a file reloads the page.
function animationManifest() {
  const id = 'virtual:animation-manifest';
  const resolved = '\0' + id;
  const dir = fileURLToPath(new URL('./assets/animations/', import.meta.url));
  const list = () => (fs.existsSync(dir) ? fs.readdirSync(dir).filter((f) => /\.fbx$/i.test(f)).sort() : []);
  return {
    name: 'animation-manifest',
    resolveId: (source) => (source === id ? resolved : null),
    load: (moduleId) => (moduleId === resolved ? `export default ${JSON.stringify(list())};` : null),
    configureServer(server) {
      const changed = (file) => {
        if (!/[\\/]assets[\\/]animations[\\/][^\\/]+\.fbx$/i.test(file)) return;
        const mod = server.moduleGraph.getModuleById(resolved);
        if (mod) server.moduleGraph.invalidateModule(mod);
        server.ws.send({ type: 'full-reload' });
      };
      server.watcher.on('add', changed);
      server.watcher.on('unlink', changed);
    },
  };
}

// `assets/` is used as Vite's public dir: its files are served as-is at the site root
// (assets/models/x.glb -> /models/x.glb) and copied untouched into dist/ on build.
// Original asset files are never processed or rewritten.
export default defineConfig({
  base: './',
  plugins: [animationManifest()],
  publicDir: 'assets',
  server: { open: true },
  build: { target: 'es2020', chunkSizeWarningLimit: 1500 },
});
