/** @vitest-environment jsdom */
/**
 * Batch 11, tasks 11.2 to 11.4: the offline journal queue through the app,
 * against the REAL API and git (a local bare remote seeded from
 * fixtures/read-view and fixtures/journal-days) and a fake IndexedDB. Every
 * wait is on a signal (the queue's own state, a request's promise, the
 * screen), never on time (c03-flake.md).
 */
import { execFileSync } from 'node:child_process';
import { rmSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { appendTopic, appendUnderTopic, newJournalText } from '@org-roam-pocket/org';
import { act, cleanup, render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import type { JournalRequest, JournalResult, NotesApi } from '../src/api/client';
import { App, createApp } from '../src/App';
import { OfflineCache } from '../src/offline/cache';
import { JournalQueue } from '../src/offline/queue';
import { beginWrite } from '../src/editor/pending-saves';
import { QUEUE_EMPTY } from '../src/offline/QueueScreen';
import { ADD_INSTEAD, EDIT_OFFLINE } from '../src/read/NoteScreen';
import { CREATE_NEEDS_CONNECTION } from '../src/editor/create-note';
import { PERSISTENCE_TEXT } from '../src/shell/screens/SettingsScreen';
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
let now = new Date(2026, 11, 14, 9, 30);
const clock = () => now;
const WAIT = { timeout: 30_000 };
const hook = () => join(fx.remote.bare, 'hooks', 'pre-receive');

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
  now = new Date(2026, 11, 14, 9, 30);
  setOnline(true);
});
afterEach(async () => {
  cleanup();
  rmSync(hook(), { force: true });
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

const blob = (path: string): string | null => {
  try {
    return execFileSync('git', ['-C', fx.remote.bare, 'cat-file', 'blob', `main:${path}`], {
      encoding: 'utf8',
    });
  } catch {
    return null;
  }
};

/** The fixture API with every journal write kept (its promise, to await as a signal). */
function tracked(base: NotesApi = fx.api) {
  const pending: Promise<JournalResult>[] = [];
  const sent: JournalRequest[] = [];
  const api: NotesApi = {
    ...base,
    addToJournal(body) {
      sent.push(body);
      const p = (base.addToJournal as NonNullable<NotesApi['addToJournal']>)(body);
      pending.push(p);
      return p;
    },
  };
  return { api, sent, results: () => Promise.all(pending) };
}

function mount(hash: string, api: NotesApi = fx.api, queue = new JournalQueue(clock)) {
  act(() => {
    window.location.hash = hash;
  });
  const app = createApp(api, clock, false, { queue, cache: new OfflineCache(clock) });
  render(
    <ThemeProvider>
      <App app={app} />
    </ThemeProvider>,
  );
  return appReady().then(() => app);
}

/** Entries put on the device as an earlier session did (its queue, no app). */
async function queued(...texts: string[]): Promise<JournalQueue> {
  const q = new JournalQueue(clock);
  for (const text of texts) await q.add({ date: '2027-01-11', text });
  return q;
}

describe('spec: Flush triggers', () => {
  it('spec: iOS home-screen app (no background sync): the queue flushes on open', async () => {
    now = new Date(2027, 0, 6, 7, 0);
    const q = new JournalQueue(clock);
    const e = await q.add({ date: '2027-01-06', text: 'Frosty start\nPaths gritted.' });
    // Reopened: a new page on the same device.
    const t = tracked();
    const app = await mount('#/', t.api);
    await waitFor(() => expect(app.queue.snapshot().loaded).toBe(true));
    await waitFor(() => expect(app.queue.snapshot().entries).toEqual([]), WAIT);
    await t.results();
    expect(t.sent.map((r) => r.queueId)).toEqual([e.id]);
    expect(blob('journal/2027-01-06.org')).toBe(
      newJournalText('2027-01-06', { heading: 'Frosty start', body: 'Paths gritted.' }),
    );
  });

  it('returning to the foreground flushes', async () => {
    now = new Date(2027, 0, 7, 7, 0);
    const t = tracked();
    const app = await mount('#/', t.api);
    await waitFor(() => expect(app.queue.snapshot().loaded).toBe(true));
    await fx.settled();
    await app.queue.add({ date: '2027-01-07', text: 'Back again' });
    // (Added behind the app's back: nothing has flushed it yet.)
    expect(t.sent).toEqual([]);
    act(() => {
      Object.defineProperty(document, 'visibilityState', { value: 'visible', configurable: true });
      document.dispatchEvent(new Event('visibilitychange'));
    });
    await waitFor(() => expect(app.queue.snapshot().entries).toEqual([]), WAIT);
    await t.results();
    expect(blob('journal/2027-01-07.org')).toBe(
      newJournalText('2027-01-07', { heading: 'Back again' }),
    );
  });
});

describe('spec: Replay is idempotent', () => {
  it('spec: Crash after push (the client dies after the server confirmed; reopened, the text is not added twice)', async () => {
    now = new Date(2027, 0, 8, 7, 0);
    const q = new JournalQueue(clock);
    const e = await q.add({ date: '2027-01-08', text: 'Only once' });
    // The first session: the server writes and pushes, then the page dies
    // before the entry is cleared (the answer never reaches the queue).
    let confirmed: Promise<JournalResult> | null = null;
    const dying: NotesApi = {
      ...fx.api,
      addToJournal(body) {
        confirmed = (fx.api.addToJournal as NonNullable<NotesApi['addToJournal']>)(body);
        return confirmed.then(() => {
          throw new TypeError('Failed to fetch');
        });
      },
    };
    const first = await q.flush(dying);
    expect((await confirmed!) as JournalResult).toMatchObject({ kind: 'written' });
    expect(first).toMatchObject({ sent: 0, offline: true });
    const once = newJournalText('2027-01-08', { heading: 'Only once' });
    expect(blob('journal/2027-01-08.org')).toBe(once);
    // Reopened: a new queue reads the entry back from the device and replays it.
    const t = tracked();
    const app = await mount('#/', t.api);
    await waitFor(() => expect(app.queue.snapshot().loaded).toBe(true));
    await waitFor(() => expect(app.queue.snapshot().entries).toEqual([]), WAIT);
    const results = await t.results();
    expect(t.sent.map((r) => r.queueId)).toEqual([e.id]);
    expect(results.map((r) => r.kind)).toEqual(['already-applied']);
    expect(blob('journal/2027-01-08.org')).toBe(once);
  });
});

describe('spec: Failed replay surfaces', () => {
  it('spec: Push fails on flush (entries stay queued, the status shows Not synced, the detail lists them)', async () => {
    now = new Date(2027, 0, 9, 7, 0);
    writeFileSync(hook(), '#!/bin/sh\necho "pushes are closed" >&2\nexit 1\n', { mode: 0o755 });
    const q = new JournalQueue(clock);
    await q.add({ date: '2027-01-09', text: 'Held back' });
    await q.add({ date: '2027-01-09', text: 'Behind it' });
    const t = tracked();
    const app = await mount('#/', t.api, q);
    await waitFor(() => expect(app.queue.snapshot().entries[0]?.failure).toBeTruthy(), WAIT);
    await t.results();
    // One attempt, stopped at the first; no retry by itself.
    expect(t.sent).toHaveLength(1);
    expect(app.queue.snapshot().entries.map((e) => e.text)).toEqual(['Held back', 'Behind it']);
    expect(blob('journal/2027-01-09.org')).toBeNull();
    const user = userEvent.setup();
    const status = await screen.findAllByRole('button', { name: /^Sync status: Not synced/u });
    await user.click(status[0] as HTMLElement);
    expect(await screen.findByRole('heading', { name: 'Not synced' })).toBeTruthy();
    const listed = document.querySelectorAll('[data-queue-failed]');
    expect(listed).toHaveLength(1);
    expect(listed[0]?.textContent).toContain('Held back');
    // The remote accepts again: Retry now adds both, in order.
    rmSync(hook(), { force: true });
    await user.click(screen.getByRole('button', { name: 'Retry now' }));
    await waitFor(() => expect(app.queue.snapshot().entries).toEqual([]), WAIT);
    await t.results();
    expect(blob('journal/2027-01-09.org')).toBe(
      appendTopic(newJournalText('2027-01-09', { heading: 'Held back' }), { heading: 'Behind it' }),
    );
  });
});

describe('adding text never retries a failed head (review round 1, PH)', () => {
  it('new text queues behind it; nothing is sent until Retry or a lifecycle trigger', async () => {
    now = new Date(2027, 0, 9, 7, 0);
    writeFileSync(hook(), '#!/bin/sh\necho "pushes are closed" >&2\nexit 1\n', { mode: 0o755 });
    const q = new JournalQueue(clock);
    await q.add({ date: '2027-01-09', text: 'Held back' });
    const t = tracked();
    const app = await mount('#/', t.api, q);
    await waitFor(() => expect(app.queue.snapshot().entries[0]?.failure).toBeTruthy(), WAIT);
    await t.results();
    expect(t.sent).toHaveLength(1);
    const user = userEvent.setup();
    const field = await screen.findByRole('textbox', { name: 'New topic for today' }, WAIT);
    await user.click(field);
    await user.keyboard('Added later');
    await user.click(screen.getByRole('button', { name: 'Add to today' }));
    await waitFor(() => expect(app.queue.snapshot().entries).toHaveLength(2), WAIT);
    await new Promise<void>((r) => setTimeout(r, 50));
    await t.results();
    expect(t.sent).toHaveLength(1);
    rmSync(hook(), { force: true });
  });
});

describe('a trigger that waited for another write is not lost (review round 2, QF)', () => {
  it('a failed head: the foreground flush deferred by a write goes when that write ends', async () => {
    now = new Date(2027, 0, 10, 7, 0);
    writeFileSync(hook(), '#!/bin/sh\necho "pushes are closed" >&2\nexit 1\n', { mode: 0o755 });
    const q = new JournalQueue(clock);
    await q.add({ date: '2027-01-10', text: 'Waited for a write' });
    const t = tracked();
    const app = await mount('#/', t.api, q);
    await waitFor(() => expect(app.queue.snapshot().entries[0]?.failure).toBeTruthy(), WAIT);
    await t.results();
    expect(t.sent).toHaveLength(1);
    rmSync(hook(), { force: true });
    // Another write is out (a slow create); the app returns to the foreground.
    const end = beginWrite('note-save');
    act(() => {
      Object.defineProperty(document, 'visibilityState', { value: 'visible', configurable: true });
      document.dispatchEvent(new Event('visibilitychange'));
    });
    await new Promise<void>((r) => setTimeout(r, 50));
    expect(t.sent).toHaveLength(1);
    act(() => end());
    await waitFor(() => expect(app.queue.snapshot().entries).toEqual([]), WAIT);
    await t.results();
    expect(t.sent).toHaveLength(2);
    expect(blob('journal/2027-01-10.org')).toBe(
      newJournalText('2027-01-10', { heading: 'Waited for a write' }),
    );
  });
});

describe('spec: Queue durability and visibility', () => {
  it('spec: Delete a queued item (the list shows its text; deleted, the count goes down; never sent)', async () => {
    const q = await queued('Sample one', 'Sample two');
    const t = tracked();
    act(() => setOnline(false));
    const app = await mount('#/queue', t.api, q);
    const list = await screen.findByRole('list', { name: 'Queued journal text' });
    expect(within(list).getAllByRole('listitem')).toHaveLength(2);
    expect(list.textContent).toContain('Sample one');
    expect(
      screen.getAllByRole('button', { name: /^Sync status: 2 queued/u }).length,
    ).toBeGreaterThan(0);
    const user = userEvent.setup();
    await user.click(screen.getByRole('button', { name: 'Delete “Sample one”' }));
    await user.click(screen.getByRole('button', { name: 'Delete this text' }));
    await waitFor(() => expect(within(list).getAllByRole('listitem')).toHaveLength(1));
    expect(
      screen.getAllByRole('button', { name: /^Sync status: 1 queued/u }).length,
    ).toBeGreaterThan(0);
    expect(app.queue.snapshot().entries.map((e) => e.text)).toEqual(['Sample two']);
    // Back online, only the kept one is sent.
    act(() => setOnline(true));
    await waitFor(() => expect(app.queue.snapshot().entries).toEqual([]), WAIT);
    await t.results();
    expect(t.sent.map((r) => r.topic?.heading)).toEqual(['Sample two']);
    expect(await screen.findByText(QUEUE_EMPTY)).toBeTruthy();
  });

  it('Settings shows the storage answer asked with the first queued text', async () => {
    const persist = {
      persist: () => Promise.resolve(true),
      persisted: () => Promise.resolve(false),
    };
    const q = new JournalQueue(clock, persist as unknown as StorageManager);
    act(() => setOnline(false));
    await q.add({ date: '2027-01-10', text: 'Kept' });
    await waitFor(() => expect(q.snapshot().persistence).toBe('granted'));
    await mount('#/settings/offline', fx.api, q);
    const row = await waitFor(() => {
      const el = document.querySelector('[data-persistence]');
      if (!el) throw new Error('no row');
      return el;
    });
    expect(row.textContent).toBe(PERSISTENCE_TEXT.granted);
  });
});

describe('spec: Edit disabled offline / New offline', () => {
  it('spec: Add instead (the add-to-today field opens with the note link prefilled)', async () => {
    const id = fx.idOf('Compost basics');
    await mount(`#/note/${encodeURIComponent(id)}`);
    await screen.findByRole('heading', { level: 1, name: 'Compost basics' }, WAIT);
    act(() => setOnline(false));
    const user = userEvent.setup();
    await user.click(screen.getByRole('radio', { name: 'Edit' }));
    expect(await screen.findByText(EDIT_OFFLINE)).toBeTruthy();
    await user.click(screen.getByRole('button', { name: ADD_INSTEAD }));
    const field = (await screen.findByRole('textbox', {
      name: 'New topic for today',
    })) as HTMLTextAreaElement;
    expect(field.value).toBe(`[[id:${id}][Compost basics]] `);
  });

  it('spec: Create note offline (cards disabled with the reason; the journal shortcut stays enabled)', async () => {
    act(() => setOnline(false));
    await mount('#/new');
    expect(screen.getByText(CREATE_NEEDS_CONNECTION)).toBeTruthy();
    const journal = screen.getByRole('button', { name: /add a topic to today.s journal/iu });
    expect((journal as HTMLButtonElement).disabled).toBe(false);
  });

  it('an under-topic entry replays as the batch 9 write would have written it', async () => {
    now = new Date(2026, 11, 14, 20, 0);
    const path = 'journal/2026-12-14.org';
    const before = blob(path) as string;
    const t = tracked();
    const app = await mount('#/', t.api);
    await screen.findByText(/Hard frost overnight/u, {}, WAIT);
    act(() => setOnline(false));
    const user = userEvent.setup();
    await user.click(screen.getByRole('button', { name: 'More actions for “Kitchen”' }));
    await user.click(await screen.findByRole('button', { name: 'Add under' }));
    await user.keyboard('Stock{Shift>}{Enter}{/Shift}Bones simmering.');
    await user.click(screen.getByRole('button', { name: 'Add' }));
    await waitFor(() => expect(app.queue.snapshot().entries).toHaveLength(1));
    act(() => setOnline(true));
    await waitFor(() => expect(app.queue.snapshot().entries).toEqual([]), WAIT);
    await t.results();
    expect(blob(path)).toBe(
      appendUnderTopic(before, { ordinal: 3, line: '* Kitchen' }, 'Stock\nBones simmering.'),
    );
  });
});

describe('a heading of tags only (review round 2, QC)', () => {
  it('queued under it, its fallback is named from the line, and the replay is written', async () => {
    now = new Date(2026, 11, 21, 9, 0);
    const path = 'journal/2026-12-21.org';
    const before = `${newJournalText('2026-12-21', { heading: 'Weather' })}* :garden:\n`;
    await fx.remote.emacs.commit(path, before);
    await fx.app.inject({ method: 'POST', url: '/api/sync' });
    const t = tracked();
    const app = await mount('#/', t.api);
    const plus = await screen.findByRole('button', { name: 'More actions for “”' }, WAIT);
    await waitFor(() => expect((plus as HTMLButtonElement).disabled).toBe(false), WAIT);
    act(() => setOnline(false));
    const user = userEvent.setup();
    await user.click(plus);
    await user.click(await screen.findByRole('button', { name: 'Add under' }));
    await user.keyboard('Seedlings');
    await user.click(screen.getByRole('button', { name: 'Add' }));
    await waitFor(() => expect(app.queue.snapshot().entries).toHaveLength(1));
    expect(app.queue.snapshot().entries[0]?.under?.name).toBe(':garden:');
    act(() => setOnline(true));
    await waitFor(() => expect(app.queue.snapshot().entries).toEqual([]), WAIT);
    await t.results();
    expect(blob(path)).toBe(
      appendUnderTopic(before, { ordinal: 1, line: '* :garden:' }, 'Seedlings'),
    );
  });
});
