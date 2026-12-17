import { defineConfig } from 'vite';
import { apiProxy } from './scripts/api-proxy.ts';
import { WEB_ROOT, buildInputs, sharedPlugins } from './vite.shared.ts';

/** Where `vite` and `vite preview` send /api (the API from apps/api, port 8080 by default). */
const API = process.env.ORP_API_URL ?? 'http://127.0.0.1:8080';

export default defineConfig(({ mode }) => ({
  root: WEB_ROOT,
  plugins: sharedPlugins(),
  // GET and HEAD only (scripts/api-proxy.ts). Saving goes through this proxy
  // only in review mode (scripts/review.ts), which builds its own Vite server.
  server: { proxy: { '/api': apiProxy(API) } },
  preview: { proxy: { '/api': apiProxy(API) } },
  build: {
    outDir: 'dist',
    emptyOutDir: true,
    // The app page only; the component story page too with `--mode stories`
    // (the screenshot harness). The dev server serves both either way.
    rollupOptions: { input: buildInputs(mode) },
  },
}));
