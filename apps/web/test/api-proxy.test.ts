/** The dev/preview /api proxy forwards reads only (scripts/api-proxy.ts). */
import { createServer as createHttpServer, type Server } from 'node:http';
import type { AddressInfo } from 'node:net';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { createServer, type ViteDevServer } from 'vite';
import { apiProxy } from '../scripts/api-proxy.ts';

describe('apiProxy', () => {
  const seen: string[] = [];
  let backend: Server;
  let vite: ViteDevServer;
  let base: string;

  beforeAll(async () => {
    backend = createHttpServer((req, res) => {
      seen.push(`${req.method} ${req.url}`);
      res.setHeader('content-type', 'application/json');
      res.end('{"ok":true}');
    });
    await new Promise<void>((r) => backend.listen(0, '127.0.0.1', r));
    const { port } = backend.address() as AddressInfo;
    vite = await createServer({
      configFile: false,
      logLevel: 'silent',
      server: {
        host: '127.0.0.1',
        port: 0,
        proxy: { '/api': apiProxy(`http://127.0.0.1:${port}`) },
      },
    });
    await vite.listen();
    base = `http://127.0.0.1:${(vite.httpServer!.address() as AddressInfo).port}`;
  });
  afterAll(async () => {
    await vite.close();
    await new Promise((r) => backend.close(r));
  });

  it('forwards GET and HEAD', async () => {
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
});
