import { fileURLToPath } from 'node:url';
import { defineConfig } from 'vite';
import { apiProxy } from './scripts/api-proxy.ts';
import { WEB_ROOT, sharedPlugins } from './vite.shared.ts';

/** Where `vite` and `vite preview` send /api (the API from apps/api, port 8080 by default). */
const API = process.env.ORP_API_URL ?? 'http://127.0.0.1:8080';

const page = (name: string) => fileURLToPath(new URL(name, import.meta.url));

export default defineConfig({
  root: WEB_ROOT,
  plugins: sharedPlugins(),
  // GET and HEAD only (scripts/api-proxy.ts). Saving goes through this proxy
  // only in review mode (scripts/review.ts), which builds its own Vite server.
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
