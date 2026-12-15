/**
 * `npm run dev:fixtures`: the read view in a browser against invented notes,
 * for a person to look at by hand. Starts the REAL API (buildApp, NotesRepo,
 * ServedIndex) over a temporary local bare remote seeded from
 * fixtures/read-view, with writes disabled and no push, then the Vite dev
 * server with /api proxied to it through the same GET/HEAD-only proxy as
 * `npm run dev` (vite.config.ts reads ORP_API_URL). Prints a direct link to
 * each fixture note. Ctrl+C stops both and deletes the temporary remote.
 *
 * Nothing outside the temporary directory is read or written, and nothing is
 * fetched over the network.
 */
import type { AddressInfo } from 'node:net';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { createServer } from 'vite';
import { NotesRepo } from '../../api/src/git/repo.ts';
import { ServedIndex } from '../../api/src/notes.ts';
import { FtsStore } from '../../api/src/search/store.ts';
import { buildApp, refreshIndex } from '../../api/src/server.ts';
import { APP_AUTHOR, BRANCH, makeRemote } from '../../api/test/bare-remote.ts';

const WEB_ROOT = fileURLToPath(new URL('..', import.meta.url));
const FIXTURES = join(WEB_ROOT, '..', '..', 'fixtures', 'read-view');
const PORT = Number(process.env.PORT ?? 5173);

async function main(): Promise<void> {
  const remote = await makeRemote(FIXTURES);
  const repo = new NotesRepo({
    dir: remote.appDir,
    remote: remote.bare,
    branch: BRANCH,
    author: APP_AUTHOR,
    canPush: false,
  });
  // Full-text search in memory: nothing to clean up on exit.
  const fts = FtsStore.open(null);
  const index = new ServedIndex(repo.dir, fts);
  await repo.ensureClone();
  await refreshIndex(repo, index, true);
  const api = buildApp({
    repo,
    index,
    writes: { enabled: false, reason: 'no deploy key', message: 'Writes disabled: no deploy key' },
  });
  await api.listen({ host: '127.0.0.1', port: 0 });
  const { port: apiPort } = api.server.address() as AddressInfo;
  // Read by vite.config.ts when createServer loads it below.
  process.env.ORP_API_URL = `http://127.0.0.1:${apiPort}`;

  const web = await createServer({
    root: WEB_ROOT,
    server: { host: '127.0.0.1', port: PORT, strictPort: false },
  });
  await web.listen();
  const base = web.resolvedUrls?.local[0]?.replace(/\/$/, '') ?? `http://127.0.0.1:${PORT}`;

  const notes = index
    .snapshot()
    .nodes.filter((n) => n.level === 0)
    .sort((a, b) => a.title.localeCompare(b.title));
  console.log(`\nAPI (fixture remote, writes disabled): ${process.env.ORP_API_URL}`);
  console.log(`Web app: ${base}/\n\nFixture notes:`);
  for (const n of notes)
    console.log(`  ${n.title.padEnd(26)} ${base}/#/note/${encodeURIComponent(n.id)}`);
  console.log('\nCtrl+C to stop (the temporary fixture remote is deleted).');

  let stopping = false;
  const stop = async () => {
    if (stopping) return;
    stopping = true;
    await web.close();
    await api.close();
    fts.close();
    remote.cleanup();
    process.exit(0);
  };
  process.on('SIGINT', () => void stop());
  process.on('SIGTERM', () => void stop());
}

main().catch((err: unknown) => {
  console.error(err);
  process.exit(1);
});
