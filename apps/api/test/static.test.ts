/**
 * Batch 14 follow-up: the container serves the built PWA next to the API
 * (src/static.ts, registered by main.ts after buildApp). A temp directory
 * stands in for apps/web/dist.
 */
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import type { FastifyInstance } from 'fastify';
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { NotesRepo } from '../src/git/repo';
import { ServedIndex } from '../src/notes';
import { buildApp, refreshIndex } from '../src/server';
import { ASSET_CACHE, INDEX_CACHE, PUBLIC_CACHE, registerStatic } from '../src/static';
import { APP_AUTHOR, BRANCH, makeRemote, type Remote } from './bare-remote';

const HTML = '<!doctype html><html><head><title>org-roam-pocket</title></head></html>';
const JS = 'console.log("app");';
const SW = 'self.addEventListener("fetch", () => {});';

let web: string;
let r: Remote;
let app: FastifyInstance;

beforeAll(() => {
  web = mkdtempSync(join(tmpdir(), 'orp-web-'));
  mkdirSync(join(web, 'assets'));
  writeFileSync(join(web, 'index.html'), HTML);
  writeFileSync(join(web, 'sw.js'), SW);
  writeFileSync(join(web, 'assets', 'main-AbC123.js'), JS);
  writeFileSync(join(web, 'assets', 'inter-latin-400-normal-X1.woff2'), Buffer.from([0x77, 0x4f]));
  mkdirSync(join(web, 'assets', 'nested'));
  mkdirSync(join(web, 'icons'));
  mkdirSync(join(web, 'icons', 'nested'));
  writeFileSync(join(web, 'manifest.webmanifest'), '{"name":"org-roam-pocket"}');
  writeFileSync(join(web, 'favicon.ico'), Buffer.from([0, 0, 1, 0]));
  writeFileSync(join(web, 'apple-touch-icon.png'), Buffer.from([0x89, 0x50]));
  writeFileSync(join(web, 'icons', 'icon-192.png'), Buffer.from([0x89, 0x50]));
  // A secret one level above the assets directory, and one beside the web root.
  writeFileSync(join(web, 'secret.txt'), 'SECRET-BYTES');
  writeFileSync(join(web, '..', `${web.split(/[\\/]/).pop()}-outside.txt`), 'OUTSIDE-BYTES');
});
afterAll(() => {
  rmSync(web, { recursive: true, force: true });
  rmSync(`${web}-outside.txt`, { force: true });
});

beforeEach(async () => {
  r = await makeRemote();
  const repo = new NotesRepo({
    dir: r.appDir,
    remote: r.bare,
    branch: BRANCH,
    author: APP_AUTHOR,
    canPush: false,
  });
  const index = new ServedIndex();
  await repo.ensureClone();
  await refreshIndex(repo, index);
  app = buildApp({
    repo,
    index,
    writes: { enabled: false, reason: 'no deploy key', message: 'Writes disabled: no deploy key' },
  });
  registerStatic(app, web);
  await app.ready();
});
afterEach(async () => {
  await app.close();
  r.cleanup();
});

describe('static PWA serving', () => {
  it('serves index.html at / with no-cache', async () => {
    const res = await app.inject({ method: 'GET', url: '/' });
    expect(res.statusCode).toBe(200);
    expect(res.headers['content-type']).toBe('text/html; charset=utf-8');
    expect(res.headers['cache-control']).toBe(INDEX_CACHE);
    expect(res.body).toBe(HTML);
    const head = await app.inject({ method: 'HEAD', url: '/' });
    expect(head.statusCode).toBe(200);
  });

  it('serves hashed assets as immutable with their content type', async () => {
    const js = await app.inject({ method: 'GET', url: '/assets/main-AbC123.js' });
    expect(js.statusCode).toBe(200);
    expect(js.body).toBe(JS);
    expect(js.headers['cache-control']).toBe(ASSET_CACHE);
    expect(js.headers['cache-control']).toContain('immutable');
    expect(js.headers['content-type']).toBe('text/javascript; charset=utf-8');
    expect(js.headers['x-content-type-options']).toBe('nosniff');
    const font = await app.inject({
      method: 'GET',
      url: '/assets/inter-latin-400-normal-X1.woff2',
    });
    expect(font.statusCode).toBe(200);
    expect(font.headers['content-type']).toBe('font/woff2');
  });

  it('serves the service worker at /sw.js with no-cache (batch 11: a new deploy is found on the next open)', async () => {
    const res = await app.inject({ method: 'GET', url: '/sw.js' });
    expect(res.statusCode).toBe(200);
    expect(res.body).toBe(SW);
    expect(res.headers['cache-control']).toBe(INDEX_CACHE);
    expect(res.headers['content-type']).toBe('text/javascript; charset=utf-8');
    for (const url of ['/sw.js/', '/sw.js/../secret.txt', '/assets/sw.js', '/sw.jsx']) {
      expect((await app.inject({ method: 'GET', url })).statusCode, url).toBe(404);
    }
  });

  it('serves the install files: manifest no-cache, icons for a day, with their content types', async () => {
    const m = await app.inject({ method: 'GET', url: '/manifest.webmanifest' });
    expect(m.statusCode).toBe(200);
    expect(m.headers['content-type']).toBe('application/manifest+json; charset=utf-8');
    expect(m.headers['cache-control']).toBe(INDEX_CACHE);
    const icon = await app.inject({ method: 'GET', url: '/icons/icon-192.png' });
    expect(icon.statusCode).toBe(200);
    expect(icon.headers['content-type']).toBe('image/png');
    expect(icon.headers['cache-control']).toBe(PUBLIC_CACHE);
    for (const [url, type] of [
      ['/apple-touch-icon.png', 'image/png'],
      ['/favicon.ico', 'image/x-icon'],
    ] as const) {
      const res = await app.inject({ method: 'GET', url });
      expect(res.statusCode, url).toBe(200);
      expect(res.headers['content-type'], url).toBe(type);
      expect(res.headers['cache-control'], url).toBe(PUBLIC_CACHE);
    }
    for (const url of [
      '/icons/',
      '/icons/missing.png',
      '/icons/..%2fsecret.txt',
      '/icons/%2e%2e%2fsecret.txt',
      '/icons/nested',
      '/manifest.json',
    ]) {
      expect((await app.inject({ method: 'GET', url })).statusCode, url).toBe(404);
    }
  });

  it('refuses path traversal and serves nothing outside the build', async () => {
    const outside = `${web.split(/[\\/]/).pop()}-outside.txt`;
    for (const url of [
      '/assets/../secret.txt',
      '/assets/..%2fsecret.txt',
      '/assets/%2e%2e%2fsecret.txt',
      '/assets/%2e%2e/secret.txt',
      '/assets/..%5csecret.txt',
      `/assets/..%2f..%2f${outside}`,
      '/assets/.%2e/.%2e/etc/passwd',
      '/assets/nested',
      '/assets/',
      '/assets/missing-123.js',
      '/secret.txt',
      '/index.html',
      '/stories.html',
      '/some/deep/link',
    ]) {
      const res = await app.inject({ method: 'GET', url });
      expect(res.statusCode, url).toBe(404);
      expect(res.body, url).not.toContain('SECRET-BYTES');
      expect(res.body, url).not.toContain('OUTSIDE-BYTES');
      expect(res.headers['cache-control'], url).toBeUndefined();
    }
  });

  it('leaves /healthz and /api unchanged', async () => {
    const health = await app.inject({ method: 'GET', url: '/healthz' });
    expect(health.statusCode).toBe(200);
    expect(health.json()).toMatchObject({ ok: true });
    const index = await app.inject({ method: 'GET', url: '/api/index' });
    expect(index.statusCode).toBe(200);
    expect(index.headers['content-type']).toContain('application/json');
    expect(index.json().nodes.length).toBeGreaterThan(0);
    const unknown = await app.inject({ method: 'GET', url: '/api/nope' });
    expect(unknown.statusCode).toBe(404);
    expect(unknown.headers['content-type']).toContain('application/json');
  });
});
