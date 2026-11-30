import { defineConfig } from 'vite';

// La visualisation vit dans viz/ et importe directement le code de src/.
export default defineConfig({
  root: 'viz',
  base: './',
  build: { outDir: '../dist-viz', emptyOutDir: true },
  server: { port: 5173, open: false },
});
