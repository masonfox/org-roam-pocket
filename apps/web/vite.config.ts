import tailwindcss from '@tailwindcss/vite';
import react from '@vitejs/plugin-react';
import { fileURLToPath } from 'node:url';
import { defineConfig, type Plugin } from 'vite';
import { PREPAINT_SCRIPT } from './src/theme/prepaint.ts';

/** Puts the theme pre-paint script first in <head> of every page (design D10). */
function prepaintTheme(): Plugin {
  return {
    name: 'orp-prepaint-theme',
    transformIndexHtml: {
      order: 'pre',
      handler: () => [{ tag: 'script', children: PREPAINT_SCRIPT, injectTo: 'head-prepend' }],
    },
  };
}

const page = (name: string) => fileURLToPath(new URL(name, import.meta.url));

export default defineConfig({
  root: fileURLToPath(new URL('.', import.meta.url)),
  plugins: [prepaintTheme(), react(), tailwindcss()],
  build: {
    outDir: 'dist',
    emptyOutDir: true,
    rollupOptions: {
      input: { main: page('index.html'), stories: page('stories.html') },
    },
  },
});
