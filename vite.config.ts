import { defineConfig } from 'vite';

export default defineConfig({
  // Relative paths, so the build works under any GitHub Pages sub-path.
  base: './',
  server: { host: 'localhost', port: 5173, strictPort: true },
  preview: { host: 'localhost', port: 4173, strictPort: true },
  build: {
    rollupOptions: { input: { main: 'index.html', capture: 'capture.html' } },
  },
});
