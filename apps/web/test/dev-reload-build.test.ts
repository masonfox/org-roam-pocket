/**
 * The production build of the app (the real vite.config.ts, into a temporary
 * folder; what the image serves):
 * - the review kit's live reload (Mason's request, batch 9 round 2) is dev
 *   only: no reference to its event, its console line or its listener;
 * - (batch 13) no component story page: no stories.html and no story chunk.
 *   `--mode stories` (the screenshot harness) still bundles the story page.
 */
import { mkdtempSync, readdirSync, readFileSync, rmSync, statSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { basename, join } from 'node:path';
import { build } from 'vite';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { API_RELOADED_EVENT, API_RELOADED_LOG } from '../src/api/dev-reload';
import { STORIES_MODE, WEB_ROOT, buildInputs } from '../vite.shared';

const out = mkdtempSync(join(tmpdir(), 'orp-build-'));
afterAll(() => rmSync(out, { recursive: true, force: true }));

function filesUnder(dir: string): string[] {
  return readdirSync(dir).flatMap((name) => {
    const path = join(dir, name);
    return statSync(path).isDirectory() ? filesUnder(path) : [path];
  });
}

describe('the production build', () => {
  let files: string[] = [];
  beforeAll(async () => {
    await build({
      configFile: join(WEB_ROOT, 'vite.config.ts'),
      logLevel: 'silent',
      build: { outDir: out, emptyOutDir: true },
    });
    files = filesUnder(out);
  }, 180_000);

  it('the production bundle holds nothing of the dev-only live reload', () => {
    const code = files.filter((f) => /\.(js|html)$/.test(f));
    expect(code.some((f) => f.endsWith('.js'))).toBe(true);
    for (const f of code) {
      const text = readFileSync(f, 'utf8');
      for (const needle of [API_RELOADED_EVENT, API_RELOADED_LOG, 'listenForApiReload']) {
        expect(text.includes(needle), `${needle} in ${f}`).toBe(false);
      }
    }
  });

  it('ships no component story page: no stories.html, no stories chunk, no reference to either', () => {
    const names = files.map((f) => basename(f));
    expect(names).toContain('index.html');
    expect(names.filter((n) => /stor(y|ies)/i.test(n))).toEqual([]);
    for (const f of files.filter((p) => /\.(js|html|css)$/.test(p))) {
      const text = readFileSync(f, 'utf8');
      expect(/stories(-[\w-]+)?\.(js|html)/.test(text), `story page referenced in ${f}`).toBe(
        false,
      );
      expect(text.includes('StoryPage'), `StoryPage in ${f}`).toBe(false);
    }
  });
});

it('only the stories mode bundles the story page', () => {
  expect(Object.keys(buildInputs('production'))).toEqual(['main']);
  expect(Object.keys(buildInputs('development'))).toEqual(['main']);
  expect(Object.keys(buildInputs(STORIES_MODE)).sort()).toEqual(['main', 'stories']);
});
