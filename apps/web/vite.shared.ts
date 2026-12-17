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

/** The build mode that also bundles the component story page (`vite build --mode stories`). */
export const STORIES_MODE = 'stories';

/**
 * The HTML entries `vite build` bundles. The production build (any mode but
 * `stories`: the image, `npm run build`, `npm run e2e`) has the app page only,
 * so no story page or its chunk ships (batch 13). The screenshot harness builds
 * with `--mode stories` to capture the story page.
 */
export function buildInputs(mode: string): Record<string, string> {
  const page = (name: string) => fileURLToPath(new URL(name, import.meta.url));
  return mode === STORIES_MODE
    ? { main: page('index.html'), stories: page('stories.html') }
    : { main: page('index.html') };
}
