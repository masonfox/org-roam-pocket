/**
 * Task 5.2: `GET /api/search` against a fixture remote (a local bare
 * repository seeded from fixtures/read-view, or from generated invented
 * notes), with the full-text store under `<data dir>/cache` as in production.
 * Covers decision record AC8 to AC14.
 */
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, relative, resolve } from 'node:path';
import type { FastifyInstance } from 'fastify';
import { afterEach, describe, expect, it } from 'vitest';
import type { WriteAccess } from '../src/config';
import { NotesRepo } from '../src/git/repo';
import { ServedIndex } from '../src/notes';
import type { SearchResponse } from '../src/search/route';
import { FtsStore } from '../src/search/store';
import { buildApp, refreshIndex } from '../src/server';
import {
  APP_AUTHOR,
  BRANCH,
  FIXTURES,
  git,
  makeRemote,
  remoteHead,
  type Remote,
} from './bare-remote';

const READ_VIEW = join(FIXTURES, '..', 'read-view');
const WRITES_ON: WriteAccess = { enabled: true, keyFile: '/run/secrets/notes_deploy_key' };

let r: Remote | undefined;
let app: FastifyInstance | undefined;
let fts: FtsStore | undefined;
let repo: NotesRepo;
let index: ServedIndex;
let generated: string | undefined;

/**
 * `<root>/app` plays $DATA_DIR: the clone in `notes`, the cache in `cache`.
 * `afterClone` runs once the clone exists and before the first index build.
 */
async function start(fixtures = READ_VIEW, afterClone?: () => Promise<void>) {
  r = await makeRemote(fixtures);
  repo = new NotesRepo({
    dir: r.appDir,
    remote: r.bare,
    branch: BRANCH,
    author: APP_AUTHOR,
    canPush: true,
  });
  fts = FtsStore.open(join(r.appDir, '..', 'cache'), () => undefined);
  index = new ServedIndex(repo.dir, fts);
  await repo.ensureClone();
  await afterClone?.();
  await refreshIndex(repo, index, true);
  app = buildApp({ repo, index, writes: WRITES_ON });
  await app.ready();
}

afterEach(async () => {
  await app?.close();
  fts?.close();
  r?.cleanup();
  if (generated) rmSync(generated, { recursive: true, force: true });
  app = undefined;
  fts = undefined;
  r = undefined;
  generated = undefined;
});

async function search(q: string, extra = ''): Promise<{ status: number; body: SearchResponse }> {
  const res = await app!.inject({
    method: 'GET',
    url: `/api/search?q=${encodeURIComponent(q)}${extra}`,
  });
  return { status: res.statusCode, body: res.json() };
}

const marked = (hit: SearchResponse['groups'][number]['hits'][number]) =>
  hit.snippet.filter((s) => s.mark).map((s) => s.text.toLowerCase());

/** A directory of invented notes: `n` notes, each with `body`. */
function generate(n: number, body: (i: number) => string): string {
  generated = mkdtempSync(join(tmpdir(), 'orp-gen-'));
  mkdirSync(join(generated, 'permanent'));
  for (let i = 0; i < n; i++) {
    const id = `dddddddd-0000-4000-8000-${String(i).padStart(12, '0')}`;
    writeFileSync(
      join(generated, 'permanent', `generated_${String(i).padStart(3, '0')}.org`),
      `:PROPERTIES:\n:ID:       ${id}\n:END:\n#+title: Generated note ${i}\n\n${body(i)}\n`,
    );
  }
  return generated;
}

describe('GET /api/search', () => {
  it('groups by note, ordered, ≤3 marked snippets', async () => {
    await start();
    // One note with five matching sections of clearly separated relevance, one that mentions pumpkins once.
    await r!.emacs.commit(
      'permanent/pumpkin_patch.org',
      [
        ':PROPERTIES:',
        ':ID:       pumpkin-patch-test-id',
        ':END:',
        '#+title: Pumpkin patch',
        '',
        'All about the patch.',
        '',
        '* Bed 1',
        'Along the fence there is a single pumpkin seedling beside the beans, the chard, the leeks and the onions.',
        '* Giant pumpkins',
        ':PROPERTIES:',
        ':ID:       giant-pumpkins-test-id',
        ':END:',
        'Pumpkins, pumpkins, pumpkins.',
        '* Bed 3',
        'The far corner holds squash, melons, gourds, courgettes, cucumbers and, somewhere at the back, one pumpkin vine.',
        '* Bed 4',
        'Pumpkins grow here, pumpkins everywhere.',
        '* Bed 5',
        'Only carrots here.',
        '',
      ].join('\n'),
    );
    await r!.emacs.commit(
      'permanent/autumn_list.org',
      `:PROPERTIES:\n:ID:       autumn-list-test-id\n:END:\n#+title: Autumn list\n\nA long invented list of chores: rake leaves, mend the fence, store the hoses, clean the gutters, and maybe carve one pumpkin before the frost arrives in the garden.\n`,
    );
    await app!.inject({ method: 'POST', url: '/api/sync' });

    const { status, body } = await search('pumpkin');
    expect(status).toBe(200);
    expect(body.total).toBe(2);
    expect(body.groups.map((g) => g.title)).toEqual(['Pumpkin patch', 'Autumn list']);
    const [patch, list] = body.groups;
    expect(patch).toMatchObject({
      id: 'pumpkin-patch-test-id',
      type: 'note',
      file: 'permanent/pumpkin_patch.org',
    });
    expect(patch!.hits).toHaveLength(3);
    expect(list!.hits).toHaveLength(1);
    expect(list!.hits[0]).toMatchObject({ heading: null, headingIx: -1 });
    for (const g of body.groups) {
      // Each note appears once.
      expect(body.groups.filter((o) => o.id === g.id)).toHaveLength(1);
      for (const h of g.hits) {
        expect(marked(h).length).toBeGreaterThan(0);
        for (const m of marked(h)) expect(m.startsWith('pumpkin')).toBe(true);
        // Plain text segments, no markup and no sentinels.
        expect(h.snippet.map((s) => s.text).join('')).not.toMatch(/[<>\uE000\uE001]/u);
      }
    }
    // The three best sections, best first: the ID-bearing heading (title and body),
    // the file preamble (title only), then the denser of the body-only beds.
    expect(patch!.hits.map((h) => [h.heading, h.headingIx, h.nodeId])).toEqual([
      ['Giant pumpkins', 1, 'giant-pumpkins-test-id'],
      [null, -1, 'pumpkin-patch-test-id'],
      ['Bed 4', 3, 'pumpkin-patch-test-id'],
    ]);
  });

  it('spec: roadmap matches two notes', async () => {
    await start();
    const { status, body } = await search('roadmap');
    expect(status).toBe(200);
    expect(body.total).toBe(2);
    expect(body.groups.map((g) => g.title).sort()).toEqual([
      'Raised bed layout',
      'Seed starting indoors',
    ]);
    for (const g of body.groups) {
      expect(g.hits.length).toBeGreaterThanOrEqual(1);
      expect(marked(g.hits[0]!)).toContain('roadmap');
    }
    // The raised-bed hit is in the body of its first (only) heading, "Next season".
    const beds = body.groups.find((g) => g.title === 'Raised bed layout')!;
    expect(beds.hits[0]).toMatchObject({
      nodeId: beds.id,
      heading: 'Next season',
      headingIx: 0,
    });
    const seeds = body.groups.find((g) => g.title === 'Seed starting indoors')!;
    expect(seeds.hits[0]).toMatchObject({ heading: null, headingIx: -1, nodeId: seeds.id });
  });

  it('spec: more than 50 notes pages with total', async () => {
    await start(generate(60, (i) => `Lantern number ${i} hangs by the shed.`));
    const first = await search('lantern');
    expect(first.status).toBe(200);
    expect(first.body.total).toBe(60);
    expect(first.body.offset).toBe(0);
    expect(first.body.groups).toHaveLength(50);
    const second = await search('lantern', '&offset=50');
    expect(second.body.total).toBe(60);
    expect(second.body.offset).toBe(50);
    expect(second.body.groups).toHaveLength(10);
    const ids = [...first.body.groups, ...second.body.groups].map((g) => g.id);
    expect(new Set(ids).size).toBe(60);
    const small = await search('lantern', '&limit=7&offset=3');
    expect(small.body.groups.map((g) => g.id)).toEqual(ids.slice(3, 10));
    expect((await search('lantern', '&limit=51')).status).toBe(400);
    expect((await search('lantern', '&offset=-1')).status).toBe(400);
  });

  describe('hostile queries', () => {
    // [name, query, expectation]: 'short' = 200 tooShort; 'ok' = 200 searched; a number = that many notes.
    const HOSTILE: [string, string, 'short' | 'ok' | number][] = [
      ['double quote', '"', 'short'],
      ['star', '*', 'short'],
      ['NEAR', 'NEAR', 'ok'],
      ['NEAR group', 'NEAR(roadmap corner)', 'ok'],
      ['minus', '-', 'short'],
      ['negated word', '-roadmap', 2],
      ['colon', ':', 'short'],
      ['column filter', 'body:roadmap', 'ok'],
      ['unbalanced quotes', '"roadmap', 2],
      ['AND', 'roadmap AND', 'ok'],
      ['OR', 'roadmap OR seeds', 'ok'],
      ['NOT', 'NOT roadmap', 'ok'],
      ['parentheses', '(roadmap)', 2],
      ['empty', '', 'short'],
      ['whitespace only', '   \t  ', 'short'],
      ['one character', 'r', 'short'],
      ['1,000 characters', 'roadmap '.repeat(125), 'ok'],
      ['spec: Query with punctuation', '"no-dig": corner', 1],
    ];
    it.each(HOSTILE)('%s', async (_name, q, want) => {
      await start();
      const { status, body } = await search(q);
      expect(status).toBe(200);
      expect(Array.isArray(body.groups)).toBe(true);
      if (want === 'short') {
        expect(body).toMatchObject({ total: 0, groups: [], tooShort: true });
      } else {
        expect(body.tooShort).toBeUndefined();
        if (typeof want === 'number') expect(body.total).toBe(want);
      }
      if (q === '"no-dig": corner') {
        expect(body.groups[0]?.title).toBe('Raised bed layout');
        expect(marked(body.groups[0]!.hits[0]!)).toEqual(['no', 'dig', 'corner']);
      }
    });

    it('1,001 characters', async () => {
      await start();
      const { status, body } = await search('x'.repeat(1001));
      expect(status).toBe(400);
      expect(body).toEqual({ error: 'invalid request' });
    });
  });

  it('skips property drawers and keyword lines', async () => {
    await start();
    await r!.emacs.commit(
      'permanent/hidden_words.org',
      [
        ':PROPERTIES:',
        ':ID:       hidden-words-test-id',
        ':CUSTOM:   quillfeather',
        ':END:',
        '#+title: Hidden words',
        '#+description: inkwellword',
        '#+created: [2026-12-01 Tue]',
        '',
        'Visible body mentions parchment.',
        '',
        '* A heading',
        ':PROPERTIES:',
        ':HEADPROP: blotterword',
        ':END:',
        '#+caption: sealingwax',
        'Heading body mentions vellum.',
        '',
      ].join('\n'),
    );
    await app!.inject({ method: 'POST', url: '/api/sync' });
    for (const hidden of ['quillfeather', 'inkwellword', 'blotterword', 'sealingwax', 'headprop']) {
      expect((await search(hidden)).body.total, hidden).toBe(0);
    }
    for (const shown of ['parchment', 'vellum']) {
      expect((await search(shown)).body.total, shown).toBe(1);
    }
  });

  it('rebuilt after sync', async () => {
    await start();
    expect((await search('marigolds')).body.total).toBe(0);
    const head = await r!.emacs.commit(
      'permanent/marigolds.org',
      ':PROPERTIES:\n:ID:       marigolds-test-id\n:END:\n#+title: Companion planting\n\nMarigolds by the beans.\n',
    );
    // Not visible before the pull.
    expect((await search('marigolds')).body.total).toBe(0);
    const res = await app!.inject({ method: 'POST', url: '/api/sync' });
    expect(res.statusCode).toBe(200);
    const { body } = await search('marigolds');
    expect(body.total).toBe(1);
    expect(body.rev).toBe(head);
  });

  it('rebuilt after save', async () => {
    await start();
    const id = index.snapshot().nodes.find((n) => n.title === 'Raised bed layout')!.id;
    const note = (await app!.inject({ method: 'GET', url: `/api/notes/${id}` })).json();
    expect((await search('nasturtiums')).body.total).toBe(0);
    const res = await app!.inject({
      method: 'POST',
      url: `/api/notes/${id}/save`,
      payload: { text: `${note.text}\nEdge the paths with nasturtiums.\n`, baseRev: note.rev },
    });
    expect(res.statusCode).toBe(200);
    const { body } = await search('nasturtiums');
    expect(body.total).toBe(1);
    expect(body.groups[0]?.id).toBe(id);
    expect(body.rev).toBe(res.json().rev);
    expect(body.rev).toBe(await remoteHead(r!));
  });

  it('rev matches index', async () => {
    await start();
    const snap = (await app!.inject({ method: 'GET', url: '/api/index' })).json();
    const { body } = await search('roadmap');
    expect(body.rev).toBe(snap.rev);
    expect(body.rev).toBe(await remoteHead(r!));
    expect(index.ftsResult).toBe('rebuilt');
    // A refresh at the same commit reuses the stored index.
    await refreshIndex(repo, index, true);
    expect(index.ftsResult).toBe('reused');
    expect((await search('roadmap')).body.rev).toBe(snap.rev);
    // /healthz is unaffected by search.
    expect((await app!.inject({ method: 'GET', url: '/healthz' })).statusCode).toBe(200);
  });

  it('read-only: tree clean, remote unchanged, cache under DATA_DIR', async () => {
    // Snapshot before the first full-text build, so the checked interval spans a real rebuild.
    let status: string | undefined;
    let head = '';
    let remote = '';
    await start(READ_VIEW, async () => {
      status = await git(r!.appDir, ['status', '--porcelain', '--ignored']);
      head = await git(r!.appDir, ['rev-parse', 'HEAD']);
      remote = await remoteHead(r!);
    });
    expect(index.ftsResult).toBe('rebuilt');
    for (const q of ['roadmap', '"no-dig": corner', 'compost', 'NEAR', '*', 'x'.repeat(1000)]) {
      await search(q);
    }
    expect(status).toBe('');
    expect(await git(r!.appDir, ['status', '--porcelain', '--ignored'])).toBe('');
    expect(await git(r!.appDir, ['rev-parse', 'HEAD'])).toBe(head);
    expect(await remoteHead(r!)).toBe(remote);
    const dataDir = resolve(r!.appDir, '..');
    expect(fts!.path).toBe(join(dataDir, 'cache', 'fts.sqlite'));
    expect(relative(r!.appDir, fts!.path!).startsWith('..')).toBe(true);
  });

  it('is 503 for a cache the current index was not built with', async () => {
    await start();
    // A later start whose clone or build failed: the cache from before is still on disk.
    const unbuilt = new ServedIndex(repo.dir, fts!);
    const stale = buildApp({ repo, index: unbuilt, writes: WRITES_ON });
    try {
      for (const q of ['roadmap', 'x']) {
        const res = await stale.inject({ method: 'GET', url: `/api/search?q=${q}` });
        expect(res.statusCode).toBe(503);
      }
    } finally {
      await stale.close();
    }
    // A store that describes another commit than the served index is not searched either.
    expect((await search('roadmap')).status).toBe(200);
    fts!.sync('f'.repeat(40), [], []);
    expect((await search('roadmap')).status).toBe(503);
    expect((await search('x')).status).toBe(503);
  });

  it('is 503 without FTS5 and /healthz stays 200', async () => {
    await start();
    fts!.close(); // stands in for a Node build without FTS5
    expect((await app!.inject({ method: 'GET', url: '/api/search?q=roadmap' })).statusCode).toBe(
      503,
    );
    expect((await app!.inject({ method: 'GET', url: '/healthz' })).statusCode).toBe(200);
  });
});
