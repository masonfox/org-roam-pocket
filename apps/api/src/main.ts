/**
 * Container entry point: load and validate the configuration (exit 1 naming a
 * missing variable), clone the notes on first start, pull and push anything
 * left unpushed, build the index and serve. Logs carry no remote URL, key path
 * content or note text.
 */
import { mkdirSync } from 'node:fs';
import { ConfigError, describeConfig, loadConfig } from './config';
import { FileConflictStore } from './git/conflicts';
import { sshCommand } from './git/exec';
import { CAUSE_MESSAGES, GitError, NotesRepo } from './git/repo';
import { ServedIndex } from './notes';
import { FtsStore } from './search/store';
import { buildApp, refreshIndex } from './server';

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
  const index = new ServedIndex(config.notesDir, fts);

  try {
    await repo.ensureClone();
    const res = await repo.sync();
    log(`pull: ${res.status === 'not-synced' ? res.message : res.status}`);
  } catch (err) {
    // Serve anyway: /healthz reports 503 until the clone is readable.
    const cause = err instanceof GitError ? err.failure : 'unknown';
    log(`clone or pull failed: ${CAUSE_MESSAGES[cause]}`);
  }
  if (repo.cloned) {
    try {
      await refreshIndex(repo, index, true);
      log(`index built: ${index.snapshot().nodes.length} nodes in ${index.buildMs.toFixed(0)} ms`);
      if (index.ftsResult === 'rebuilt')
        log(`search index rebuilt in ${fts.buildMs.toFixed(0)} ms`);
      if (index.ftsResult === 'reused') log('search index reused from the cache');
    } catch {
      // Serve anyway: /healthz reports 503 until a sync builds the index.
      log('index build failed: the notes checkout is not readable');
    }
  }

  const app = buildApp({ repo, index, writes: config.writes, logger: { level: 'warn' } });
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
