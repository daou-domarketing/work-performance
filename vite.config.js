import { defineConfig } from 'vite';
import react from '@vitejs/plugin-react';
import tailwindcss from '@tailwindcss/vite';
import path from 'path';
const seed = process.env.SEED === '1' ? 'seed.full.js' : 'seed.empty.js';
export default defineConfig({
  base: './',
  plugins: [react(), tailwindcss()],
  resolve: { alias: [{ find: /^\.\/seed$/, replacement: path.resolve('src', seed) }] },
});
