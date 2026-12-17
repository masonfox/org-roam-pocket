/**
 * What every Vite server of the web app shares: the root and the plugin list.
 * `vite.config.ts` (npm run dev, vite preview, the screenshot harnesses) and
 * scripts/fixture-server.ts (root `npm run dev` and its alias `npm run review`,
 * which create Vite with `configFile: false` and their own /api proxy) both use it.
 */
import tailwindcss from '@tailwindcss/vite';
import react from '@vitejs/plugin-react';
import { fileURLToPath } from 'node:url';
import type { PluginOption } from 'vite';
import { serviceWorker } from './sw-plugin.ts';
import { PREPAINT_SCRIPT } from './src/theme/prepaint.ts';

/** The web app's root directory (apps/web). */
export const WEB_ROOT = fileURLToPath(new URL('.', import.meta.url));

/** Puts the theme pre-paint script first in <head> of every page (design D10). */
function prepaintTheme(): PluginOption {
  return {
    name: 'orp-prepaint-theme',
    transformIndexHtml: {
      order: 'pre',
      handler: () => [{ tag: 'script', children: PREPAINT_SCRIPT, injectTo: 'head-prepend' }],
    },
  };
}

/** The plugin list, in order. The service worker (batch 11) is emitted on `vite build` only. */
export function sharedPlugins(): PluginOption[] {
  return [prepaintTheme(), react(), tailwindcss(), serviceWorker()];
}
