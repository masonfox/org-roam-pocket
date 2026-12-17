/** @vitest-environment jsdom */
/**
 * Batch 11, task 11.1: reading with no connection, against the REAL API (a
 * local bare remote seeded from fixtures/read-view and fixtures/journal-days)
 * and a fake IndexedDB. "Offline" is the fixture API's dropped connection
 * (every request rejects like fetch does) plus `navigator.onLine` false.
 * Each app is a fresh mount: what it shows offline comes from the device,
 * never from the previous app's memory. Waits are on signals (the copy in
 * IndexedDB, the screen), never on time.
 */
import { act, cleanup, render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { ApiError, type NotesApi } from '../src/api/client';
import { App, createApp } from '../src/App';
import { NotCachedError, OfflineCache, withOfflineCache } from '../src/offline/cache';
import { DRAFT_WAITS_OFFLINE, NOT_CACHED, NOT_CACHED_DETAIL } from '../src/read/NoteScreen';
import { sectionUnsaved, TODAY_OFFLINE } from '../src/journal/TodayScreen';
import { CONFLICT_NEEDS_CONNECTION } from '../src/sync/ConflictScreen';
import { readDraft, writeDraft } from '../src/editor/drafts';
import {
  appReady,
  installDialogPolyfill,
  installFakeIdb,
  installMatchMedia,
  type FakeDarkQuery,
} from '../src/test-utils';
import { ThemeProvider } from '../src/theme/ThemeProvider';
import { JOURNAL_DAYS, READ_VIEW, startFixtureApi, type FixtureApi } from './fixture-api';

let fx: FixtureApi;
let mq: FakeDarkQuery;
let restoreDialog: () => void;
let idb: Awaited<ReturnType<typeof installFakeIdb>>;
const now = new Date(2026, 11, 14, 9, 30);
const WAIT = { timeout: 30_000 };

beforeAll(async () => {
  fx = await startFixtureApi([READ_VIEW, JOURNAL_DAYS]);
});
afterAll(async () => {
  await fx.close();
});
beforeEach(async () => {
  window.localStorage.clear();
  mq = installMatchMedia(false);
  restoreDialog = installDialogPolyfill();
  idb = await installFakeIdb();
  setOnline(true);
});
afterEach(async () => {
  cleanup();
  fx.setOffline(false);
  await fx.settled();
  await idb.restore();
  mq.restore();
  restoreDialog();
  setOnline(true);
  window.location.hash = '';
});

function setOnline(on: boolean) {
  Object.defineProperty(navigator, 'onLine', { value: on, configurable: true });
  window.dispatchEvent(new Event(on ? 'online' : 'offline'));
}

function goOffline() {
  fx.setOffline(true);
  act(() => setOnline(false));
}

async function mount(hash: string, cache = new OfflineCache(() => now)) {
  act(() => {
    window.location.hash = hash;
  });
  const app = createApp(fx.api, () => now, false, { cache });
  render(
    <ThemeProvider>
      <App app={app} />
    </ThemeProvider>,
  );
  await appReady();
  return { app, cache };
}

const noteHash = (title: string) => `#/note/${encodeURIComponent(fx.idOf(title))}`;

/** Opens the app online once and waits for the device's copy of the notes. */
async function syncCopy(hash = noteHash('Pat Sample')) {
  const { cache } = await mount(hash);
  await waitFor(async () => {
    if (!(await cache.copyMeta())) throw new Error('no copy yet');
  }, WAIT);
  await fx.settled();
  cleanup();
  return cache;
}

describe('spec: Offline read cache', () => {
  it('spec: Airplane mode read (a cached note, then a link to a note never opened, both "From cache")', async () => {
    await syncCopy();
    goOffline();
    await mount(noteHash('Pat Sample'));
    expect(await screen.findByRole('heading', { level: 1, name: 'Pat Sample' }, WAIT)).toBeTruthy();
    expect(document.querySelector('[data-from-cache]')?.textContent).toMatch(
      /^From cache · saved on this device/u,
    );
    // Backlinks come with it.
    expect(document.querySelector('[data-backlinks]')?.textContent).toContain(
      'A Sample Garden Book',
    );
    const body = document.querySelector('[data-note-body]') as HTMLElement;
    const user = userEvent.setup();
    await user.click(within(body).getByRole('link', { name: 'compost' }));
    expect(
      await screen.findByRole('heading', { level: 1, name: 'Compost basics' }, WAIT),
    ).toBeTruthy();
    expect(document.querySelector('[data-from-cache]')?.textContent).toMatch(/^From cache/u);
  });

  it('spec: Not yet cached (a link to a note added after the last sync says it is not available offline)', async () => {
    await syncCopy();
    goOffline();
    await mount('#/note/note-added-after-sync');
    expect(await screen.findByText(NOT_CACHED, {}, WAIT)).toBeTruthy();
    expect(screen.getByText(NOT_CACHED_DETAIL)).toBeTruthy();
  });

  it('Today offline: the day reads from the device, with the offline sentence', async () => {
    await syncCopy('#/');
    goOffline();
    await mount('#/');
    expect(await screen.findByText(/Hard frost overnight/u, {}, WAIT)).toBeTruthy();
    expect(screen.getByText(TODAY_OFFLINE)).toBeTruthy();
  });

  it('Find offline: full text from the device copy, marked "From cache"', async () => {
    const cache = await syncCopy();
    const found = await cache.search('compost', 0);
    expect(found?.groups.map((g) => g.title)).toContain('Compost basics');
    expect(found?.fromCache).toBeTruthy();
    goOffline();
    const api = withOfflineCache(fx.api, cache);
    const res = await api.search('compost', 0);
    expect(res.fromCache).toBe(found?.fromCache);
    expect(res.groups.map((g) => g.title)).toContain('Compost basics');
  });
});

describe('the device copy is for display only (review round 1, PC)', () => {
  it('getNote (save checks, reconciliation, conflicts) never answers from the device', async () => {
    const cache = new OfflineCache(() => now);
    const id = fx.idOf('Pat Sample');
    await cache.putNote(await fx.api.getNote(id));
    const offline = withOfflineCache(
      { ...fx.api, getNote: () => Promise.reject(new TypeError('Failed to fetch')) } as NotesApi,
      cache,
    );
    await expect(offline.getNote(id)).rejects.toBeInstanceOf(TypeError);
    expect((await offline.readNote!(id)).fromCache).toBeTruthy();
  });

  it('a device-only conflict opened offline waits for the server; Keep shows only after a network read', async () => {
    await syncCopy();
    const id = fx.idOf('Pat Sample');
    const note = await fx.api.getNote(id);
    writeDraft(localStorage, {
      v: 1,
      noteId: id,
      file: note.file,
      baseRev: note.rev,
      baseText: note.text,
      text: `${note.text}Only on this device.\n`,
      updatedAt: 1,
      conflictId: `local:${note.rev}`,
      gen: 1,
      writer: 'this-writer',
    });
    goOffline();
    await mount(`#/conflict/note:${id}`);
    expect(await screen.findByText(CONFLICT_NEEDS_CONNECTION, {}, WAIT)).toBeTruthy();
    expect(screen.queryByRole('button', { name: /^Keep / })).toBeNull();
    fx.setOffline(false);
    act(() => setOnline(true));
    const keep = await screen.findByRole('button', { name: /^Keep (?!mine)/ }, WAIT);
    expect((keep as HTMLButtonElement).disabled).toBe(false);
  });
});

describe('a conflict read that fails while online (review round 2, QE)', () => {
  it('is not read again by itself; Retry reads once more', async () => {
    const id = fx.idOf('Pat Sample');
    const note = await fx.api.getNote(id);
    writeDraft(localStorage, {
      v: 1,
      noteId: id,
      file: note.file,
      baseRev: note.rev,
      baseText: note.text,
      text: `${note.text}Only on this device.\n`,
      updatedAt: 1,
      conflictId: `local:${note.rev}`,
      gen: 1,
      writer: 'this-writer',
    });
    // The browser says online; the API cannot be reached.
    fx.setOffline(true);
    let reads = 0;
    const api: NotesApi = {
      ...fx.api,
      getNote: (n, signal) => {
        if (n === id) reads += 1;
        // A real network takes a moment to fail (the screen shows Loading meanwhile).
        return new Promise<void>((r) => setTimeout(r, 20)).then(() => fx.api.getNote(n, signal));
      },
    };
    act(() => {
      window.location.hash = `#/conflict/note:${id}`;
    });
    render(
      <ThemeProvider>
        <App app={createApp(api, () => now, false, { cache: new OfflineCache(() => now) })} />
      </ThemeProvider>,
    );
    await appReady();
    expect(await screen.findByText(CONFLICT_NEEDS_CONNECTION, {}, WAIT)).toBeTruthy();
    await new Promise<void>((r) => setTimeout(r, 300));
    const settledReads = reads;
    expect(settledReads).toBeLessThanOrEqual(2);
    await new Promise<void>((r) => setTimeout(r, 300));
    expect(reads).toBe(settledReads);
    fx.setOffline(false);
    await userEvent.setup().click(screen.getByRole('button', { name: 'Retry' }));
    expect(await screen.findByRole('button', { name: /^Keep (?!mine)/ }, WAIT)).toBeTruthy();
    expect(reads).toBe(settledReads + 1);
  });
});

describe('a restored draft offline (review round 1, PE)', () => {
  it('Read: the draft waits, shown, not editable; it opens in the editor once online', async () => {
    await syncCopy();
    const id = fx.idOf('Pat Sample');
    const note = await fx.api.getNote(id);
    writeDraft(localStorage, {
      v: 1,
      noteId: id,
      file: note.file,
      baseRev: note.rev,
      baseText: note.text,
      text: `${note.text}Typed before going offline.\n`,
      updatedAt: 1,
      gen: 1,
      writer: 'this-writer',
    });
    goOffline();
    await mount(noteHash('Pat Sample'));
    expect(await screen.findByText(DRAFT_WAITS_OFFLINE, {}, WAIT)).toBeTruthy();
    expect(document.querySelector('.cm-editor')).toBeNull();
    fx.setOffline(false);
    act(() => setOnline(true));
    await waitFor(() => {
      if (!document.querySelector('.cm-editor')) throw new Error('no editor yet');
    }, WAIT);
    expect(document.querySelector('.cm-content')?.textContent).toContain(
      'Typed before going offline.',
    );
  }, 30_000);

  it('Today: a section draft waits offline (the pencils wait, no field opens)', async () => {
    await syncCopy('#/');
    const note = await fx.api.getNote('2026-12-14');
    writeDraft(localStorage, {
      v: 1,
      noteId: note.id,
      file: note.file,
      baseRev: note.rev,
      baseText: note.text,
      text: note.text.replace('Leek and potato soup', 'Leek soup'),
      updatedAt: 1,
      gen: 1,
      writer: 'this-writer',
    });
    goOffline();
    await mount('#/');
    expect(await screen.findByText(sectionUnsaved('Kitchen'), {}, WAIT)).toBeTruthy();
    expect(document.querySelector('[data-section-editor]')).toBeNull();
    fx.setOffline(false);
    act(() => setOnline(true));
    await waitFor(() => {
      if (!document.querySelector('[data-section-editor]')) throw new Error('no field yet');
    }, WAIT);
  });
});

describe('a cached copy never deletes a draft (review round 2, QA)', () => {
  it('Read: a draft equal to the device copy (but not the server) survives offline and opens online', async () => {
    await syncCopy(noteHash('Raised bed layout'));
    const id = fx.idOf('Raised bed layout');
    const before = await fx.api.getNote(id);
    // The server moves on (an edit elsewhere); the device copy keeps the old text.
    const saved = await fx.api.saveNote(id, {
      text: `${before.text}Edited elsewhere.\n`,
      baseRev: before.rev,
      device: 'Browser',
    });
    expect(saved.kind).toBe('saved');
    await fx.settled();
    const after = await fx.api.getNote(id);
    // The draft reverses that edit: its text is the device copy's.
    writeDraft(localStorage, {
      v: 1,
      noteId: id,
      file: after.file,
      baseRev: after.rev,
      baseText: after.text,
      text: before.text,
      updatedAt: 1,
      gen: 1,
      writer: 'this-writer',
    });
    goOffline();
    await mount(noteHash('Raised bed layout'));
    await waitFor(() => {
      if (!document.querySelector('[data-from-cache]')) throw new Error('no copy shown yet');
    }, WAIT);
    expect(readDraft(localStorage, id)?.text).toBe(before.text);
    fx.setOffline(false);
    act(() => setOnline(true));
    await waitFor(() => {
      if (!document.querySelector('.cm-editor')) throw new Error('no editor yet');
    }, WAIT);
    expect(readDraft(localStorage, id)?.text).toBe(before.text);
  }, 30_000);

  it('Today: a day draft equal to the device copy is kept offline', async () => {
    await syncCopy('#/');
    const note = await fx.api.getNote('2026-12-14');
    writeDraft(localStorage, {
      v: 1,
      noteId: note.id,
      file: note.file,
      baseRev: note.rev,
      baseText: note.text.replace('Leek and potato soup', 'Leek soup'),
      text: note.text,
      updatedAt: 1,
      gen: 1,
      writer: 'this-writer',
    });
    goOffline();
    await mount('#/');
    expect(await screen.findByText(TODAY_OFFLINE, {}, WAIT)).toBeTruthy();
    // The day itself has rendered from the device copy (the draft check ran).
    expect(await screen.findByText(/Leek and potato soup/u, {}, WAIT)).toBeTruthy();
    expect(readDraft(localStorage, note.id)?.text).toBe(note.text);
  });
});

describe('the device caches (11.1)', () => {
  it('only a request with no answer is answered from the device: HTTP errors are not', async () => {
    const cache = new OfflineCache(() => now);
    const failing = (err: unknown): NotesApi =>
      ({
        ...fx.api,
        getNote: () => Promise.reject(err),
        search: () => Promise.reject(err),
      }) as NotesApi;
    const id = fx.idOf('Pat Sample');
    await cache.putNote(await fx.api.getNote(id));
    await expect(
      withOfflineCache(failing(new ApiError(404, 'x')), cache).getNote(id),
    ).rejects.toBeInstanceOf(ApiError);
    const fromDevice = await withOfflineCache(failing(new TypeError('Failed to fetch')), cache)
      .readNote!(id);
    expect(fromDevice.title).toBe('Pat Sample');
    expect(fromDevice.fromCache).toBeTruthy();
    await expect(
      withOfflineCache(failing(new TypeError('Failed to fetch')), cache).readNote!('missing-id'),
    ).rejects.toBeInstanceOf(NotCachedError);
    // No copy on the device: full text needs a connection.
    await expect(
      withOfflineCache(failing(new TypeError('Failed to fetch')), cache).search('compost', 0),
    ).rejects.toBeInstanceOf(NotCachedError);
  });

  it('size limits (OPEN ITEM): the note cache keeps the most recent; the copy leaves out files past its limit', async () => {
    let t = now.getTime();
    const cache = new OfflineCache(() => new Date((t += 1000)), { notes: 2, chars: 400 });
    const ids = ['Pat Sample', 'Compost basics', 'Raised bed layout'].map((n) => fx.idOf(n));
    for (const id of ids) await cache.putNote(await fx.api.getNote(id));
    const kept = await Promise.all(ids.map((id) => cache.note(id)));
    expect(kept.map((n) => n?.title ?? null)).toEqual([
      null,
      'Compost basics',
      'Raised bed layout',
    ]);
    const copy = await fx.api.offlineCopy!();
    await cache.storeCopy(copy);
    const meta = await cache.copyMeta();
    expect(meta?.skipped).toBeGreaterThan(0);
    expect((meta?.files ?? 0) + (meta?.skipped ?? 0)).toBe(Object.keys(copy.files).length);
  });

  it('no IndexedDB on the device: nothing is fetched for a copy, reads stay network-only', async () => {
    await idb.restore();
    const cache = new OfflineCache(() => now);
    const before = fx.calls.length;
    await cache.refreshCopy(fx.api, 'any-rev');
    expect(fx.calls.slice(before).filter((c) => c.url.startsWith('/api/offline'))).toEqual([]);
    expect(await cache.note(fx.idOf('Pat Sample'))).toBeNull();
    idb = await installFakeIdb();
  });
});
