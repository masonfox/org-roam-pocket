/**
 * Task 14.1; deployment spec "Configuration names", scenario "Example file": `.env.example`
 * lists every key the config loader reads, with placeholder values and no real remote or key.
 *
 * The key set is read from the source of `apps/api/src/config.ts` (every `get('X')`,
 * `required('X')` and `nonEmpty(env, 'X')` call), so a key added there without an entry
 * here fails. `ENV_FILE` is excluded: it names the env file itself and is not set inside it.
 */
import { readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { parseEnv } from 'node:util';
import { describe, expect, it } from 'vitest';
import { loadConfig, REQUIRED_VARS } from '../apps/api/src/config';

const root = join(dirname(fileURLToPath(import.meta.url)), '..');
const exampleText = readFileSync(join(root, '.env.example'), 'utf8');
const example = parseEnv(exampleText) as Record<string, string>;
const configSource = readFileSync(join(root, 'apps/api/src/config.ts'), 'utf8');

/** Keys set inside the env file are the ones read through these helpers. */
function keysReadByConfig(src: string): Set<string> {
  const keys = new Set<string>();
  const re = /\b(?:get|required|nonEmpty\(\s*\w+\s*,)\s*\(?\s*'([A-Z][A-Z0-9_]*)'/g;
  for (const m of src.matchAll(re)) keys.add(m[1]!);
  keys.delete('ENV_FILE');
  return keys;
}

describe('Example file (deployment spec)', () => {
  it('lists exactly the keys apps/api/src/config.ts reads', () => {
    const read = keysReadByConfig(configSource);
    // The spec's named keys and the required ones are among them (guards the regex).
    for (const k of [
      'NOTES_REMOTE',
      'NOTES_BRANCH',
      'GIT_AUTHOR_NAME',
      'GIT_AUTHOR_EMAIL',
      'ROOT_NOTE_PATH',
      'PORT',
      'TZ',
      'NOTES_DEPLOY_KEY_FILE',
      ...REQUIRED_VARS,
    ]) {
      expect(read, k).toContain(k);
    }
    expect(Object.keys(example).sort()).toEqual([...read].sort());
  });

  it('has placeholder values only: an example remote, an example.com email, no key', () => {
    expect(example.NOTES_REMOTE).toBe('git@github.com:example/notes.git');
    expect(example.GIT_AUTHOR_EMAIL).toMatch(/@example\.com$/);
    expect(example.NOTES_DEPLOY_KEY_FILE).toBe('/run/secrets/notes_deploy_key');
    expect(exampleText).not.toMatch(/PRIVATE KEY|ssh-(?:ed25519|rsa) AAAA/);
    // Any host named in a value (user@host) is github.com or example.com.
    for (const v of Object.values(example)) {
      for (const m of v.matchAll(/@([^:/\s]+)/g)) {
        expect(['github.com', 'example.com']).toContain(m[1]);
      }
    }
  });

  it('loads as a valid configuration', () => {
    const c = loadConfig({ ...example, ENV_FILE: join(root, 'no-such.env') });
    expect(c.notesRemote).toBe(example.NOTES_REMOTE);
    expect(c.port).toBe(8080);
    expect(c.notesDir).toMatch(/notes$/);
    expect(c.writes.enabled).toBe(false); // no key file on the test machine
  });
});
