/**
 * `npm run dev` (and its alias `npm run review`, batch 6 decision R1; the
 * local run simplified on 2026-12-15): the full app against invented fixture
 * notes with SAVING ENABLED, to run it locally and review it by hand. Saves are
 * committed and pushed to a temporary local bare remote only: no environment
 * variable, flag or file can point this at another remote or at real notes
 * (running against a real notes repo comes with deployment, batch 14).
 * `npm run dev -- --lan` (R2) also serves the web app (never the API) to the
 * local network.
 *
 * Reads only `PORT` (the preferred web port) and the `--lan` argument; any
 * other argument is an error. Never calls loadConfig(). Ctrl+C, SIGTERM,
 * closing the console (SIGHUP, SIGBREAK on Windows) and normal exit delete
 * the temporary root; a hard kill can leave an `orp-remote-*` folder behind.
 */
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import {
  EMACS_ALIAS,
  ROOT_PREFIX,
  removeLiveRootsSync,
  startFixtureServer,
  type FixtureServer,
} from './fixture-server.ts';

export const LAN_WARNING =
  'Warning: --lan serves invented fixture data, editable, to anyone on this network until you press Ctrl+C.';

const args = process.argv.slice(2);
const unknown = args.filter((a) => a !== '--lan');
if (unknown.length > 0) {
  console.error(`dev: unknown argument ${unknown.join(' ')} (the only option is --lan)`);
  process.exit(2);
}
const lan = args.includes('--lan');
const PORT = Number(process.env.PORT ?? 5173);

const q = (p: string) => `"${p}"`;

function banner(s: FixtureServer): string[] {
  const { root, bare, emacsDir } = s.paths;
  const sample = s.notes.find((n) => n.title === 'Compost basics') ?? s.notes[0];
  const lines = [
    '',
    'Local app (npm run dev): invented fixture notes (fixtures/read-view), SAVING ENABLED.',
    `Saves are pushed only to a temporary bare remote, deleted when you press Ctrl+C.`,
    '',
    `Temp root:    ${root}`,
    `Bare remote:  ${bare}`,
    `"Emacs" clone: ${emacsDir}`,
    `API (127.0.0.1 only, writes enabled): ${s.apiUrl}`,
    `Web app: ${s.webUrl}/`,
  ];
  if (lan) {
    lines.push(`Web app on this network (${s.webHost}):`);
    if (s.lanUrls.length === 0) lines.push('  (no non-internal IPv4 address found)');
    for (const u of s.lanUrls) lines.push(`  ${u}/`);
    lines.push(LAN_WARNING);
  }
  lines.push('', 'Fixture notes:');
  for (const n of s.notes)
    lines.push(`  ${n.title.padEnd(26)} ${s.webUrl}/#/note/${encodeURIComponent(n.id)}`);
  lines.push(
    '',
    'What a save committed (run in another terminal):',
    `  git -C ${q(bare)} log --oneline main`,
    `  git -C ${q(bare)} log --stat -3 main`,
    '',
    'Stale-base check: open a note in Edit, then commit a change to it as "Emacs":',
    `  git -C ${q(emacsDir)} ${EMACS_ALIAS} ${sample?.file ?? '<file.org>'}`,
    '  (one tracked fixture file only: appends a comment line, commits "#desktop: UPDATE <file>"',
    '  and pushes to the temp bare remote, ignoring your git config)',
    '',
    `Conflict and Not synced on demand (batch 10; this kit's temp remote only): ${s.webUrl}/__kit`,
    '  Make a conflict, Refuse pushes (the next save is Not synced), Accept pushes',
    '',
    'Ctrl+C to stop (the temporary root is deleted).',
    `A hard kill (closing the window, kill -9) can leave ${join(tmpdir(), `${ROOT_PREFIX}*`)} behind; delete it by hand.`,
  );
  return lines;
}

let server: FixtureServer | null = null;
let stopping = false;

async function shutdown(code: number): Promise<void> {
  if (stopping) return;
  stopping = true;
  try {
    await server?.stop();
  } finally {
    // Also covers a signal that arrives while start-up is still running.
    removeLiveRootsSync();
    process.exit(code);
  }
}

// npm on Windows forwards Ctrl+C as SIGINT (sometimes twice); SIGBREAK is
// Ctrl+Break, SIGHUP is the console window closing.
for (const signal of ['SIGINT', 'SIGTERM', 'SIGHUP', 'SIGBREAK'] as const) {
  process.on(signal, () => void shutdown(0));
}
process.on('exit', () => removeLiveRootsSync());

async function main(): Promise<void> {
  server = await startFixtureServer({ lan, webPort: PORT });
  if (stopping) return void (await server.stop());
  for (const line of banner(server)) console.log(line);
}

main().catch((err: unknown) => {
  console.error(err);
  void shutdown(1);
});
