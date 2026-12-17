/**
 * The review kit's live reload (Mason's request, batch 9 round 2) is dev
 * only: a production build of the app (the real vite.config.ts, into a
 * temporary folder) holds no reference to its event, its console line or its
 * listener.
 */
import { mkdtempSync, readdirSync, readFileSync, rmSync, statSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { build } from 'vite';
import { afterAll, expect, it } from 'vitest';
import { API_RELOADED_EVENT, API_RELOADED_LOG } from '../src/api/dev-reload';
import { WEB_ROOT } from '../vite.shared';

const out = mkdtempSync(join(tmpdir(), 'orp-build-'));
afterAll(() => rmSync(out, { recursive: true, force: true }));

function filesUnder(dir: string): string[] {
  return readdirSync(dir).flatMap((name) => {
    const path = join(dir, name);
    return statSync(path).isDirectory() ? filesUnder(path) : [path];
  });
}

it('the production bundle holds nothing of the dev-only live reload', async () => {
  await build({
    configFile: join(WEB_ROOT, 'vite.config.ts'),
    logLevel: 'silent',
    build: { outDir: out, emptyOutDir: true },
  });
  const files = filesUnder(out).filter((f) => /\.(js|html)$/.test(f));
  expect(files.some((f) => f.endsWith('.js'))).toBe(true);
  for (const f of files) {
    const text = readFileSync(f, 'utf8');
    for (const needle of [API_RELOADED_EVENT, API_RELOADED_LOG, 'listenForApiReload']) {
      expect(text.includes(needle), `${needle} in ${f}`).toBe(false);
    }
  }
}, 180_000);
