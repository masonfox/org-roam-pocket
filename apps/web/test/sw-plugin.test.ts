/**
 * Batch 11, task 11.1: the generated service worker. Its precache list and
 * its fetch rules (pure strings: the worker itself runs in the browser, in
 * the offline Playwright tests, `npm run e2e`).
 */
import { describe, expect, it } from 'vitest';
import { SW_FILE, precacheList, swSource } from '../sw-plugin';

describe('service worker (11.1)', () => {
  it('precaches the shell: the page at /, scripts, styles and woff2 fonts; never maps, the story page or old font formats', () => {
    expect(
      precacheList([
        'index.html',
        'sw.js',
        'stories.html',
        'assets/stories-abc.js',
        'assets/main-abc.js',
        'assets/main-abc.js.map',
        'assets/main-abc.css',
        'assets/inter-latin-400-normal-abc.woff2',
        'assets/inter-latin-400-normal-abc.woff',
        'manifest.webmanifest',
      ]),
    ).toEqual([
      '/',
      '/assets/inter-latin-400-normal-abc.woff2',
      '/assets/main-abc.css',
      '/assets/main-abc.js',
      '/manifest.webmanifest',
    ]);
    expect(SW_FILE).toBe('sw.js');
  });

  it('never handles the API, /healthz or itself; navigations network first; a versioned cache', () => {
    const src = swSource('v123', ['/']);
    expect(src).toContain(`const CACHE = 'orp-shell-' + VERSION;`);
    expect(src).toContain(`const VERSION = "v123";`);
    expect(src).toMatch(
      /url\.pathname\.startsWith\('\/api\/'\) \|\| url\.pathname === '\/healthz' \|\| url\.pathname === '\/sw\.js'\) \{\s*return;/u,
    );
    expect(src).toContain("if (request.method !== 'GET') return;");
    // Older shells are deleted on activate; a new one waits for the page's Reload.
    expect(src).toContain("key.startsWith('orp-shell-') && key !== CACHE");
    expect(src).toContain("if (event.data === 'skip-waiting') self.skipWaiting();");
    expect(src).not.toMatch(/install[^]*skipWaiting\(\)[^]*activate/u);
  });
});
