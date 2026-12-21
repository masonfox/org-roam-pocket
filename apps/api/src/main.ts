/**
 * Container entry point: load and validate the configuration (exit 1 naming a
 * missing variable), clone the notes on first start, pull and push anything
 * left unpushed, build the index and serve. Logs carry no remote URL, key path
 * content or note text.
 *
 * A startup failure never exits (the server serves, /healthz 503). The one
 * exit at runtime: a confirmed create the clone could not fast-forward to
 * (review round 7). The process exits 1 after answering it, and the
 * container's restart policy (`--restart unless-stopped`) starts it again;
 * the startup pull takes the create.
 *
 * The built PWA is served from `public/` next to this bundle (/app/public in
 * the image; static.ts) when it is there; without it the API runs alone.
 */
import { existsSync, mkdirSync } from 'node:fs';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { ConfigError, describeConfig, loadConfig } from './config';
import { FileConflictStore } from './git/conflicts';
import { sshCommand } from './git/exec';
import { NotesRepo } from './git/repo';
import { ServedIndex } from './notes';
import { FtsStore } from './search/store';
import { buildApp, startup } from './server';
import { SettingsStore } from './settings';
import { registerStatic } from './static';

const log = (msg: string) => console.log(`org-roam-pocket: ${msg}`);

async function main(): Promise<void> {
  let config;
  try {
    config = loadConfig();
  } catch (err) {
    if (err instanceof ConfigError) {
      console.error(`org-roam-pocket: ${err.message}`);
      process.exit(1);
    }
    throw err;
  }
  // TZ may come from .env only: apply it before any commit timestamp is made.
  if (config.tz) process.env.TZ = config.tz;
  log(`config ${JSON.stringify(describeConfig(config))}`);
  // The cache directory is optional: FtsStore.open creates it or falls back to memory.
  for (const d of [config.dataDir, config.conflictsDir]) {
    mkdirSync(d, { recursive: true });
  }

  const repo = new NotesRepo({
    dir: config.notesDir,
    remote: config.notesRemote,
    branch: config.notesBranch,
    author: config.author,
    sshCommand: config.writes.enabled
      ? sshCommand(config.writes.keyFile, config.knownHostsFile)
      : undefined,
    conflicts: new FileConflictStore(config.conflictsDir),
    canPush: config.writes.enabled,
  });
  // Full-text index in $DATA_DIR/cache (derived, deletable), never inside the clone.
  const fts = FtsStore.open(config.cacheDir, log);
  const index = new ServedIndex(fts);

  // Serve anyway on any failure: /healthz reports 503 until the clone is readable and indexed.
  await startup(repo, index, log);
  if (index.rev !== null) {
    log(`index built: ${index.snapshot().nodes.length} nodes in ${index.buildMs.toFixed(0)} ms`);
    if (index.ftsResult === 'rebuilt') log(`search index rebuilt in ${fts.buildMs.toFixed(0)} ms`);
    if (index.ftsResult === 'reused') log('search index reused from the cache');
  }

  const app = buildApp({
    repo,
    index,
    writes: config.writes,
    rootNotePath: config.rootNotePath,
    settings: new SettingsStore(join(config.dataDir, 'settings.json')),
    logger: { level: 'warn' },
    onFatal: () => {
      // No path, title or note text: the restart policy starts the server again.
      console.error('org-roam-pocket: a created note could not be applied locally; restarting');
      try {
        fts.close();
      } finally {
        process.exit(1);
      }
    },
  });
  const webDir = fileURLToPath(new URL('./public', import.meta.url));
  if (existsSync(webDir)) {
    registerStatic(app, webDir);
    log('serving the web app');
  } else {
    log('no web app build next to the server: serving the API only');
  }
  await app.listen({ host: '0.0.0.0', port: config.port });
  log(
    `ready on port ${config.port} (${config.writes.enabled ? 'writes enabled' : config.writes.message})`,
  );

  const stop = () => {
    void app.close().then(() => {
      fts.close();
      process.exit(0);
    });
  };
  process.on('SIGTERM', stop);
  process.on('SIGINT', stop);
}

void main();
