import type { IncomingMessage } from 'node:http';
import type { ProxyOptions } from 'vite';

/** The only methods the read view sends (read-view is strictly read-only). */
const READ_METHODS = new Set(['GET', 'HEAD']);

export interface ApiProxyOptions {
  /**
   * Review mode only (`npm run review`, batch 6 decision R1): also forward
   * `POST /api/notes/<id>/save`, (batch 8) `POST /api/notes` (create),
   * (batch 9) `POST /api/journal`, (batch 10) `POST /api/sync`,
   * `POST /api/notes/<id>/resolve`, `POST /api/conflicts/<id>/discard` and
   * `POST /api/conflicts/<id>/restore` (round 1), `POST /api/restore` (round 3,
   * NA), and (batch 12) `POST /api/link`
   * and `POST /api/link/undo`, (delete-note) `POST /api/notes/<id>/delete`, (move-note)
   * `POST /api/notes/<id>/move`, and `PUT /api/settings` (the sidebar title, app settings),
   * with a JSON body. Never set by vite.config.ts.
   */
  allowSave?: boolean;
}

/**
 * The raw URL of the only write review mode forwards: no query string, no
 * encoded characters, no extra or doubled slashes. A dot-only id ("." or "..")
 * and any ".." are refused separately.
 */
const SAVE_URL = /^\/api\/notes\/([A-Za-z0-9._:-]{1,200})\/save$/;
/** Deleting a note (delete-note): the same id shape as a save. */
const DELETE_URL = /^\/api\/notes\/([A-Za-z0-9._:-]{1,200})\/delete$/;
/** A conflict resolution (batch 10): the same id shape as a save. */
const RESOLVE_URL = /^\/api\/notes\/([A-Za-z0-9._:-]{1,200})\/resolve$/;
/** Dropping a conflict record (batch 10): the store's ids are a stamp and hex. */
const DISCARD_URL = /^\/api\/conflicts\/([A-Za-z0-9-]{1,100})\/discard$/;
/** Restore mine for a deleted note (batch 10 round 1, JC): the same id shape. */
const RESTORE_URL = /^\/api\/conflicts\/([A-Za-z0-9-]{1,100})\/restore$/;
/** Restore mine for a device draft with no record (batch 10 round 3, NA), exactly. */
const RESTORE_PATH_URL = '/api/restore';
/** Sync now, Retry and the periodic pull (batch 10), exactly. */
const SYNC_URL = '/api/sync';
const JSON_TYPE = /^application\/json\s*(;\s*charset=[A-Za-z0-9._-]+\s*)?$/i;
const METHOD_OVERRIDE = ['x-http-method-override', 'x-http-method', 'x-method-override'];

/** The create route (batch 8), exactly: no query string, no trailing slash. */
const CREATE_URL = '/api/notes';

/** The journal route (batch 9), exactly: no query string, no trailing slash. */
const JOURNAL_URL = '/api/journal';

/** The link routes (batch 12), exactly: no query string, no trailing slash. */
const LINK_URLS: ReadonlySet<string> = new Set(['/api/link', '/api/link/undo']);

/** True when `url` is exactly a link path (link to MOC, or its Undo). */
export function isLinkUrl(url: string): boolean {
  return LINK_URLS.has(url);
}

/** Moving a note to another folder (move-note): the same id shape as a save. */
const MOVE_URL = /^\/api\/notes\/([A-Za-z0-9._:-]{1,200})\/move$/;

/** True when `url` is exactly a move path (the id as for a save). */
export function isMoveUrl(url: string): boolean {
  const id = MOVE_URL.exec(url)?.[1];
  return id !== undefined && !id.includes('..') && id !== '.';
}

/** True when `url` is exactly the journal path. */
export function isJournalUrl(url: string): boolean {
  return url === JOURNAL_URL;
}

/** True when `url` is exactly the create path. */
export function isCreateUrl(url: string): boolean {
  return url === CREATE_URL;
}

/** True when `url` is exactly a save path (the id is not "." or ".." and holds no ".."). */
export function isSaveUrl(url: string): boolean {
  const m = SAVE_URL.exec(url);
  const id = m?.[1];
  return id !== undefined && !id.includes('..') && id !== '.';
}

/** True when `url` is exactly a note delete path (the id as for a save). */
export function isDeleteUrl(url: string): boolean {
  const id = DELETE_URL.exec(url)?.[1];
  return id !== undefined && !id.includes('..') && id !== '.';
}

/** True when `url` is exactly a resolve path (the id as for a save). */
export function isResolveUrl(url: string): boolean {
  const id = RESOLVE_URL.exec(url)?.[1];
  return id !== undefined && !id.includes('..') && id !== '.';
}

/** True when `url` is exactly a conflict discard path. */
export function isDiscardUrl(url: string): boolean {
  return DISCARD_URL.test(url);
}

/** True when `url` is exactly a conflict restore path, or the recordless one (NA). */
export function isRestoreUrl(url: string): boolean {
  return RESTORE_URL.test(url) || url === RESTORE_PATH_URL;
}

/** True when `url` is exactly the settings path (the one write that is a PUT). */
export function isSettingsUrl(url: string): boolean {
  return url === '/api/settings';
}

/** True when `url` is exactly the sync path. */
export function isSyncUrl(url: string): boolean {
  return url === SYNC_URL;
}

/** True when `url` is exactly one of the write paths review mode forwards. */
function isWriteUrl(url: string): boolean {
  return (
    isSaveUrl(url) ||
    isCreateUrl(url) ||
    isJournalUrl(url) ||
    isSyncUrl(url) ||
    isResolveUrl(url) ||
    isDiscardUrl(url) ||
    isRestoreUrl(url) ||
    isLinkUrl(url) ||
    isDeleteUrl(url) ||
    isMoveUrl(url)
  );
}

/**
 * The writes review mode lets through: POST to a save, create, journal, sync,
 * resolve, discard, restore, link or delete path with a JSON body. All of them reach only the review
 * API, whose remote is the temporary fixture remote.
 */
function isAllowedSave(req: IncomingMessage): boolean {
  if (req.method !== 'POST' && req.method !== 'PUT') return false;
  const raw = (req as IncomingMessage & { originalUrl?: string }).originalUrl ?? req.url ?? '';
  // A PUT is only the app settings (the sidebar title); every other write is a POST.
  if (raw !== req.url || !(req.method === 'PUT' ? isSettingsUrl(raw) : isWriteUrl(raw)))
    return false;
  if (METHOD_OVERRIDE.some((h) => req.headers[h] !== undefined)) return false;
  return JSON_TYPE.test(req.headers['content-type'] ?? '');
}

/**
 * The /api proxy for `vite`, `vite preview` and the screenshot harness: it
 * forwards GET and HEAD only and answers every other method 405 itself, so a
 * reachable dev listener cannot be used to save notes or trigger a sync.
 *
 * With `{ allowSave: true }` (review mode, scripts/review.ts) it also forwards
 * `POST /api/notes/<id>/save`, `POST /api/notes` (create, batch 8),
 * `POST /api/journal` (batch 9), `POST /api/sync`, `POST
 * /api/notes/<id>/resolve`, `POST /api/conflicts/<id>/discard` and
 * `POST /api/conflicts/<id>/restore` and `POST /api/restore` (batch 10), and
 * `POST /api/link` and
 * `/api/link/undo` (batch 12), `POST /api/notes/<id>/delete` (delete-note) and
 * `POST /api/notes/<id>/move` (move-note)
 * with `content-type: application/json`; every
 * other write (index, other paths, other methods, method-override
 * headers) still gets 405 from the proxy and never reaches the API.
 */
export function apiProxy(target: string, options: ApiProxyOptions = {}): ProxyOptions {
  if (options.allowSave) {
    return {
      target,
      bypass(req, res) {
        if (!res) return undefined;
        const noOverride = METHOD_OVERRIDE.every((h) => req.headers[h] === undefined);
        if ((READ_METHODS.has(req.method ?? 'GET') && noOverride) || isAllowedSave(req)) {
          return undefined;
        }
        res.statusCode = 405;
        const url = req.url ?? '';
        res.setHeader(
          'allow',
          isSettingsUrl(url) ? 'GET, HEAD, PUT' : isWriteUrl(url) ? 'POST' : 'GET, HEAD',
        );
        res.end();
        return req.url;
      },
    };
  }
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
