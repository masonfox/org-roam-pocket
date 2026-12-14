/**
 * Task 2.1: config loader. Missing variable, missing key, key mode not 600,
 * plus env-file seeding. The key files here are placeholders written at test
 * time in a temporary directory: they hold no key material.
 */
import { chmodSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { checkKeyFile, ConfigError, describeConfig, loadConfig, type KeyStat } from '../src/config';

const BASE = {
  NOTES_REMOTE: 'git@github.com:example-user/example-notes.git',
  GIT_AUTHOR_NAME: 'org-roam-pocket',
  GIT_AUTHOR_EMAIL: 'pocket@example.com',
  NOTES_DEPLOY_KEY_FILE: '/run/secrets/notes_deploy_key',
};

const fakeStat =
  (mode: number | null, opts: { size?: number; file?: boolean } = {}) =>
  (): KeyStat | null =>
    mode === null
      ? null
      : { mode: 0o100000 | mode, size: opts.size ?? 400, isFile: () => opts.file ?? true };
const readable = () => undefined;

let dir: string;
beforeEach(() => {
  dir = mkdtempSync(join(tmpdir(), 'orp-config-'));
});
afterEach(() => {
  rmSync(dir, { recursive: true, force: true });
});
const noEnvFile = () => join(dir, 'absent.env');

describe('loadConfig: required variables', () => {
  it.each(['NOTES_REMOTE', 'GIT_AUTHOR_NAME', 'GIT_AUTHOR_EMAIL'])(
    'fails at start naming the missing variable %s',
    (name) => {
      const env: Record<string, string | undefined> = { ...BASE, [name]: undefined };
      expect(() => loadConfig(env, { envFile: noEnvFile(), statKey: fakeStat(0o600) })).toThrow(
        new ConfigError(`missing required variable ${name}`),
      );
    },
  );

  it('treats a blank value as missing', () => {
    expect(() =>
      loadConfig(
        { ...BASE, NOTES_REMOTE: '  ' },
        { envFile: noEnvFile(), statKey: fakeStat(0o600) },
      ),
    ).toThrow(/NOTES_REMOTE/);
  });

  it('rejects a non-numeric PORT and an option-shaped branch', () => {
    const opts = { envFile: noEnvFile(), statKey: fakeStat(0o600) };
    expect(() => loadConfig({ ...BASE, PORT: 'eighty' }, opts)).toThrow(/PORT/);
    expect(() => loadConfig({ ...BASE, NOTES_BRANCH: '--force' }, opts)).toThrow(/NOTES_BRANCH/);
  });

  it('applies defaults for optional keys', () => {
    const c = loadConfig(BASE, { envFile: noEnvFile(), statKey: fakeStat(0o600) });
    expect(c.notesBranch).toBe('main');
    expect(c.port).toBe(8080);
    expect(c.author).toEqual({ name: 'org-roam-pocket', email: 'pocket@example.com' });
    expect(c.notesDir).toBe(join(c.dataDir, 'notes'));
    expect(c.conflictsDir).toBe(join(c.dataDir, 'conflicts'));
  });

  it('takes CONFLICTS_DIR when set', () => {
    const conflicts = join(dir, 'elsewhere');
    const c = loadConfig(
      { ...BASE, CONFLICTS_DIR: conflicts },
      { envFile: noEnvFile(), statKey: fakeStat(0o600) },
    );
    expect(c.conflictsDir).toBe(conflicts);
  });

  it('seeds from the env file, with real environment variables winning', () => {
    const envFile = join(dir, '.env');
    writeFileSync(
      envFile,
      [
        '# placeholder values only',
        'NOTES_REMOTE=git@github.com:example-user/from-file.git',
        'GIT_AUTHOR_NAME=from-file',
        'GIT_AUTHOR_EMAIL=file@example.com',
        'PORT=9090',
        '',
      ].join('\n'),
    );
    const c = loadConfig(
      { GIT_AUTHOR_NAME: 'from-env', NOTES_DEPLOY_KEY_FILE: BASE.NOTES_DEPLOY_KEY_FILE },
      { envFile, statKey: fakeStat(0o600) },
    );
    expect(c.notesRemote).toBe('git@github.com:example-user/from-file.git');
    expect(c.author.name).toBe('from-env');
    expect(c.port).toBe(9090);
  });
});

describe('loadConfig: deploy key and read-only fallback', () => {
  it('starts read-only with "no deploy key" when the key file is missing', () => {
    const c = loadConfig(BASE, { envFile: noEnvFile(), statKey: fakeStat(null) });
    expect(c.writes).toEqual({
      enabled: false,
      reason: 'no deploy key',
      message: 'Writes disabled: no deploy key',
    });
  });

  it.each([0o644, 0o640, 0o604, 0o400, 0o700, 0o666])(
    'starts read-only with "key file permissions" when the mode is %o, not 600',
    (mode) => {
      const c = loadConfig(BASE, {
        envFile: noEnvFile(),
        statKey: fakeStat(mode),
        canRead: readable,
      });
      expect(c.writes).toMatchObject({
        enabled: false,
        reason: 'key file permissions',
        message: 'Writes disabled: key file permissions',
      });
    },
  );

  it('enables writes when the key file is a readable regular file with mode 600', () => {
    const c = loadConfig(BASE, {
      envFile: noEnvFile(),
      statKey: fakeStat(0o600),
      canRead: readable,
    });
    expect(c.writes).toEqual({ enabled: true, keyFile: BASE.NOTES_DEPLOY_KEY_FILE });
  });

  it('treats an empty file, a directory or an unreadable file as unusable', () => {
    const unusable = { enabled: false, reason: 'key file unusable' };
    expect(checkKeyFile('/k', fakeStat(0o600, { size: 0 }), readable)).toMatchObject(unusable);
    expect(checkKeyFile('/k', fakeStat(0o600, { file: false }), readable)).toMatchObject(unusable);
    const denied = () => {
      throw Object.assign(new Error('EACCES'), { code: 'EACCES' });
    };
    expect(checkKeyFile('/k', fakeStat(0o600), denied)).toMatchObject(unusable);
    const statFails = () => {
      throw Object.assign(new Error('EACCES'), { code: 'EACCES' });
    };
    expect(checkKeyFile('/k', statFails, readable)).toMatchObject(unusable);
  });

  it('requires an absolute key file path', () => {
    expect(() =>
      loadConfig({ ...BASE, NOTES_DEPLOY_KEY_FILE: 'relative/key' }, { envFile: noEnvFile() }),
    ).toThrow(/NOTES_DEPLOY_KEY_FILE/);
  });

  it('describeConfig never includes the remote, the key path or the identity', () => {
    const c = loadConfig(BASE, {
      envFile: noEnvFile(),
      statKey: fakeStat(0o600),
      canRead: readable,
    });
    const text = JSON.stringify(describeConfig(c));
    expect(text).not.toContain(BASE.NOTES_REMOTE);
    expect(text).not.toContain(BASE.NOTES_DEPLOY_KEY_FILE);
    expect(text).not.toContain(BASE.GIT_AUTHOR_EMAIL);
  });
});

// Real files and real permission bits (POSIX only: Windows has no mode 600).
describe.skipIf(process.platform === 'win32')('checkKeyFile on real files', () => {
  it('reads only metadata: 600 enables writes, 640 and a missing file do not', () => {
    const key = join(dir, 'placeholder_key');
    writeFileSync(key, 'placeholder, not a key\n');
    chmodSync(key, 0o600);
    expect(checkKeyFile(key)).toEqual({ enabled: true, keyFile: key });
    chmodSync(key, 0o640);
    expect(checkKeyFile(key)).toMatchObject({ enabled: false, reason: 'key file permissions' });
    expect(checkKeyFile(join(dir, 'missing'))).toMatchObject({
      enabled: false,
      reason: 'no deploy key',
    });
  });
});
