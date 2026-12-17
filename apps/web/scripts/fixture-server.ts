/**
 * Start-up for `npm run dev` (and its alias `npm run review`; batch 6
 * decision R1 and R2, saving enabled): the REAL API (buildApp,
 * NotesRepo, ServedIndex, in-memory full-text search) over a temporary local
 * bare remote seeded from fixtures/read-view (with fixtures/journal-days and
 * fixtures/moc-link/before layered on top; ROOT_NOTE_PATH is MOC_LINK_ROOT), then the Vite dev server with
 * /api proxied to it.
 *
 * Everything written lives in one `mkdtemp` root under the OS temp directory
 * (`orp-remote-*`): the bare remote, the app clone, an "Emacs" clone and the
 * conflicts directory. `stop()` deletes it; so does a start-up
 * failure. Nothing selects another remote: the fixture directory is a constant
 * and the remote path comes from `mkdtemp`. This file reads no environment
 * variable and no command-line argument (a test scans for that).
 *
 * Confinement: the clones' local config holds
 * `protocol.allow=never` and `protocol.file.allow=always` (only local paths),
 * and before serving (and before every restart) the app clone is checked to
 * have exactly one remote, `origin`, with no pushurl and no url rewrite in
 * its local config, and exactly one effective fetch url and one effective
 * push url (`git remote get-url --all`, and with `--push`), both the bare
 * path as generated (absolute, no `..`; on Windows `/` separators too) and
 * that real path; the bare path inside the root and the root inside the OS temp
 * directory. Otherwise start-up stops and the root is deleted. The "Emacs" clone's `desktop-edit` alias runs
 * scripts/desktop-edit.ts, which refuses anything but one tracked fixture file
 * and runs its git without inherited configuration, against the bare path.
 *
 * Restart (review round 7): when the API stops after a confirmed create it
 * could not fast-forward to (`onFatal`), this process does what the
 * container's restart policy does: it closes that API and starts a new one
 * on the same port from the clone on disk (a new NotesRepo, index and search
 * store, then the startup pull), so the dev server keeps working. The remote
 * is the same temporary bare one.
 *
 * Server code reload (batch 9 round 1): the web app hot-reloads, but this
 * process's API would keep the server code it started with. When a file under
 * apps/api/src or packages/org/src changes, the API restarts in place the
 * same way (the same port, the confinement checks first, the same temporary
 * remote and its contents), with the server modules loaded afresh through
 * Vite's SSR loader, and one line is printed: "API reloaded (server code
 * changed)". Changes within 300 ms are one restart.
 *
 * Live reload (Mason's request, batch 9 round 2): while the API restarts, the
 * web server answers /api requests itself with 503 { error: 'restarting' }
 * (the app shows its usual restarting text), and once the reloaded API is
 * listening it sends the custom event `API_RELOADED_EVENT` to every open page
 * over Vite's dev websocket (also with --lan): the app, in dev builds only,
 * fetches its data again without a page reload (src/api/dev-reload.ts).
 */
import { existsSync, realpathSync, rmSync, writeFileSync } from 'node:fs';
import type { AddressInfo } from 'node:net';
import { networkInterfaces, tmpdir } from 'node:os';
import { basename, dirname, isAbsolute, join, relative, resolve, sep } from 'node:path';
import type { FastifyInstance } from 'fastify';
import type { IncomingMessage, ServerResponse } from 'node:http';
import { createServer, type FSWatcher, type Plugin, type ViteDevServer } from 'vite';
import { runGit } from '../../api/src/git/exec.ts';
import * as conflictsModule from '../../api/src/git/conflicts.ts';
import * as repoModule from '../../api/src/git/repo.ts';
import type { NotesRepo } from '../../api/src/git/repo.ts';
import * as notesModule from '../../api/src/notes.ts';
import * as storeModule from '../../api/src/search/store.ts';
import * as serverModule from '../../api/src/server.ts';
import {
  APP_AUTHOR,
  BRANCH,
  EMACS_AUTHOR,
  git,
  makeRemote,
  type Remote,
} from '../../api/test/bare-remote.ts';
import { WEB_ROOT, sharedPlugins } from '../vite.shared.ts';
import { apiProxy } from './api-proxy.ts';
import { desktopEdit } from './desktop-edit.ts';
import { API_RELOADED_EVENT } from '../src/api/dev-reload.ts';

/** The invented notes served by both modes. */
export const FIXTURES = join(WEB_ROOT, '..', '..', 'fixtures', 'read-view');
/** Invented journal days the review kit adds on top (batch 9: Today, stepping, a UUID-ID day). */
export const JOURNAL_DAYS = join(WEB_ROOT, '..', '..', 'fixtures', 'journal-days');
/**
 * Invented maps the review kit adds on top (batch 12: link to MOC, Add a note
 * to this map, a root note and MOCs with CRLF or no final newline).
 */
export const MOC_LINK = join(WEB_ROOT, '..', '..', 'fixtures', 'moc-link', 'before');
/** The root note of MOC_LINK, as ROOT_NOTE_PATH (a constant: never from the environment). */
export const MOC_LINK_ROOT = 'maps/sample_root.org';
/** The server code whose changes restart the review kit's API (batch 9 round 1). */
export const SERVER_CODE = [
  join(WEB_ROOT, '..', 'api', 'src'),
  join(WEB_ROOT, '..', '..', 'packages', 'org', 'src'),
];
/** Printed once per reload of the API's code. */
export const API_RELOADED = 'API reloaded (server code changed)';
const API_SRC = join(WEB_ROOT, '..', 'api', 'src');
const SERVER_TS = join(API_SRC, 'server.ts');
const REPO_TS = join(API_SRC, 'git', 'repo.ts');
const NOTES_TS = join(API_SRC, 'notes.ts');
const STORE_TS = join(API_SRC, 'search', 'store.ts');
const CONFLICTS_TS = join(API_SRC, 'git', 'conflicts.ts');
/** Changes this close together are one reload. */
export const RELOAD_DEBOUNCE_MS = 300;

/**
 * Calls `onChange` once per burst of changes (added, changed or deleted
 * files) under `roots`, `debounceMs` after the last one. Returns a function
 * that stops watching.
 */
export function watchServerCode(
  watcher: Pick<FSWatcher, 'add' | 'on' | 'off'>,
  roots: readonly string[],
  onChange: () => void,
  debounceMs = RELOAD_DEBOUNCE_MS,
): () => void {
  const dirs = roots.map((r) => resolve(r));
  let timer: ReturnType<typeof setTimeout> | null = null;
  const listener = (file: string) => {
    const abs = resolve(file);
    if (!dirs.some((d) => abs.startsWith(d + sep))) return;
    if (timer !== null) clearTimeout(timer);
    timer = setTimeout(() => {
      timer = null;
      onChange();
    }, debounceMs);
  };
  watcher.add([...dirs]);
  for (const e of ['add', 'change', 'unlink'] as const) watcher.on(e, listener);
  return () => {
    if (timer !== null) clearTimeout(timer);
    for (const e of ['add', 'change', 'unlink'] as const) watcher.off(e, listener);
  };
}

/** The API's server modules: as imported at start, or loaded afresh after a change. */
interface ServerModules {
  NotesRepo: typeof repoModule.NotesRepo;
  ServedIndex: typeof notesModule.ServedIndex;
  FtsStore: typeof storeModule.FtsStore;
  FileConflictStore: typeof conflictsModule.FileConflictStore;
  buildApp: typeof serverModule.buildApp;
  refreshIndex: typeof serverModule.refreshIndex;
  startup: typeof serverModule.startup;
}

const modulesOf = (
  repo: typeof repoModule,
  notes: typeof notesModule,
  store: typeof storeModule,
  conflicts: typeof conflictsModule,
  server: typeof serverModule,
): ServerModules => ({
  NotesRepo: repo.NotesRepo,
  ServedIndex: notes.ServedIndex,
  FtsStore: store.FtsStore,
  FileConflictStore: conflicts.FileConflictStore,
  buildApp: server.buildApp,
  refreshIndex: server.refreshIndex,
  startup: server.startup,
});

/**
 * While `isDown()` (the API restarting in place), every /api request is
 * answered here with the API's own 503 `restarting`, never proxied to a
 * closed port; other requests pass.
 */
export function restartingGuard(isDown: () => boolean) {
  return (req: IncomingMessage, res: ServerResponse, next: () => void): void => {
    const url = req.url ?? '';
    if (!isDown() || !(url === '/api' || url.startsWith('/api/'))) return next();
    res.statusCode = 503;
    res.setHeader('content-type', 'application/json; charset=utf-8');
    res.end(JSON.stringify({ error: 'restarting', message: serverModule.RESTARTING }));
  };
}

/** The guard as a plugin: its middleware runs before Vite's own, the /api proxy included. */
function restartingPlugin(isDown: () => boolean): Plugin {
  return {
    name: 'orp-api-restarting',
    configureServer(server) {
      server.middlewares.use(restartingGuard(isDown));
    },
  };
}

/** The fixture note the kit's "Make a conflict" control edits on both sides (batch 10). */
export const KIT_CONFLICT_FILE = 'permanent/compost_basics.org';
/** The line the kit's control adds as this device's side of the conflict. */
export const KIT_DEVICE_LINE = '# edited on this device (review kit)';
/** The message of the kit's refusing pre-receive hook. */
export const KIT_PUSHES_REFUSED = 'review kit: pushes are refused';

/** What the kit-only controls act on: this process's own API and temporary remote. */
interface KitTarget {
  api: () => FastifyInstance | null;
  remote: Remote;
  emptyConfig: string;
}

const KIT_PAGE = `<!doctype html>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<title>Review kit controls</title>
<style>body{font:16px system-ui,sans-serif;margin:24px;max-width:36rem}button{min-height:44px;padding:0 16px;font:inherit;margin:4px 0}form{margin:12px 0}</style>
<h1>Review kit controls</h1>
<p>These act on this kit's temporary fixture remote only.</p>
<form method="post" action="/__kit/conflict"><button>Make a conflict</button>
<br><small>"Emacs" appends a comment to ${KIT_CONFLICT_FILE} and pushes it; a save from an older base appends a different line. The note is then in Conflict.</small></form>
<form method="post" action="/__kit/pushes-off"><button>Refuse pushes</button>
<br><small>The temporary remote refuses every push until you accept them again: the next save is Not synced.</small></form>
<form method="post" action="/__kit/pushes-on"><button>Accept pushes</button></form>
<p><a href="/">Back to the app</a></p>
`;

/**
 * The review kit's own controls (batch 10): a page at `/__kit` and three
 * POST routes, served by this process's web server only (never the API, never
 * `vite.config.ts`). `conflict` runs the "Emacs" clone's desktop edit on
 * `KIT_CONFLICT_FILE` and then saves a different line at the end from the
 * revision before it, through this API: a conflict record on the temporary
 * remote. `pushes-off` installs a refusing pre-receive hook in the temporary
 * bare remote; `pushes-on` removes it. Nothing here takes a path or a URL
 * from the request.
 */
export function kitControls(target: KitTarget) {
  const send = (res: ServerResponse, status: number, type: string, body: string) => {
    res.statusCode = status;
    res.setHeader('content-type', `${type}; charset=utf-8`);
    res.setHeader('cache-control', 'no-store');
    res.end(body);
  };
  const done = (res: ServerResponse, message: string) =>
    send(
      res,
      200,
      'text/html',
      `<!doctype html><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1"><title>Review kit</title><p>${message}</p><p><a href="/">Back to the app</a> · <a href="/__kit">Kit controls</a></p>`,
    );
  const hook = () => join(target.remote.bare, 'hooks', 'pre-receive');
  return async (req: IncomingMessage, res: ServerResponse, next: () => void): Promise<void> => {
    const url = req.url ?? '';
    if (url !== '/__kit' && !url.startsWith('/__kit/')) return next();
    if (url === '/__kit' || url === '/__kit/') {
      if (req.method !== 'GET' && req.method !== 'HEAD') return send(res, 405, 'text/plain', '');
      return send(res, 200, 'text/html', KIT_PAGE);
    }
    if (req.method !== 'POST') return send(res, 405, 'text/plain', 'POST only');
    try {
      if (url === '/__kit/pushes-off') {
        writeFileSync(hook(), `#!/bin/sh\necho "${KIT_PUSHES_REFUSED}" >&2\nexit 1\n`, {
          mode: 0o755,
        });
        return done(res, 'The temporary remote now refuses pushes. The next save is Not synced.');
      }
      if (url === '/__kit/pushes-on') {
        rmSync(hook(), { force: true });
        return done(res, 'The temporary remote accepts pushes again. Use Retry or Sync now.');
      }
      if (url === '/__kit/conflict') {
        const conflictId = await kitConflict(target);
        return done(
          res,
          `Conflict made (${conflictId}). The app shows Conflict after its next pull.`,
        );
      }
      return send(res, 404, 'text/plain', 'no such kit control');
    } catch (err) {
      return send(res, 500, 'text/plain', `review kit: ${(err as Error).message}`);
    }
  };
}

/** "Make a conflict": see `kitControls`. Resolves with the conflict's id. */
async function kitConflict(target: KitTarget): Promise<string> {
  const api = target.api();
  if (!api) throw new Error('the API is restarting; try again in a moment');
  const index = (await api.inject({ method: 'GET', url: '/api/index' })).json() as {
    nodes: { id: string; level: number; file: string }[];
  };
  const node = index.nodes.find((n) => n.level === 0 && n.file === KIT_CONFLICT_FILE);
  if (!node) throw new Error(`${KIT_CONFLICT_FILE} is not in the index`);
  const url = `/api/notes/${encodeURIComponent(node.id)}`;
  const note = (await api.inject({ method: 'GET', url })).json() as { rev: string; text: string };
  desktopEdit(
    { clone: target.remote.emacs.dir, bare: target.remote.bare, emptyConfig: target.emptyConfig },
    [KIT_CONFLICT_FILE],
  );
  const saved = await api.inject({
    method: 'POST',
    url: `${url}/save`,
    payload: { text: `${note.text}\n${KIT_DEVICE_LINE}\n`, baseRev: note.rev, device: 'Browser' },
  });
  const body = saved.json() as { conflictId?: string; message?: string };
  if (saved.statusCode !== 409 || !body.conflictId) {
    throw new Error(`the save was not a conflict (${saved.statusCode} ${body.message ?? ''})`);
  }
  return body.conflictId;
}

/** The kit controls as a plugin: before Vite's own middleware and the /api proxy. */
function kitPlugin(target: KitTarget): Plugin {
  return {
    name: 'orp-review-kit',
    configureServer(server) {
      const handle = kitControls(target);
      server.middlewares.use((req, res, next) => void handle(req, res, next));
    },
  };
}

/** Prefix of the temporary root's folder name under the OS temp directory. */
export const ROOT_PREFIX = 'orp-remote-';
/** Name of the git alias review mode installs in the "Emacs" clone. */
export const EMACS_ALIAS = 'desktop-edit';

/**
 * Writes are always enabled: saves are committed and pushed to the temporary
 * bare remote only, and the proxy lets the save route through. (The read-only
 * `dev:fixtures` mode was removed with the move to `npm run dev`.)
 */
export interface FixtureServerOptions {
  /** Bind the web server (never the API) to every interface. */
  lan: boolean;
  /** Preferred web port; the next free one is used when taken (0: any free port). */
  webPort: number;
  /** Test hook: called for every request the API receives (method, raw URL). */
  onApiRequest?: (method: string, url: string) => void;
  /**
   * Test hook: runs on the app clone after it is configured and
   * just before the confinement checks, e.g. to plant a pushurl they must refuse.
   */
  beforeConfinement?: (appDir: string) => Promise<void>;
  /** Vite's log level (default 'info'; tests pass 'silent'). */
  logLevel?: 'info' | 'warn' | 'error' | 'silent';
  /** Test hook: the API's repo, at start and after every restart. */
  onRepo?: (repo: NotesRepo) => void;
  /** Test hook: the watcher of server code (default: the dev server's file watcher). */
  serverCodeWatcher?: Pick<FSWatcher, 'add' | 'on' | 'off'>;
  /** Test hook: told of each custom event sent to the open pages. */
  onPagesNotified?: (event: string) => void;
}

export interface FixtureNote {
  id: string;
  title: string;
  /** Path of the file relative to the notes root. */
  file: string;
}

export interface FixtureServer {
  /** The web origin on 127.0.0.1, without a trailing slash. */
  webUrl: string;
  /** With `lan`: `http://<ipv4>:<port>` for each non-internal IPv4 address. */
  lanUrls: string[];
  webPort: number;
  /** Host the web server listens on ('127.0.0.1' or '0.0.0.0'). */
  webHost: string;
  /** The addresses the sockets are actually bound to (from server.address()). */
  bound: { web: string; api: string };
  /** The API's origin (always 127.0.0.1). */
  apiUrl: string;
  apiHost: string;
  /** The temporary root and what it holds. */
  paths: {
    root: string;
    bare: string;
    appDir: string;
    emacsDir: string;
    conflictsDir: string;
  };
  /** File-level fixture notes, A to Z by title. */
  notes: FixtureNote[];
  /** Closes both servers and deletes the temporary root. Safe to call twice. */
  stop(): Promise<void>;
  /** Settles when the API restart in progress, if any, is done (for tests). */
  restarted(): Promise<void>;
}

/** Roots created by this process and not yet deleted (for a last-resort cleanup). */
const liveRoots = new Set<string>();

/** Deletes every temporary root this process created and has not deleted yet. */
export function removeLiveRootsSync(): void {
  for (const root of liveRoots) removeRoot(root);
}

/** The roots in {@link removeLiveRootsSync}'s list right now (for tests). */
export function liveRootsSnapshot(): string[] {
  return [...liveRoots];
}

/**
 * makeRemote with the root in the live list from the moment it exists (before
 * the first git call), so a signal during construction still deletes it; a
 * construction failure deletes it and takes it off the list.
 */
export async function makeRegisteredRemote(
  fixtures: string | readonly string[] = [FIXTURES, JOURNAL_DAYS, MOC_LINK],
): Promise<Remote> {
  const created: string[] = [];
  try {
    return await makeRemote(fixtures, (root) => {
      created.push(root);
      liveRoots.add(root);
    });
  } catch (err) {
    for (const root of created) removeRoot(root);
    throw err;
  }
}

function removeRoot(root: string): void {
  rmSync(root, { recursive: true, force: true, maxRetries: 5, retryDelay: 200 });
  liveRoots.delete(root);
}

/**
 * Interface names of virtual adapters a phone on the Wi-Fi cannot reach:
 * Hyper-V / WSL / Docker Desktop (`vEthernet (…)`), VirtualBox, VMware,
 * Parallels and UTM bridges, Docker and libvirt bridges, veth pairs, VPN tunnels.
 */
const VIRTUAL_ADAPTER_RE =
  /^(?:vEthernet|VirtualBox|VMware|vmnet|vboxnet|vnic|docker|br-|veth|virbr|bridge\d|utun|Hyper-V)|\b(?:WSL|Docker|Hyper-V|VirtualBox|VMware)\b/iu;

/** A link-local IPv4 address (169.254.x.y): no DHCP lease, not reachable from a phone. */
const LINK_LOCAL_RE = /^169\.254\./u;

/**
 * `http://<ip>:<port>` for each non-internal IPv4 address of this machine
 * (`interfaces`: injectable for tests). Link-local (169.254.x.y) addresses
 * and virtual adapters (Hyper-V / WSL / Docker / VirtualBox / VMware …) are
 * left out (review decision 43, 2026-12-15); when that leaves nothing, every
 * non-internal IPv4 address is listed instead, so the banner never lists none
 * while the machine has one.
 */
export function lanUrls(
  port: number,
  interfaces: ReturnType<typeof networkInterfaces> = networkInterfaces(),
): string[] {
  const all: string[] = [];
  const reachable: string[] = [];
  for (const [name, list] of Object.entries(interfaces)) {
    for (const a of list ?? []) {
      if (a.family !== 'IPv4' || a.internal) continue;
      const url = `http://${a.address}:${port}`;
      all.push(url);
      if (!LINK_LOCAL_RE.test(a.address) && !VIRTUAL_ADAPTER_RE.test(name)) reachable.push(url);
    }
  }
  return reachable.length > 0 ? reachable : all;
}

async function gitConfig(dir: string, args: string[]): Promise<string | null> {
  const r = await runGit(['config', ...args], { cwd: dir });
  if (r.code === 1) return null; // key not set
  if (r.code !== 0) throw new Error(`git config ${args.join(' ')} failed: ${r.stderr}`);
  return r.stdout.trim();
}

/** Only local paths: no https, ssh, git or ext transport from this clone. */
async function localOnly(dir: string): Promise<void> {
  await git(dir, ['config', '--local', 'protocol.allow', 'never']);
  await git(dir, ['config', '--local', 'protocol.file.allow', 'always']);
}

const inside = (parent: string, child: string) => {
  const rel = relative(parent, child);
  return (
    rel !== '' && !rel.startsWith('..') && !rel.startsWith(sep) && resolve(parent, rel) === child
  );
};

/**
 * origin's effective fetch or push URLs as git resolves them (`remote
 * get-url --all`, with `--push`): every configured value, after any
 * insteadOf or pushInsteadOf rewrite from any config scope. Throws when git
 * cannot tell, or when the output's raw bytes do not round-trip as UTF-8
 * (review round 12): a POSIX url holding a byte such as FF names another
 * path, yet decodes to U+FFFD, which a fixture path may hold literally.
 */
async function originUrls(appDir: string, push: boolean): Promise<string[]> {
  const r = await runGit(['remote', 'get-url', ...(push ? ['--push'] : []), '--all', 'origin'], {
    cwd: appDir,
  });
  if (r.code !== 0 || !r.stdout.endsWith('\n')) {
    throw new Error('confinement: the urls of origin cannot be read');
  }
  if (r.raw === undefined || !Buffer.from(r.stdout, 'utf8').equals(r.raw)) {
    throw new Error('confinement: an origin url is not UTF-8');
  }
  // Exactly one terminator per record; a url holding CR or LF, or a blank
  // one, is never trimmed into another (review round 10).
  const urls = r.stdout.split('\n').slice(0, -1);
  if (urls.some((u) => u === '' || u.includes('\r'))) {
    throw new Error('confinement: an origin url is blank or holds a line break');
  }
  return urls;
}

/**
 * The checks review mode runs before serving (decision R1), at the first
 * start and before every restart. Throws with a reason when the clone could
 * fetch from or push to anywhere but the temporary bare remote: exactly one
 * effective fetch URL and one effective push URL, both that bare remote
 * (review round 9: a second url would be pushed to as well).
 */
export async function assertConfined(remote: Remote, appDir: string): Promise<void> {
  const tmp = realpathSync.native(tmpdir());
  const root = realpathSync.native(remote.root);
  const bare = realpathSync.native(remote.bare);
  if (dirname(root) !== tmp || !basename(root).startsWith(ROOT_PREFIX)) {
    throw new Error('confinement: the temporary root is not directly inside the OS temp directory');
  }
  if (!inside(root, bare))
    throw new Error('confinement: the bare remote is outside the temporary root');
  const remotes = (await git(appDir, ['remote'])).split(/\r?\n/).filter(Boolean);
  if (remotes.length !== 1 || remotes[0] !== 'origin') {
    throw new Error(`confinement: expected only the origin remote, found ${remotes.join(', ')}`);
  }
  if ((await gitConfig(appDir, ['--local', '--get-all', 'remote.origin.pushurl'])) !== null) {
    throw new Error('confinement: origin has a pushurl');
  }
  if ((await gitConfig(appDir, ['--local', '--get-regexp', '^url\\.'])) !== null) {
    throw new Error('confinement: the clone rewrites urls (url.*)');
  }
  // The generated absolute spelling, or Git's Windows one with `/`, before
  // any real path (review round 11): never relative and never `..`, which
  // POSIX would apply after following a link the lexical resolve skips.
  const spellings = new Set([remote.bare]);
  if (process.platform === 'win32') spellings.add(remote.bare.replace(/\\/g, '/'));
  const isBare = (url: string) => {
    if (!spellings.has(url) || !isAbsolute(url) || url.split(/[\\/]/).includes('..')) {
      return false;
    }
    try {
      return realpathSync.native(resolve(appDir, url)) === bare;
    } catch {
      return false;
    }
  };
  for (const push of [false, true]) {
    const urls = await originUrls(appDir, push);
    if (urls.length !== 1) {
      throw new Error(
        `confinement: origin has ${urls.length} ${push ? 'push' : 'fetch'} urls, not one`,
      );
    }
    if (!isBare(urls[0] ?? '')) {
      throw new Error('confinement: origin does not point at the temporary bare remote');
    }
  }
  if ((await gitConfig(appDir, ['--local', '--get', 'protocol.allow'])) !== 'never') {
    throw new Error('confinement: protocol.allow is not never');
  }
}

/**
 * The only directories review mode's Vite server reads (`server.fs.allow`),
 * as real paths: apps/web, packages/ and the dependency folders.
 */
export function reviewFsAllow(): string[] {
  const repo = join(WEB_ROOT, '..', '..');
  const dirs = [
    WEB_ROOT,
    join(repo, 'packages'),
    join(repo, 'node_modules'),
    join(WEB_ROOT, 'node_modules'),
  ];
  return dirs.filter((d) => existsSync(d)).map((d) => realpathSync.native(d));
}

/** The checked-in helper behind the {@link EMACS_ALIAS} alias. */
export const DESKTOP_EDIT = join(WEB_ROOT, 'scripts', 'desktop-edit.ts');

/** Single quotes for the POSIX shell git runs `!` aliases with; `/` separators. */
const shq = (s: string) => `'${s.replace(/\\/g, '/').replace(/'/g, `'\\''`)}'`;

/**
 * A git alias in the "Emacs" clone that runs scripts/desktop-edit.ts: appends
 * an org comment line to ONE tracked fixture file, commits it as
 * `#desktop: UPDATE <file>` and pushes to the temporary bare remote, for the
 * stale-base check by hand. The node binary, the helper, the clone, the bare
 * remote and an empty stand-in for the global git config are baked in as
 * absolute paths; the helper validates the file before writing and runs every
 * nested git without inherited git configuration (see desktop-edit.ts).
 */
async function installEmacsAlias(remote: Remote): Promise<void> {
  const dir = remote.emacs.dir;
  await git(dir, ['config', '--local', 'user.name', EMACS_AUTHOR.name]);
  await git(dir, ['config', '--local', 'user.email', EMACS_AUTHOR.email]);
  await git(dir, ['config', '--local', 'commit.gpgSign', 'false']);
  await git(dir, ['config', '--local', 'core.autocrlf', 'false']);
  await git(dir, ['config', '--local', 'core.hooksPath', '.git/no-hooks']);
  const emptyConfig = join(remote.root, 'empty.gitconfig');
  writeFileSync(emptyConfig, '');
  const command = [process.execPath, DESKTOP_EDIT, dir, remote.bare, emptyConfig]
    .map(shq)
    .join(' ');
  await git(dir, ['config', '--local', `alias.${EMACS_ALIAS}`, `!${command}`]);
}

export async function startFixtureServer(options: FixtureServerOptions): Promise<FixtureServer> {
  const { lan } = options;
  const remote = await makeRegisteredRemote([FIXTURES, JOURNAL_DAYS, MOC_LINK]);
  let api: FastifyInstance | null = null;
  let web: ViteDevServer | null = null;
  let fts: storeModule.FtsStore | null = null;
  let restarting: Promise<void> = Promise.resolve();
  /** The API is restarting in place: the web server answers /api with 503 restarting. */
  let apiDown = false;
  let closed = false;
  let stopWatching = (): void => undefined;
  /** The server modules: those imported at start until server code changes. */
  let mods = modulesOf(repoModule, notesModule, storeModule, conflictsModule, serverModule);
  const closeAll = async () => {
    closed = true;
    stopWatching();
    try {
      await web?.close();
      await restarting.catch(() => undefined);
      await api?.close();
    } finally {
      fts?.close();
      fts = null;
      removeRoot(remote.root);
    }
  };
  const conflictsDir = join(remote.root, 'conflicts');
  /** A NotesRepo, its index and a fresh in-memory search store over the clone on disk. */
  const openRepo = () => {
    const repo = new mods.NotesRepo({
      dir: remote.appDir,
      remote: remote.bare,
      branch: BRANCH,
      author: APP_AUTHOR,
      canPush: true,
      conflicts: new mods.FileConflictStore(conflictsDir),
    });
    fts?.close();
    // Full-text search in memory: nothing to clean up on exit.
    fts = mods.FtsStore.open(null);
    options.onRepo?.(repo);
    return { repo, index: new mods.ServedIndex(fts) };
  };
  const apiHost = '127.0.0.1';
  const makeApi = (repo: NotesRepo, index: notesModule.ServedIndex): FastifyInstance => {
    const app = mods.buildApp({
      repo,
      index,
      // The remote is a local path: no deploy key is read and no SSH is involved.
      writes: { enabled: true, keyFile: '(none: local temporary remote)' },
      rootNotePath: MOC_LINK_ROOT,
      onFatal: () => {
        restarting = restartApi().catch((err: unknown) => {
          // Never an unhandled rejection: the dev server stays up, the API does not.
          console.error(`review mode: the API could not restart (${(err as Error).name})`);
        });
      },
    });
    const onApiRequest = options.onApiRequest;
    if (onApiRequest) {
      app.addHook('onRequest', async (req) => onApiRequest(req.method, req.raw.url ?? ''));
    }
    return app;
  };
  /**
   * What the restart policy does in a container: a new API from the clone on
   * disk. The clone passes the same confinement checks as at the first start
   * before anything can sync or push (review round 8); a missing or changed
   * clone or remote fails closed: the API stays down.
   */
  const restartApi = async (): Promise<void> => {
    apiDown = true;
    try {
      await restartApiNow();
    } finally {
      apiDown = false;
    }
  };
  const restartApiNow = async (): Promise<void> => {
    const port = (api?.server.address() as AddressInfo | null)?.port;
    await api?.close();
    if (closed || port === undefined) return;
    if (!existsSync(join(remote.appDir, '.git'))) {
      throw new Error('confinement: the fixture clone is missing');
    }
    await assertConfined(remote, remote.appDir);
    const { repo, index } = openRepo();
    await mods.startup(repo, index, (msg) => {
      if ((options.logLevel ?? 'info') === 'info') console.log(`api restart: ${msg}`);
    });
    api = makeApi(repo, index);
    await api.listen({ host: apiHost, port });
  };
  try {
    const { repo, index } = openRepo();
    await repo.ensureClone();
    await localOnly(remote.appDir);
    await localOnly(remote.emacs.dir);
    await installEmacsAlias(remote);
    await options.beforeConfinement?.(remote.appDir);
    await assertConfined(remote, remote.appDir);
    await mods.refreshIndex(repo, index, true);
    api = makeApi(repo, index);
    await api.listen({ host: apiHost, port: 0 });
    const apiAddress = api.server.address() as AddressInfo;
    const apiUrl = `http://${apiHost}:${apiAddress.port}`;

    const webHost = lan ? '0.0.0.0' : '127.0.0.1';
    const listen = { host: webHost, port: options.webPort, strictPort: false };
    const logLevel = options.logLevel ?? 'info';
    // The save-permitting proxy exists only in this process and only targets the
    // API above. No CORS middleware, so OPTIONS reaches the proxy (405) and no
    // other origin gets a preflight answer.
    web = await createServer({
      configFile: false,
      root: WEB_ROOT,
      plugins: [
        ...sharedPlugins(),
        restartingPlugin(() => apiDown),
        kitPlugin({
          api: () => (apiDown ? null : api),
          remote,
          emptyConfig: join(remote.root, 'empty.gitconfig'),
        }),
      ],
      logLevel,
      server: {
        ...listen,
        cors: false,
        // Serve only what the app imports: its own folder, the workspace
        // packages and the installed dependencies. Not the rest of the
        // checkout (git-ignored notes, data/, *.db, docs) over --lan.
        // Vite's default deny list (.env, *.pem, ...) still applies.
        fs: { strict: true, allow: reviewFsAllow() },
        proxy: { '/api': apiProxy(apiUrl, { allowSave: true }) },
      },
    });
    await web.listen();
    // Server code changed: the API restarts in place with that code (one line printed).
    const dev = web;
    stopWatching = watchServerCode(options.serverCodeWatcher ?? dev.watcher, SERVER_CODE, () => {
      restarting = restarting
        .catch(() => undefined)
        .then(async () => {
          if (closed) return;
          dev.environments.ssr.moduleGraph.invalidateAll();
          const load = (file: string) => dev.ssrLoadModule(file);
          mods = modulesOf(
            (await load(REPO_TS)) as typeof repoModule,
            (await load(NOTES_TS)) as typeof notesModule,
            (await load(STORE_TS)) as typeof storeModule,
            (await load(CONFLICTS_TS)) as typeof conflictsModule,
            (await load(SERVER_TS)) as typeof serverModule,
          );
          await restartApi();
          console.log(API_RELOADED);
          // Every open page fetches its data again (dev builds only).
          dev.environments.client.hot.send({ type: 'custom', event: API_RELOADED_EVENT });
          options.onPagesNotified?.(API_RELOADED_EVENT);
        })
        .catch((err: unknown) => {
          console.error(`review mode: the API could not reload (${(err as Error).name})`);
        });
    });
    const address = web.httpServer?.address();
    if (!address || typeof address === 'string') throw new Error('the web server is not listening');
    const webPort = address.port;

    const notes = index
      .snapshot()
      .nodes.filter((n) => n.level === 0)
      .map((n) => ({ id: n.id, title: n.title, file: n.file }))
      .sort((a, b) => a.title.localeCompare(b.title));

    let stopped: Promise<void> | null = null;
    return {
      webUrl: `http://127.0.0.1:${webPort}`,
      lanUrls: lan ? lanUrls(webPort) : [],
      webPort,
      webHost,
      bound: { web: address.address, api: apiAddress.address },
      apiUrl,
      apiHost,
      paths: {
        root: remote.root,
        bare: remote.bare,
        appDir: remote.appDir,
        emacsDir: remote.emacs.dir,
        conflictsDir,
      },
      notes,
      stop: () => (stopped ??= closeAll()),
      restarted: () => restarting,
    };
  } catch (err) {
    await closeAll().catch(() => removeRoot(remote.root));
    throw err;
  }
}
