import tailwindcss from '@tailwindcss/vite';
import react from '@vitejs/plugin-react';
import { fileURLToPath } from 'node:url';
import { defineConfig, type Plugin } from 'vite';
import { apiProxy } from './scripts/api-proxy.ts';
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

/** Where `vite` and `vite preview` send /api (the API from apps/api, port 8080 by default). */
const API = process.env.ORP_API_URL ?? 'http://127.0.0.1:8080';

const page = (name: string) => fileURLToPath(new URL(name, import.meta.url));

export default defineConfig({
  root: fileURLToPath(new URL('.', import.meta.url)),
  plugins: [prepaintTheme(), react(), tailwindcss()],
  // GET and HEAD only (scripts/api-proxy.ts); batch 6 widens this for saving.
  server: { proxy: { '/api': apiProxy(API) } },
  preview: { proxy: { '/api': apiProxy(API) } },
  build: {
    outDir: 'dist',
    emptyOutDir: true,
    rollupOptions: {
      input: { main: page('index.html'), stories: page('stories.html') },
    },
  },
});
