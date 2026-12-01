import { defineConfig } from 'vite';
import preact from '@preact/preset-vite';

export default defineConfig({
  base: process.env.APP_BASE ?? '/einkaufsapp/',
  plugins: [preact()],
  build: { outDir: 'dist', emptyOutDir: true, target: 'es2020' },
  test: { environment: 'node', include: ['tests/unit/**/*.test.ts'] },
});
