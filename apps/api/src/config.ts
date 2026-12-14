/**
 * Configuration loader (task 2.1; `deployment` spec "Configuration names",
 * "Read-only fallback"; `sync-and-conflict` "Credentials stay out of sight").
 *
 * Non-secret settings come from the environment, optionally seeded from an env
 * file (`.env` by default; real environment variables win). The deploy key is
 * never read here: only its path and file mode are checked, so its content can
 * never reach a log line or an error message.
 *
 * A missing required variable is fatal ({@link ConfigError}, naming the
 * variable). A missing, unreadable or too-open key file is not: the app starts
 * read-only and reports why writes are disabled.
 */
import { accessSync, constants, existsSync, readFileSync, statSync, type Stats } from 'node:fs';
import { isAbsolute, join, resolve } from 'node:path';
import { parseEnv } from 'node:util';

export const DEFAULT_KEY_FILE = '/run/secrets/notes_deploy_key';
export const DEFAULT_DATA_DIR = '/data';
export const DEFAULT_KNOWN_HOSTS_FILE = '/etc/ssh/ssh_known_hosts';
export const DEFAULT_PORT = 8080;

/** Variables the app cannot start without. */
export const REQUIRED_VARS = ['NOTES_REMOTE', 'GIT_AUTHOR_NAME', 'GIT_AUTHOR_EMAIL'] as const;

export type WriteDisabledReason = 'no deploy key' | 'key file permissions' | 'key file unusable';

export type WriteAccess =
  | { enabled: true; keyFile: string }
  | { enabled: false; reason: WriteDisabledReason; message: string };

export interface Config {
  notesRemote: string;
  notesBranch: string;
  author: { name: string; email: string };
  /** Root note path relative to the notes root (MOC linking, batch 12); may be empty. */
  rootNotePath: string;
  port: number;
  /** Server time zone for commit timestamps (process TZ when unset). */
  tz: string | undefined;
  keyFile: string;
  knownHostsFile: string;
  dataDir: string;
  notesDir: string;
  cacheDir: string;
  conflictsDir: string;
  writes: WriteAccess;
}

export class ConfigError extends Error {
  constructor(message: string) {
    super(message);
    this.name = 'ConfigError';
  }
}

/** The subset of `fs.Stats` the key check needs (injectable for tests). */
export type KeyStat = Pick<Stats, 'mode' | 'size' | 'isFile'>;

export interface LoadOptions {
  /** Env file to seed from; defaults to `ENV_FILE` or `./.env`. Absent file is fine. */
  envFile?: string;
  /** Stat for the key file (tests); returns null when the file does not exist. */
  statKey?: (path: string) => KeyStat | null;
  /** Readability check for the key file (tests); throws when unreadable. */
  canRead?: (path: string) => void;
}

function defaultStat(path: string): KeyStat | null {
  try {
    return statSync(path);
  } catch (err) {
    if ((err as NodeJS.ErrnoException).code === 'ENOENT') return null;
    throw err;
  }
}

/** Reads an env file into a plain object; a missing file yields `{}`. */
export function readEnvFile(path: string): Record<string, string> {
  if (!existsSync(path)) return {};
  const parsed = parseEnv(readFileSync(path, 'utf8'));
  const out: Record<string, string> = {};
  for (const [k, v] of Object.entries(parsed)) if (typeof v === 'string') out[k] = v;
  return out;
}

const disabled = (reason: WriteDisabledReason): WriteAccess => ({
  enabled: false,
  reason,
  message: `Writes disabled: ${reason}`,
});

/**
 * Decides whether writes are allowed with the key file at `keyFile`. Only
 * metadata is inspected: the file must exist, be a non-empty regular file,
 * readable by this process, with permission bits exactly 600.
 */
export function checkKeyFile(
  keyFile: string,
  statKey: (path: string) => KeyStat | null = defaultStat,
  canRead: (path: string) => void = (p) => accessSync(p, constants.R_OK),
): WriteAccess {
  let st: KeyStat | null;
  try {
    st = statKey(keyFile);
  } catch {
    return disabled('key file unusable');
  }
  if (st === null) return disabled('no deploy key');
  if (!st.isFile() || st.size === 0) return disabled('key file unusable');
  if ((st.mode & 0o777) !== 0o600) return disabled('key file permissions');
  try {
    canRead(keyFile);
  } catch {
    return disabled('key file unusable');
  }
  return { enabled: true, keyFile };
}

function nonEmpty(env: Record<string, string | undefined>, name: string): string | undefined {
  const v = env[name]?.trim();
  return v ? v : undefined;
}

/**
 * Builds the configuration from `env` (default `process.env`) seeded by the env
 * file. Throws {@link ConfigError} naming the first missing required variable,
 * or describing an invalid value. Never throws because of the key file.
 */
export function loadConfig(
  env: Record<string, string | undefined> = process.env,
  opts: LoadOptions = {},
): Config {
  const envFile = opts.envFile ?? nonEmpty(env, 'ENV_FILE') ?? '.env';
  const merged: Record<string, string | undefined> = { ...readEnvFile(envFile), ...env };

  const get = (name: string) => nonEmpty(merged, name);
  // In REQUIRED_VARS order, so the first missing one is named.
  const required = (name: (typeof REQUIRED_VARS)[number]): string => {
    const v = get(name);
    if (v === undefined) throw new ConfigError(`missing required variable ${name}`);
    return v;
  };
  const notesRemote = required('NOTES_REMOTE');
  const author = { name: required('GIT_AUTHOR_NAME'), email: required('GIT_AUTHOR_EMAIL') };

  const portText = get('PORT');
  const port = portText === undefined ? DEFAULT_PORT : Number(portText);
  if (!Number.isInteger(port) || port < 1 || port > 65535) {
    throw new ConfigError('PORT must be an integer from 1 to 65535');
  }

  const branch = get('NOTES_BRANCH') ?? 'main';
  if (!/^[A-Za-z0-9._/-]+$/.test(branch) || branch.startsWith('-') || branch.includes('..')) {
    throw new ConfigError('NOTES_BRANCH is not a plain branch name');
  }

  const keyFile = get('NOTES_DEPLOY_KEY_FILE') ?? DEFAULT_KEY_FILE;
  if (!isAbsolute(keyFile)) throw new ConfigError('NOTES_DEPLOY_KEY_FILE must be an absolute path');

  const dataDir = resolve(get('DATA_DIR') ?? DEFAULT_DATA_DIR);
  const conflictsDir = resolve(get('CONFLICTS_DIR') ?? join(dataDir, 'conflicts'));

  return {
    notesRemote,
    notesBranch: branch,
    author,
    rootNotePath: get('ROOT_NOTE_PATH') ?? '',
    port,
    tz: get('TZ'),
    keyFile,
    knownHostsFile: get('SSH_KNOWN_HOSTS_FILE') ?? DEFAULT_KNOWN_HOSTS_FILE,
    dataDir,
    notesDir: join(dataDir, 'notes'),
    cacheDir: join(dataDir, 'cache'),
    conflictsDir,
    writes: checkKeyFile(keyFile, opts.statKey, opts.canRead),
  };
}

/** A log-safe summary: no key path content, no remote credentials. */
export function describeConfig(c: Config): Record<string, unknown> {
  return {
    branch: c.notesBranch,
    port: c.port,
    dataDir: c.dataDir,
    conflictsDir: c.conflictsDir,
    writes: c.writes.enabled ? 'enabled' : c.writes.message,
  };
}
