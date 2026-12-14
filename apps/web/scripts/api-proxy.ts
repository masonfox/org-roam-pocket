import type { ProxyOptions } from 'vite';

/** The only methods the read view sends (read-view is strictly read-only). */
const READ_METHODS = new Set(['GET', 'HEAD']);

/**
 * The /api proxy for `vite`, `vite preview` and the screenshot harness: it
 * forwards GET and HEAD only and answers every other method 405 itself, so a
 * reachable dev listener cannot be used to save notes or trigger a sync. Batch
 * 6 (the save flow) widens this deliberately when the app starts writing.
 */
export function apiProxy(target: string): ProxyOptions {
  return {
    target,
    bypass(req, res) {
      if (READ_METHODS.has(req.method ?? 'GET') || !res) return undefined;
      res.statusCode = 405;
      res.setHeader('allow', 'GET, HEAD');
      res.end();
      // Vite stops here because the response has ended; the URL is unchanged.
      return req.url;
    },
  };
}
