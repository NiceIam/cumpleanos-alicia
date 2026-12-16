import { defineConfig } from 'vite';

// base relativa: el build funciona en cualquier hosting estático (o en una subcarpeta)
export default defineConfig({
  base: './',
  build: { target: 'es2022', assetsInlineLimit: 0 }
});
