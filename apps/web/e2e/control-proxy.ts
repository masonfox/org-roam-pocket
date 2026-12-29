/**
 * Per-endpoint hold, delay and fail controls for the e2e API proxy (tasks.md
 * 1.4): a tiny HTTP server that sits between `vite preview`'s `/api` proxy
 * and the real API (`app-harness.ts`), forwarding every request unless a
 * rule matches its path.
 *
 * This sits below the browser entirely, so it controls WebKit the same as
 * Chromium even once the app's service worker is in control of the page:
 * `page.route` stops reaching the network once the service worker answers
 * fetches itself, but every fetch the service worker makes still crosses
 * this server on its way to the API.
 */
import { createServer, type IncomingMessage, type Server, type ServerResponse } from 'node:http';
import type { AddressInfo } from 'node:net';

export interface FailRule {
  status: number;
  body?: unknown;
}

interface Rule {
  /** Held until `release(pattern)` is called; checked before `delayMs` and `fail`. */
  hold?: boolean;
  /** Milliseconds to wait before forwarding (or failing). */
  delayMs?: number;
  fail?: FailRule;
}

export interface ControlProxy {
  /** The proxy's own origin; point the app's `/api` proxy here instead of the API directly. */
  url: string;
  /** Holds every request whose path matches `pattern` (`*` wildcard) until `release`. */
  hold(pattern: string): void;
  /** Releases a held pattern; requests already waiting on it resolve at once. */
  release(pattern: string): void;
  /** Delays matching requests by `ms` before forwarding. */
  delay(pattern: string, ms: number): void;
  /** Answers matching requests with `status` (and `body` as JSON) instead of forwarding. */
  fail(pattern: string, status: number, body?: unknown): void;
  /** Drops one rule, or (with no argument) every rule and every pending hold. */
  clear(pattern?: string): void;
  /**
   * How many requests matching `pattern` are currently blocked on `hold`
   * (review round 1, finding 4): an order-based guarantee that a UI update
   * happened strictly before the held request was ever released, never a
   * wall-clock inference.
   */
  pendingCount(pattern: string): number;
  close(): Promise<void>;
}

/** `*` as a wildcard, everything else literal; anchored to the whole path. */
function toRegExp(pattern: string): RegExp {
  const escaped = pattern.replace(/[.+^${}()|[\]\\]/gu, '\\$&').replace(/\*/gu, '.*');
  return new RegExp(`^${escaped}$`, 'u');
}

function matchRule(rules: Map<string, Rule>, path: string): { pattern: string; rule: Rule } | null {
  for (const [pattern, rule] of rules) {
    if (toRegExp(pattern).test(path)) return { pattern, rule };
  }
  return null;
}

function readBody(req: IncomingMessage): Promise<Buffer> {
  return new Promise((resolve, reject) => {
    const chunks: Buffer[] = [];
    req.on('data', (chunk: Buffer) => chunks.push(chunk));
    req.on('end', () => resolve(Buffer.concat(chunks)));
    req.on('error', reject);
  });
}

function forwardHeaders(req: IncomingMessage): Record<string, string> {
  const headers: Record<string, string> = {};
  for (const [k, v] of Object.entries(req.headers)) {
    if (typeof v === 'string') headers[k] = v;
  }
  delete headers.host;
  delete headers['content-length'];
  delete headers.connection;
  return headers;
}

/** Starts the control proxy in front of `target` (e.g. `http://127.0.0.1:1234`). */
export function startControlProxy(target: string): Promise<ControlProxy> {
  const rules = new Map<string, Rule>();
  const waiters = new Map<string, (() => void)[]>();

  async function handle(req: IncomingMessage, res: ServerResponse): Promise<void> {
    // The client (a tab that closed mid-request, review round 1, finding
    // 6) may vanish before this finishes: writing to its dead connection
    // must never crash the whole proxy, only fail silently (the upstream
    // fetch below still runs to completion either way).
    res.on('error', () => undefined);
    const path = req.url ?? '/';
    const body = await readBody(req);
    const matched = matchRule(rules, path);
    if (matched?.rule.hold) {
      await new Promise<void>((resolve) => {
        const list = waiters.get(matched.pattern) ?? [];
        list.push(resolve);
        waiters.set(matched.pattern, list);
      });
    }
    const delayMs = matchRule(rules, path)?.rule.delayMs;
    if (delayMs) await new Promise((resolve) => setTimeout(resolve, delayMs));
    const fail = matchRule(rules, path)?.rule.fail;
    if (fail) {
      res.statusCode = fail.status;
      res.setHeader('content-type', 'application/json');
      res.end(JSON.stringify(fail.body ?? { error: 'forced failure (e2e control proxy)' }));
      return;
    }
    try {
      const upstream = await fetch(`${target}${path}`, {
        method: req.method ?? 'GET',
        headers: forwardHeaders(req),
        ...(body.length > 0 ? { body: new Uint8Array(body) } : {}),
      });
      res.statusCode = upstream.status;
      upstream.headers.forEach((value, key) => {
        if (key.toLowerCase() !== 'content-encoding') res.setHeader(key, value);
      });
      res.end(Buffer.from(await upstream.arrayBuffer()));
    } catch (err) {
      res.statusCode = 502;
      res.end(String(err));
    }
  }

  return new Promise((resolve, reject) => {
    const server: Server = createServer((req, res) => {
      void handle(req, res);
    });
    server.on('error', reject);
    server.listen(0, '127.0.0.1', () => {
      const { port } = server.address() as AddressInfo;
      resolve({
        url: `http://127.0.0.1:${port}`,
        hold(pattern) {
          rules.set(pattern, { ...rules.get(pattern), hold: true });
        },
        release(pattern) {
          const rule = rules.get(pattern);
          if (rule) rules.set(pattern, { ...rule, hold: false });
          const list = waiters.get(pattern) ?? [];
          waiters.delete(pattern);
          for (const resolve2 of list) resolve2();
        },
        delay(pattern, ms) {
          rules.set(pattern, { ...rules.get(pattern), delayMs: ms });
        },
        fail(pattern, status, body) {
          rules.set(pattern, { ...rules.get(pattern), fail: { status, body } });
        },
        clear(pattern) {
          if (pattern) {
            rules.delete(pattern);
            const list = waiters.get(pattern) ?? [];
            waiters.delete(pattern);
            for (const resolve2 of list) resolve2();
            return;
          }
          rules.clear();
          for (const list of waiters.values()) for (const resolve2 of list) resolve2();
          waiters.clear();
        },
        pendingCount(pattern) {
          return waiters.get(pattern)?.length ?? 0;
        },
        close() {
          return new Promise<void>((resolveClose) => server.close(() => resolveClose()));
        },
      });
    });
  });
}
