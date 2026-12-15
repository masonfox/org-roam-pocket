/**
 * `npm run dev:fixtures`: the read view in a browser against invented notes,
 * for a person to look at by hand. Starts the REAL API (buildApp, NotesRepo,
 * ServedIndex) over a temporary local bare remote seeded from
 * fixtures/read-view, with writes disabled and no push, then the Vite dev
 * server with /api proxied to it through the same GET/HEAD-only proxy as
 * `npm run dev` (scripts/api-proxy.ts). Prints a direct link to each fixture
 * note. Ctrl+C stops both and deletes the temporary remote. The shared
 * start-up lives in scripts/fixture-server.ts (also used by `npm run review`,
 * which enables saving).
 *
 * Nothing outside the temporary directory is read or written, and nothing is
 * fetched over the network.
 */
import { startFixtureServer } from './fixture-server.ts';

const PORT = Number(process.env.PORT ?? 5173);

async function main(): Promise<void> {
  const server = await startFixtureServer({ writable: false, lan: false, webPort: PORT });
  const base = server.webUrl;
  console.log(`\nAPI (fixture remote, writes disabled): ${server.apiUrl}`);
  console.log(`Web app: ${base}/\n\nFixture notes:`);
  for (const n of server.notes)
    console.log(`  ${n.title.padEnd(26)} ${base}/#/note/${encodeURIComponent(n.id)}`);
  console.log('\nCtrl+C to stop (the temporary fixture remote is deleted).');

  let stopping = false;
  const stop = async () => {
    if (stopping) return;
    stopping = true;
    await server.stop();
    process.exit(0);
  };
  process.on('SIGINT', () => void stop());
  process.on('SIGTERM', () => void stop());
}

main().catch((err: unknown) => {
  console.error(err);
  process.exit(1);
});
