/**
 * Serves the built PWA (apps/web/dist) from the container, next to the API on
 * the same port (deployment spec, "Start the container"). Batch 14 follow-up.
 *
 *   GET /              index.html, Cache-Control: no-cache (a new image is picked up
 *                      on the next load)
 *   GET /assets/<file> Vite's hashed build output, cached for a year as immutable
 *   GET /sw.js         the service worker (batch 11), no-cache: the browser checks it on every
 *                      open, so a new deploy's worker (and its precache list) is found at once
 *
 *   GET /manifest.webmanifest, /favicon.ico, /apple-touch-icon.png and /icons/<file>
 *                      the install files (branding): the manifest no-cache, icons for a day
 *
 * Nothing else: the app uses hash routing, so there is no catch-all that could
 * shadow /api or /healthz, and any other path keeps Fastify's 404. An asset name
 * is a single path segment of letters, digits, `.`, `_` and `-` (Vite's flat
 * `assets/` output) that does not start with a dot, so `..`, slashes, backslashes
 * and their encodings are refused with 404 before the file system is touched.
 *
 * Hand-written rather than @fastify/static: two routes, no directory listing,
 * no extra dependency in the image.
 */
import { readFile } from 'node:fs/promises';
import { extname, join } from 'node:path';
import type { FastifyInstance, FastifyReply } from 'fastify';

export const INDEX_CACHE = 'no-cache';
export const ASSET_CACHE = 'public, max-age=31536000, immutable';

/** Unhashed install files (icons): revalidated daily. */
export const PUBLIC_CACHE = 'public, max-age=86400';
/** The files served at the root besides index.html and sw.js: the exact names, nothing else. */
export const PUBLIC_ROOT_FILES = [
  'manifest.webmanifest',
  'favicon.ico',
  'apple-touch-icon.png',
] as const;

const TYPES: Record<string, string> = {
  '.js': 'text/javascript; charset=utf-8',
  '.mjs': 'text/javascript; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.json': 'application/json; charset=utf-8',
  '.map': 'application/json; charset=utf-8',
  '.webmanifest': 'application/manifest+json; charset=utf-8',
  '.svg': 'image/svg+xml',
  '.png': 'image/png',
  '.ico': 'image/x-icon',
  '.webp': 'image/webp',
  '.woff': 'font/woff',
  '.woff2': 'font/woff2',
  '.txt': 'text/plain; charset=utf-8',
};

const ASSET_NAME = /^[A-Za-z0-9_-][A-Za-z0-9._-]*$/;

/** The file, or null when it is missing or not a regular file. */
async function readOrNull(path: string): Promise<Buffer | null> {
  try {
    return await readFile(path);
  } catch {
    return null;
  }
}

const notFound = (reply: FastifyReply) =>
  reply.code(404).send({ error: 'not_found', message: 'Not found' });

/** Registers GET / and GET /assets/* serving the PWA built into `dir`. */
export function registerStatic(app: FastifyInstance, dir: string): void {
  const assets = join(dir, 'assets');

  app.get('/', async (_req, reply) => {
    const html = await readOrNull(join(dir, 'index.html'));
    if (!html) return notFound(reply);
    return reply
      .header('cache-control', INDEX_CACHE)
      .header('x-content-type-options', 'nosniff')
      .type('text/html; charset=utf-8')
      .send(html);
  });

  // The service worker (batch 11): at the root so its scope is the whole app.
  app.get('/sw.js', async (_req, reply) => {
    const js = await readOrNull(join(dir, 'sw.js'));
    if (!js) return notFound(reply);
    return reply
      .header('cache-control', INDEX_CACHE)
      .header('x-content-type-options', 'nosniff')
      .type(TYPES['.js'] as string)
      .send(js);
  });

  // The install files (public/ of the web app: not hashed, so a day, not a year):
  // the manifest, the favicon, the iOS home-screen icon, and /icons/*.
  const sendPublic = async (reply: FastifyReply, path: string, name: string, cache: string) => {
    const body = await readOrNull(path);
    if (!body) return notFound(reply);
    return reply
      .header('cache-control', cache)
      .header('x-content-type-options', 'nosniff')
      .type(TYPES[extname(name).toLowerCase()] ?? 'application/octet-stream')
      .send(body);
  };
  for (const file of PUBLIC_ROOT_FILES) {
    const cache = file === 'manifest.webmanifest' ? INDEX_CACHE : PUBLIC_CACHE;
    app.get(`/${file}`, (_req, reply) => sendPublic(reply, join(dir, file), file, cache));
  }
  app.get<{ Params: { '*': string } }>('/icons/*', (req, reply) => {
    const name = req.params['*'];
    if (!ASSET_NAME.test(name) || name.includes('..')) return notFound(reply);
    return sendPublic(reply, join(dir, 'icons', name), name, PUBLIC_CACHE);
  });

  app.get<{ Params: { '*': string } }>('/assets/*', async (req, reply) => {
    const name = req.params['*'];
    if (!ASSET_NAME.test(name) || name.includes('..')) return notFound(reply);
    const body = await readOrNull(join(assets, name));
    if (!body) return notFound(reply);
    return reply
      .header('cache-control', ASSET_CACHE)
      .header('x-content-type-options', 'nosniff')
      .type(TYPES[extname(name).toLowerCase()] ?? 'application/octet-stream')
      .send(body);
  });
}
