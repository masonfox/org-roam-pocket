/**
 * The screenshot harnesses check that a view sends no writes. Batch 10's
 * periodic pull is a `POST /api/sync` without `push: true`: it pulls and
 * writes nothing, so it does not count. Anything else that is not a GET to
 * `/api/` does.
 */
import type { Request } from 'playwright';

export function isApiWrite(req: Request): boolean {
  const url = new URL(req.url());
  if (!url.pathname.startsWith('/api/') || req.method() === 'GET') return false;
  if (req.method() === 'POST' && url.pathname === '/api/sync') {
    try {
      const body = JSON.parse(req.postData() ?? 'null') as { push?: unknown } | null;
      return body?.push === true;
    } catch {
      return true;
    }
  }
  return true;
}
