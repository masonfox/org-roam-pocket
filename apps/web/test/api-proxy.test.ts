/**
 * The dev and preview /api proxy forwards reads only (scripts/api-proxy.ts),
 * checked through the workspace vite.config.ts with ORP_API_URL pointed at a
 * test backend.
 */
import { mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import {
  createServer as createHttpServer,
  type IncomingMessage,
  type Server,
  type ServerResponse,
} from 'node:http';
import type { AddressInfo } from 'node:net';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { createServer, preview, type PreviewServer, type ViteDevServer } from 'vite';
import { apiProxy } from '../scripts/api-proxy';

const CONFIG = fileURLToPath(new URL('../vite.config.ts', import.meta.url));

const seen: string[] = [];
let backend: Server;
let outDir: string;
let previousApi: string | undefined;

beforeAll(async () => {
  backend = createHttpServer((req, res) => {
    seen.push(`${req.method} ${req.url}`);
    res.setHeader('content-type', 'application/json');
    res.end('{"ok":true}');
  });
  await new Promise<void>((r) => backend.listen(0, '127.0.0.1', r));
  previousApi = process.env.ORP_API_URL;
  process.env.ORP_API_URL = `http://127.0.0.1:${(backend.address() as AddressInfo).port}`;
  // A minimal build output for `vite preview` to serve.
  outDir = mkdtempSync(join(tmpdir(), 'orp-preview-'));
  writeFileSync(join(outDir, 'index.html'), '<!doctype html><title>Preview</title>');
});
afterAll(async () => {
  if (previousApi === undefined) delete process.env.ORP_API_URL;
  else process.env.ORP_API_URL = previousApi;
  rmSync(outDir, { recursive: true, force: true });
  await new Promise((r) => backend.close(r));
});

const servers: Record<string, () => Promise<{ base: string; close: () => Promise<void> }>> = {
  dev: async () => {
    const vite: ViteDevServer = await createServer({
      configFile: CONFIG,
      logLevel: 'silent',
      server: { host: '127.0.0.1', port: 0, strictPort: false },
    });
    await vite.listen();
    const { port } = vite.httpServer!.address() as AddressInfo;
    return { base: `http://127.0.0.1:${port}`, close: () => vite.close() };
  },
  preview: async () => {
    const vite: PreviewServer = await preview({
      configFile: CONFIG,
      logLevel: 'silent',
      build: { outDir },
      preview: { host: '127.0.0.1', port: 0, strictPort: false },
    });
    const { port } = vite.httpServer.address() as AddressInfo;
    return { base: `http://127.0.0.1:${port}`, close: () => vite.close() };
  },
};

describe.each(Object.keys(servers))('the %s server /api proxy', (kind) => {
  let base: string;
  let close: () => Promise<void>;

  beforeAll(async () => {
    ({ base, close } = await servers[kind]!());
  });
  afterAll(() => close());

  it('forwards GET and HEAD', async () => {
    seen.length = 0;
    expect((await fetch(`${base}/api/index`)).status).toBe(200);
    expect((await fetch(`${base}/api/index`, { method: 'HEAD' })).status).toBe(200);
    expect(seen).toEqual(['GET /api/index', 'HEAD /api/index']);
  });

  it('answers other methods 405 without reaching the API', async () => {
    seen.length = 0;
    for (const method of ['POST', 'PUT', 'PATCH', 'DELETE']) {
      const res = await fetch(`${base}/api/notes/sample`, { method, body: '{}' });
      expect(res.status).toBe(405);
      expect(res.headers.get('allow')).toBe('GET, HEAD');
    }
    expect(seen).toEqual([]);
  });

  it('default proxy is GET/HEAD only (save, create, journal and link paths included)', async () => {
    seen.length = 0;
    for (const type of ['application/json', 'application/json; charset=utf-8', 'text/plain']) {
      const res = await fetch(`${base}/api/notes/sample/save`, {
        method: 'POST',
        headers: { 'content-type': type },
        body: JSON.stringify({ text: 'x', baseRev: 'a'.repeat(40) }),
      });
      expect(res.status).toBe(405);
      expect(res.headers.get('allow')).toBe('GET, HEAD');
    }
    for (const path of ['/api/sync', '/api/index']) {
      expect((await fetch(`${base}${path}`, { method: 'POST' })).status).toBe(405);
    }
    // The create route (batch 8) is a write too: only review mode forwards it.
    const create = await fetch(`${base}/api/notes`, {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ kind: 'note', title: 'x', now: '2026-12-15T09:30' }),
    });
    expect(create.status).toBe(405);
    expect(create.headers.get('allow')).toBe('GET, HEAD');
    // So is the journal route (batch 9).
    const journal = await fetch(`${base}/api/journal`, {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ date: '2026-12-15', topic: { heading: 'x' } }),
    });
    expect(journal.status).toBe(405);
    expect(journal.headers.get('allow')).toBe('GET, HEAD');
    // And the batch 10 writes: sync, resolve and discard.
    for (const path of [
      '/api/sync',
      '/api/notes/sample/resolve',
      '/api/conflicts/20261216-abcd1234/discard',
      '/api/conflicts/20261216-abcd1234/restore',
      '/api/restore',
    ]) {
      const res = await fetch(`${base}${path}`, {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: '{}',
      });
      expect(res.status, path).toBe(405);
      expect(res.headers.get('allow')).toBe('GET, HEAD');
    }
    // And the link routes (batch 12), and a note delete (delete-note).
    for (const path of ['/api/link', '/api/link/undo', '/api/notes/sample/delete']) {
      const link = await fetch(`${base}${path}`, {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({ rev: 'a'.repeat(40) }),
      });
      expect(link.status).toBe(405);
      expect(link.headers.get('allow')).toBe('GET, HEAD');
    }
    expect(seen).toEqual([]);
  });

  it('answers a PUT to the settings route 405 here (only review mode lets the sidebar title through)', async () => {
    seen.length = 0;
    const res = await fetch(`${base}/api/settings`, {
      method: 'PUT',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ sidebarTitle: 'x' }),
    });
    expect(res.status).toBe(405);
    expect(seen).toEqual([]);
  });
});

describe('the review proxy (allowSave): the settings PUT', () => {
  const options = apiProxy('http://127.0.0.1:1', { allowSave: true });
  const bypass = (method: string, url: string, headers: Record<string, string> = {}) => {
    const ended: { status?: number; allow?: string } = {};
    const req = { method, url, headers } as unknown as IncomingMessage;
    const res = {
      setHeader: (k: string, v: string) => {
        if (k === 'allow') ended.allow = v;
      },
      end: () => undefined,
      set statusCode(v: number) {
        ended.status = v;
      },
    } as unknown as ServerResponse;
    const out = (options.bypass as (a: IncomingMessage, b: ServerResponse) => unknown)(req, res);
    return { forwarded: out === undefined, ...ended };
  };
  const json = { 'content-type': 'application/json' };

  it('forwards PUT /api/settings with a JSON body, and nothing else that is a PUT', () => {
    expect(bypass('PUT', '/api/settings', json).forwarded).toBe(true);
    expect(bypass('PUT', '/api/settings', { 'content-type': 'text/plain' }).status).toBe(405);
    expect(bypass('PUT', '/api/settings?x=1', json).status).toBe(405);
    expect(bypass('PUT', '/api/notes/a/save', json).status).toBe(405);
    expect(bypass('PUT', '/api/sync', json).status).toBe(405);
    expect(
      bypass('PUT', '/api/settings', { ...json, 'x-http-method-override': 'DELETE' }).status,
    ).toBe(405);
    expect(bypass('DELETE', '/api/settings', json).status).toBe(405);
    expect(bypass('POST', '/api/settings', json).status).toBe(405);
    expect(bypass('POST', '/api/settings', json).allow).toBe('GET, HEAD, PUT');
  });
});
