/** @vitest-environment jsdom */
/**
 * Batch 10 through the whole app with live sync on, against a real fixture
 * API and a local bare remote: an Emacs edit appears after a pull (10.3), a
 * failing push shows the error toast with Retry and Not synced survives a
 * reload without a silent retry (10.3), the conflict view opens from the
 * status and its routes reload (10.2), Keep the other side offers Undo, and
 * the blocked banner (Q94). Every wait is on a signal (a request settling),
 * never on a time limit for real git.
 */
import { execFileSync } from 'node:child_process';
import { rmSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { focusManager } from '@tanstack/react-query';
import { act, cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { EditorView } from '@codemirror/view';
import userEvent from '@testing-library/user-event';
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import type { NotesApi, SyncOutcome } from '../src/api/client';
import { App, createApp } from '../src/App';
import { markOpenedEntry } from '../src/shell/history';
import { TOAST_MS } from '../src/components/Toast';
import { draftKey, keptKey, unhideDraft, writeDraft, type Draft } from '../src/editor/drafts';
import { PUSH_FAILED } from '../src/sync/useSync';
import { appReady, installMatchMedia, type FakeDarkQuery } from '../src/test-utils';
import { ThemeProvider } from '../src/theme/ThemeProvider';
import { READ_VIEW, startFixtureApi, type FixtureApi } from './fixture-api';

let mq: FakeDarkQuery;
let fx: FixtureApi;

beforeAll(async () => {
  fx = await startFixtureApi(READ_VIEW);
});
afterAll(async () => {
  await fx.close();
});
beforeEach(() => {
  window.localStorage.clear();
  mq = installMatchMedia(false);
  focusManager.setFocused(true);
});
afterEach(async () => {
  cleanup();
  await fx.settled();
  mq.restore();
  focusManager.setFocused(undefined);
  window.location.hash = '';
});

const COMPOST = 'permanent/compost_basics.org';
const BEDS = 'permanent/raised_beds.org';
const SEEDS = 'permanent/seed_starting.org';

/** The live app (`createApp(api, clock, live = true)`), as `main.tsx` makes it. */
async function openLive(hash: string, api: NotesApi = fx.api) {
  act(() => {
    window.location.hash = hash;
    markOpenedEntry();
  });
  render(
    <ThemeProvider>
      <App app={createApp(api, undefined, true)} />
    </ThemeProvider>,
  );
  await appReady();
}

/** Waits until every request the app started has been answered. */
const settled = () =>
  act(async () => {
    await fx.settled();
  });

/** The status every indicator on the screen shows (header and sidebar agree). */
function statusShown(): string {
  const kinds = new Set(
    [...document.querySelectorAll('[data-status]')].map((e) => e.getAttribute('data-status')),
  );
  expect(kinds.size).toBe(1);
  return [...kinds][0]!;
}

const idOf = async (file: string) =>
  (await fx.api.getIndex()).nodes.find((n) => n.level === 0 && n.file === file)!.id;
const blob = (file: string) =>
  execFileSync('git', ['-C', fx.remote.bare, 'show', `main:${file}`], { encoding: 'utf8' });

/** Bodies of the app's `POST /api/sync` requests so far. */
const syncBodies = () =>
  fx.calls
    .filter((c) => c.method === 'POST' && c.url.endsWith('/api/sync'))
    .map((c) => JSON.parse(String(c.body ?? 'null')) as { push?: boolean } | null);

describe('pull (task 10.3)', () => {
  it('spec: Emacs edit appears: a note open in Read mode shows the upstream change after a pull', async () => {
    const id = await idOf(COMPOST);
    await openLive(`#/note/${id}`);
    expect(await screen.findByRole('heading', { name: 'Compost basics' })).toBeTruthy();
    await settled();
    expect(screen.queryByText(/patient/)).toBeNull();
    const text = blob(COMPOST).replace('Compost is /slow/ cooking', 'Compost is /patient/ cooking');
    await fx.remote.emacs.commit(COMPOST, text);
    // Back to the foreground: the pull runs (Query's focus refetch), then the note follows.
    act(() => focusManager.setFocused(false));
    act(() => focusManager.setFocused(true));
    await settled();
    await waitFor(() => expect(screen.getByText(/patient/)).toBeTruthy());
    // Pulls never push.
    expect(syncBodies().every((b) => b?.push === false)).toBe(true);
    expect(statusShown()).toBe('saved');
  });
});

describe('push failure (task 10.3)', () => {
  const hook = () => join(fx.remote.bare, 'hooks', 'pre-receive');
  afterEach(() => rmSync(hook(), { force: true }));

  it('spec: Error toast with retry: Not synced survives a reload without a silent retry; Retry now and the toast Retry push', async () => {
    // The remote refuses pushes (a local bare remote with a failing hook).
    writeFileSync(hook(), '#!/bin/sh\necho "pushes are closed" >&2\nexit 1\n', { mode: 0o755 });
    const id = await idOf(SEEDS);
    const note = await fx.api.getNote(id);
    const mine = `${note.text}A line saved while the remote refused pushes.\n`;
    // Saved before the "reload": committed on the server, not pushed.
    expect(
      await fx.api.saveNote(id, { text: mine, baseRev: note.rev, device: 'Browser' }),
    ).toMatchObject({ kind: 'not-synced' });
    const syncsBefore = syncBodies().length;

    await openLive('#/settings/sync');
    await settled();
    expect(statusShown()).toBe('not-synced');
    const row = (term: string) =>
      screen.getByText(term, { selector: 'dt' }).nextElementSibling!.textContent;
    expect(row('Not pushed')).toBe('1');
    // Opening pulled but sent nothing (rule 7: no silent retry).
    expect(
      syncBodies()
        .slice(syncsBefore)
        .every((b) => b?.push === false),
    ).toBe(true);
    expect(blob(SEEDS)).toBe(note.text);

    // The Not synced detail, from the status.
    const user = userEvent.setup();
    await user.click(screen.getAllByRole('button', { name: /Sync status: Not synced/ })[0]!);
    expect(await screen.findByRole('heading', { name: 'Not synced' })).toBeTruthy();
    expect(screen.getByText(SEEDS)).toBeTruthy();
    expect(screen.getByText('The repository rejected the push.')).toBeTruthy();

    // Retry now with the remote still refusing: the toast with Retry appears.
    await user.click(screen.getByRole('button', { name: 'Retry now' }));
    await settled();
    expect(await screen.findByText(PUSH_FAILED)).toBeTruthy();
    expect(statusShown()).toBe('not-synced');
    expect(blob(SEEDS)).toBe(note.text);

    // The remote accepts again: the toast's Retry pushes, and the status returns to Saved.
    rmSync(hook(), { force: true });
    await user.click(screen.getByRole('button', { name: 'Retry' }));
    await settled();
    await waitFor(() => expect(statusShown()).toBe('saved'));
    expect(blob(SEEDS)).toBe(mine);
    expect(screen.queryByText(PUSH_FAILED)).toBeNull();
    expect(await screen.findByText('Everything is synced.')).toBeTruthy();
  });
});

describe('conflict view (task 10.2)', () => {
  /** Emacs and this device change the same line of `file`: a server conflict record. */
  async function makeConflict(file: string, word: string) {
    const id = await idOf(file);
    const note = await fx.api.getNote(id);
    const line = note.text.split('\n').findIndex((l) => l.startsWith('#+title:'));
    const edit = (tag: string) =>
      note.text
        .split('\n')
        .map((l, i) => (i === line ? `${l} ${tag}` : l))
        .join('\n');
    const theirs = edit(`${word}-theirs`);
    const mine = edit(`${word}-mine`);
    await fx.remote.emacs.commit(file, theirs);
    const res = await fx.api.saveNote(id, { text: mine, baseRev: note.rev, device: 'Browser' });
    expect(res.kind).toBe('conflict');
    return { id, mine, theirs, conflictId: res.kind === 'conflict' ? res.conflictId : '' };
  }

  it('opens from the status; Keep the other side offers Undo; Keep mine commits mine; the route reloads', async () => {
    const c = await makeConflict(BEDS, 'one');
    await openLive('#/');
    await settled();
    expect(statusShown()).toBe('conflict');
    const user = userEvent.setup();
    await user.click(screen.getAllByRole('button', { name: /Sync status: Conflict/ })[0]!);
    expect(
      await screen.findByText(/This note changed in Emacs · desktop while you were editing/),
    ).toBeTruthy();
    expect(window.location.hash).toBe(`#/conflict/${c.conflictId}`);

    // Keep the other side: the note shows, with a 4 s toast offering Undo.
    await user.click(screen.getByRole('button', { name: 'Keep Emacs · desktop' }));
    expect(await screen.findByText('Kept Emacs · desktop.')).toBeTruthy();
    expect(window.location.hash).toMatch(new RegExp(`^#/note/${c.id}`));
    await user.click(screen.getByRole('button', { name: 'Undo' }));
    expect(await screen.findByRole('button', { name: 'Keep mine' })).toBeTruthy();
    expect(blob(BEDS)).toBe(c.theirs);

    // A reload on the conflict's address opens the view again.
    cleanup();
    await openLive(`#/conflict/${c.conflictId}`);
    await user.click(await screen.findByRole('button', { name: 'Keep mine' }));
    await settled();
    await waitFor(() => expect(window.location.hash).toMatch(new RegExp(`^#/note/${c.id}`)));
    expect(blob(BEDS)).toBe(c.mine);
    await waitFor(() => expect(statusShown()).toBe('saved'));
    expect(await fx.api.listConflicts!()).toEqual([]);
  });

  it('an unknown conflict address shows that it is no longer open', async () => {
    await openLive('#/conflict/c-none');
    expect(await screen.findByText('This conflict is no longer open.')).toBeTruthy();
  });
});

describe('blocked (Q94)', () => {
  it('shows the banner and still serves notes read-only', async () => {
    const api: NotesApi = {
      ...fx.api,
      syncDetails: async (signal) => ({
        ...(await fx.api.syncDetails!(signal)),
        blocked: { error: 'blocked', message: 'The notes checkout needs attention.' },
      }),
      sync: async (): Promise<SyncOutcome> => ({
        kind: 'not-synced',
        message: 'The notes checkout needs attention.',
        details: null,
      }),
    };
    const id = await idOf(COMPOST);
    await openLive(`#/note/${id}`, api);
    expect(await screen.findByRole('heading', { name: 'Compost basics' })).toBeTruthy();
    await settled();
    const banner = await screen.findByRole('note');
    expect(banner.getAttribute('data-banner')).toBe('blocked');
    expect(banner.textContent).toBe(
      'The server needs attention, so saving is paused. You can still read your notes.',
    );
  });
});

/**
 * The toast's 4-second timer under the test's control: `expire()` runs the
 * pending toast timeouts now (every other timer is real).
 */
function toastClock() {
  const pending: (() => void)[] = [];
  const real = window.setTimeout.bind(window);
  const spy = vi.spyOn(window, 'setTimeout').mockImplementation(((
    fn: () => void,
    ms?: number,
    ...rest: unknown[]
  ) => {
    if (ms === TOAST_MS) {
      pending.push(fn);
      return 0;
    }
    return real(fn, ms, ...rest);
  }) as typeof window.setTimeout);
  return {
    pending: () => pending.length,
    expire: () =>
      act(() => {
        for (const fn of pending.splice(0)) fn();
      }),
    restore: () => spy.mockRestore(),
  };
}

/** Emacs and this device change the same line of `file`: a server conflict record. */
async function serverConflict(file: string, word: string) {
  const id = await idOf(file);
  const note = await fx.api.getNote(id);
  const line = note.text.split('\n').findIndex((l) => l.startsWith('#+title:'));
  const edit = (tag: string) =>
    note.text
      .split('\n')
      .map((l, i) => (i === line ? `${l} ${tag}` : l))
      .join('\n');
  const theirs = edit(`${word}-theirs`);
  const mine = edit(`${word}-mine`);
  await fx.remote.emacs.commit(file, theirs);
  const res = await fx.api.saveNote(id, { text: mine, baseRev: note.rev, device: 'Browser' });
  expect(res.kind).toBe('conflict');
  const conflictId = res.kind === 'conflict' ? res.conflictId : '';
  return { id, note, mine, theirs, conflictId };
}

describe('round 1: Keep the other side', () => {
  let clock: ReturnType<typeof toastClock> | null = null;
  afterEach(async () => {
    clock?.restore();
    clock = null;
    // Leave no record behind for the next test.
    for (const c of (await fx.api.listConflicts!()) ?? []) {
      const r = await fx.api.getConflict!(c.id);
      await fx.api.discardConflict!(c.id, { path: r.path, theirsRev: r.theirsRev });
    }
  });

  it('JA: a server-only conflict leaves an independent pending draft of the same note alone, after the Undo window too', async () => {
    const c = await serverConflict(BEDS, 'ja1');
    // Newer typing kept on this device, not the conflict's (no conflictId).
    const independent: Draft = {
      v: 1,
      noteId: c.id,
      file: BEDS,
      baseRev: c.note.rev,
      baseText: c.note.text,
      text: `${c.note.text}Newer typing on this device.\n`,
      updatedAt: 5,
      notSynced: true,
      gen: 3,
      writer: 'another-writer',
    };
    writeDraft(localStorage, independent);
    clock = toastClock();
    await openLive(`#/conflict/${c.conflictId}`);
    const user = userEvent.setup();
    await user.click(await screen.findByRole('button', { name: 'Keep Emacs · desktop' }));
    expect(await screen.findByText('Kept Emacs · desktop.')).toBeTruthy();
    expect((JSON.parse(localStorage.getItem(draftKey(c.id)) ?? 'null') as Draft | null)?.text).toBe(
      independent.text,
    );
    await clock.expire();
    await settled();
    await waitFor(async () => expect(await fx.api.listConflicts!()).toEqual([]));
    // Still the independent text, still owed (the note's editor may take it over as its own).
    const stored = JSON.parse(localStorage.getItem(draftKey(c.id))!) as Draft;
    expect(stored).toMatchObject({ text: independent.text, notSynced: true });
    expect(stored.conflictId).toBeUndefined();
  });

  it('JA: Undo never overwrites a newer draft another writer stored during the window', async () => {
    const c = await serverConflict(SEEDS, 'ja2');
    const shown: Draft = {
      v: 1,
      noteId: c.id,
      file: SEEDS,
      baseRev: c.note.rev,
      baseText: c.note.text,
      text: c.mine,
      updatedAt: 1,
      conflictId: c.conflictId,
      gen: 1,
      writer: 'this-writer',
    };
    writeDraft(localStorage, shown);
    clock = toastClock();
    await openLive(`#/conflict/${c.conflictId}`);
    const user = userEvent.setup();
    await user.click(await screen.findByRole('button', { name: 'Keep Emacs · desktop' }));
    expect(await screen.findByText('Kept Emacs · desktop.')).toBeTruthy();
    const newer: Draft = {
      ...shown,
      text: `${c.theirs}Typed after keeping the other side.\n`,
      updatedAt: 9,
      gen: 2,
      writer: 'another-writer',
    };
    delete newer.conflictId;
    writeDraft(localStorage, newer);
    await user.click(screen.getByRole('button', { name: 'Undo' }));
    // The newer text stays (the note's editor may take it over as its own);
    // the shown draft is not written back over it.
    const stored = JSON.parse(localStorage.getItem(draftKey(c.id))!) as Draft;
    expect(stored.text).toBe(newer.text);
    expect(stored.conflictId).toBeUndefined();
  });

  it('JG: a device-only conflict stays in storage through the Undo window (a reload finds it), and goes when the window ends', async () => {
    const id = await idOf(BEDS);
    const note = await fx.api.getNote(id);
    const kept: Draft = {
      v: 1,
      noteId: id,
      file: BEDS,
      baseRev: note.rev,
      baseText: note.text,
      text: `${note.text}Only on this device.\n`,
      updatedAt: 1,
      conflictId: `local:${note.rev}`,
      gen: 1,
      writer: 'this-writer',
    };
    writeDraft(localStorage, kept);
    const raw = localStorage.getItem(draftKey(id));
    clock = toastClock();
    await openLive(`#/conflict/note:${id}`);
    const user = userEvent.setup();
    await user.click(await screen.findByRole('button', { name: /^Keep (?!mine)/ }));
    expect(await screen.findByText(/^Kept /)).toBeTruthy();
    // What a reload inside the window reads: the draft, exactly, set aside
    // in its own slot (round 2, MA).
    expect(localStorage.getItem(keptKey(kept))).toBe(raw);
    expect(localStorage.getItem(draftKey(id))).toBeNull();
    expect(clock.pending()).toBe(1);
    await clock.expire();
    expect(localStorage.getItem(keptKey(kept))).toBeNull();
  });

  it('round 2, MA: Keep the other side, Edit and type, then a reload inside the window: both texts survive and the conflict shows again', async () => {
    const id = await idOf(BEDS);
    const note = await fx.api.getNote(id);
    const mine = `${note.text}Only on this device, set aside.\n`;
    const kept: Draft = {
      v: 1,
      noteId: id,
      file: BEDS,
      baseRev: note.rev,
      baseText: note.text,
      text: mine,
      updatedAt: 1,
      conflictId: `local:${note.rev}`,
      gen: 1,
      writer: 'this-writer',
    };
    writeDraft(localStorage, kept);
    clock = toastClock();
    await openLive(`#/conflict/note:${id}`);
    const user = userEvent.setup();
    await user.click(await screen.findByRole('button', { name: /^Keep (?!mine)/ }));
    expect(await screen.findByText(/^Kept /)).toBeTruthy();
    await user.click(await screen.findByRole('radio', { name: 'Edit' }));
    const content = await screen.findByRole('textbox', { name: 'Note text' });
    const view = EditorView.findFromDOM(content)!;
    act(() => view.dispatch({ changes: { from: 0, insert: 'Typed during the Undo window.\n' } }));
    const typed = view.state.doc.toString();
    // A reload inside the window: the page goes (its draft flushed), the toast with it.
    cleanup();
    await settled();
    clock.restore();
    clock = null;
    // Mine, exactly, is still stored; the typing is in the note's draft (or saved).
    const values = Object.keys(localStorage).map((k) => localStorage.getItem(k));
    expect(values).toContain(JSON.stringify(kept));
    const own = localStorage.getItem(draftKey(id));
    expect(own !== null ? (JSON.parse(own) as Draft).text : blob(BEDS)).toBe(typed);
    // A new page forgets what this one hid from the status.
    unhideDraft(id);
    await openLive('#/');
    await settled();
    await waitFor(() => expect(statusShown()).toBe('conflict'));
    cleanup();
    await openLive(`#/conflict/note:${id}`);
    expect(await screen.findByRole('button', { name: 'Keep mine' })).toBeTruthy();
    expect(document.body.textContent).toContain('Only on this device, set aside.');
    localStorage.clear();
  });

  it('JG: a server conflict: kept until the window ends (controlled clock), then one discard; a reload shows the remote text and no conflict', async () => {
    const c = await serverConflict(SEEDS, 'jg');
    let discards = 0;
    const api: NotesApi = {
      ...fx.api,
      discardConflict: async (cid, shown) => {
        discards++;
        return fx.api.discardConflict!(cid, shown);
      },
    };
    clock = toastClock();
    await openLive(`#/conflict/${c.conflictId}`, api);
    const user = userEvent.setup();
    await user.click(await screen.findByRole('button', { name: 'Keep Emacs · desktop' }));
    expect(await screen.findByText('Kept Emacs · desktop.')).toBeTruthy();
    expect(discards).toBe(0);
    expect((await fx.api.listConflicts!()).map((x) => x.id)).toEqual([c.conflictId]);
    await clock.expire();
    await settled();
    await waitFor(() => expect(discards).toBe(1));
    await waitFor(async () => expect(await fx.api.listConflicts!()).toEqual([]));
    clock.restore();
    clock = null;
    cleanup();
    await openLive('#/');
    await settled();
    await waitFor(() => expect(statusShown()).toBe('saved'));
    expect(discards).toBe(1);
    expect(blob(SEEDS)).toBe(c.theirs);
  });

  it('JE: a refused discard (blocked) keeps the record and says so', async () => {
    const c = await serverConflict(COMPOST, 'je');
    const refusal = 'The notes checkout needs attention. Nothing was saved.';
    const api: NotesApi = {
      ...fx.api,
      discardConflict: async () => ({ ok: false, message: refusal }),
    };
    clock = toastClock();
    await openLive(`#/conflict/${c.conflictId}`, api);
    const user = userEvent.setup();
    await user.click(await screen.findByRole('button', { name: 'Keep Emacs · desktop' }));
    expect(await screen.findByText('Kept Emacs · desktop.')).toBeTruthy();
    await clock.expire();
    expect(await screen.findByText(refusal)).toBeTruthy();
    expect((await fx.api.listConflicts!()).map((x) => x.id)).toEqual([c.conflictId]);
    await settled();
    await waitFor(() => expect(statusShown()).toBe('conflict'));
  });
});

describe('round 1, JC: a conflict whose note the other side deleted', () => {
  const BOOK = 'literature/garden_book.org';
  const hook = () => join(fx.remote.bare, 'hooks', 'pre-receive');
  let original = '';
  beforeEach(() => {
    original = blob(BOOK);
  });
  afterEach(async () => {
    rmSync(hook(), { force: true });
    // Put the note back for later tests when the test left it deleted.
    try {
      execFileSync('git', ['-C', fx.remote.bare, 'cat-file', '-e', `main:${BOOK}`]);
    } catch {
      await fx.remote.emacs.commit(BOOK, original);
    }
    await fx.api.sync!({ push: true });
  });

  /** An unpushed save of BOOK, then Emacs deletes it and a pull captures mine. */
  async function deletedConflict() {
    const id = await idOf(BOOK);
    const note = await fx.api.getNote(id);
    const mine = `${note.text}A line saved while pushes were refused.\n`;
    writeFileSync(hook(), '#!/bin/sh\nexit 1\n', { mode: 0o755 });
    expect(
      await fx.api.saveNote(id, { text: mine, baseRev: note.rev, device: 'Browser' }),
    ).toMatchObject({ kind: 'not-synced' });
    rmSync(hook(), { force: true });
    await fx.remote.emacs.remove(BOOK);
    expect((await fx.api.sync!({ push: false })).kind).toBe('conflict');
    const [c] = await fx.api.listConflicts!();
    return { conflictId: c!.id, mine };
  }

  it('opens by record with no index node; Restore mine commits exactly mine at the stored path', async () => {
    const c = await deletedConflict();
    await openLive(`#/conflict/${c.conflictId}`);
    expect(
      await screen.findByText(/This note was deleted in Emacs · desktop while you were editing/),
    ).toBeTruthy();
    expect(screen.getByText(/Your version of “A Sample Garden Book” is kept/u)).toBeTruthy();
    expect(screen.getByText(/A line saved while pushes were refused\./)).toBeTruthy();
    const user = userEvent.setup();
    await user.click(screen.getByRole('button', { name: 'Restore mine' }));
    await settled();
    await waitFor(() => expect(window.location.hash).toMatch(/^#\/note\//));
    expect(blob(BOOK)).toBe(c.mine);
    expect(await fx.api.listConflicts!()).toEqual([]);
  });

  it('Accept deletion asks first, then discards mine; nothing is written', async () => {
    const c = await deletedConflict();
    const head = execFileSync('git', ['-C', fx.remote.bare, 'rev-parse', 'main'], {
      encoding: 'utf8',
    });
    await openLive(`#/conflict/${c.conflictId}`);
    const user = userEvent.setup();
    await user.click(await screen.findByRole('button', { name: 'Accept deletion' }));
    expect(
      screen.getByText('Your version will be discarded and the note stays deleted.'),
    ).toBeTruthy();
    await user.click(screen.getByRole('button', { name: 'Discard mine' }));
    await settled();
    await waitFor(() => expect(window.location.hash).toBe('#/'));
    expect(await fx.api.listConflicts!()).toEqual([]);
    expect(
      execFileSync('git', ['-C', fx.remote.bare, 'rev-parse', 'main'], { encoding: 'utf8' }),
    ).toBe(head);
  });
});

describe('round 1, JD: a confirmed Retry clears Not synced on this device', () => {
  const MAP = 'maps/garden_sample.org';
  const hook = () => join(fx.remote.bare, 'hooks', 'pre-receive');
  afterEach(() => rmSync(hook(), { force: true }));

  it('an editor save answered 202, then Retry pushes it: the indicator goes to Saved and no draft is owed', async () => {
    const id = await idOf(MAP);
    await openLive(`#/note/${id}`);
    await userEvent.click(await screen.findByRole('radio', { name: 'Edit' }));
    const content = await screen.findByRole('textbox', { name: 'Note text' });
    const view = EditorView.findFromDOM(content)!;
    writeFileSync(hook(), '#!/bin/sh\nexit 1\n', { mode: 0o755 });
    const end = view.state.doc.length;
    act(() => view.dispatch({ changes: { from: end, insert: 'Pushed on Retry.\n' } }));
    const typed = view.state.doc.toString();
    fireEvent.keyDown(view.contentDOM, { key: 's', ctrlKey: true });
    await settled();
    expect(await screen.findByText(PUSH_FAILED)).toBeTruthy();
    await waitFor(() => expect(statusShown()).toBe('not-synced'));
    expect(blob(MAP)).not.toBe(typed);
    rmSync(hook(), { force: true });
    await userEvent.click(screen.getByRole('button', { name: 'Retry' }));
    await settled();
    await waitFor(() => expect(statusShown()).toBe('saved'));
    expect(blob(MAP)).toBe(typed);
    expect(localStorage.getItem(draftKey(id))).toBeNull();
  });
});

describe('round 3, NA: a device draft whose note is deleted at HEAD is never stranded', () => {
  const hook = () => join(fx.remote.bare, 'hooks', 'pre-receive');
  const head = () =>
    execFileSync('git', ['-C', fx.remote.bare, 'rev-parse', 'main'], { encoding: 'utf8' });
  const present = (file: string) => {
    try {
      execFileSync('git', ['-C', fx.remote.bare, 'cat-file', '-e', `main:${file}`]);
      return true;
    } catch {
      return false;
    }
  };
  const originals = new Map<string, string>();
  beforeEach(() => {
    for (const f of [BEDS, SEEDS]) originals.set(f, blob(f));
  });
  afterEach(async () => {
    rmSync(hook(), { force: true });
    for (const c of (await fx.api.listConflicts!()) ?? []) {
      const r = await fx.api.getConflict!(c.id);
      await fx.api.discardConflict!(c.id, { path: r.path, theirsRev: r.theirsRev });
    }
    // Put a note back for later tests when the test left it deleted or changed.
    for (const [f, text] of originals) {
      if (!present(f) || blob(f) !== text) await fx.remote.emacs.commit(f, text);
    }
    await fx.api.sync!({ push: true });
  });

  const openStatus = async (user: ReturnType<typeof userEvent.setup>) => {
    await waitFor(() => expect(statusShown()).toBe('conflict'));
    await user.click(screen.getAllByRole('button', { name: /Sync status: Conflict/ })[0]!);
  };

  it.each(['Restore mine', 'Accept deletion'] as const)(
    'the reviewers’ sequence: A is followed to a deleted B with different text, B is accepted, then A opens through the status as a deletion; %s works',
    async (action) => {
      // Draft A on this device names server record A.
      const c = await serverConflict(BEDS, 'na1');
      const recordA = await fx.api.getConflict!(c.conflictId);
      const draftA: Draft = {
        v: 1,
        noteId: c.id,
        file: BEDS,
        baseRev: c.note.rev,
        baseText: c.note.text,
        text: c.mine,
        updatedAt: 1,
        conflictId: c.conflictId,
      };
      writeDraft(localStorage, draftA);
      // Another device merges A by hand; Emacs deleted the note before the
      // resolution pulled, so the server captures deletion conflict B and
      // retires A. This device never sees that 409.
      await fx.remote.emacs.remove(BEDS);
      const merged = `${c.theirs}Merged on another device.\n`;
      const other = await fx.api.resolveNote!(c.id, {
        text: merged,
        theirsRev: recordA.theirsRev,
        kind: 'merged',
        conflictId: c.conflictId,
        device: 'Tablet',
      });
      expect(other.kind).toBe('conflict');

      await openLive('#/');
      await settled();
      const user = userEvent.setup();
      // The status opens A, which leads to B (a deletion, the merged text).
      await openStatus(user);
      expect(
        await screen.findByText(/This note was deleted in .* while you were editing/),
      ).toBeTruthy();
      expect(screen.getByText(/Merged on another device\./)).toBeTruthy();
      await user.click(screen.getByRole('button', { name: 'Accept deletion' }));
      await user.click(screen.getByRole('button', { name: 'Discard mine' }));
      await settled();
      await waitFor(() => expect(window.location.hash).toBe('#/'));

      // A is still this device's conflict: the status opens it as a deletion.
      await openStatus(user);
      expect(
        await screen.findByText(/This note was deleted in .* while you were editing/),
      ).toBeTruthy();
      expect(screen.getByText(/na1-mine/, { selector: '[data-side-lines] span' })).toBeTruthy();
      expect(screen.getByRole('button', { name: 'Restore mine' })).toBeTruthy();
      expect(screen.getByRole('button', { name: 'Accept deletion' })).toBeTruthy();

      const before = head();
      if (action === 'Restore mine') {
        await user.click(screen.getByRole('button', { name: 'Restore mine' }));
        await settled();
        await waitFor(() => expect(window.location.hash).toMatch(/^#\/note\//));
        expect(blob(BEDS)).toBe(c.mine);
      } else {
        await user.click(screen.getByRole('button', { name: 'Accept deletion' }));
        expect(
          screen.getByText('Your version will be discarded and the note stays deleted.'),
        ).toBeTruthy();
        await user.click(screen.getByRole('button', { name: 'Discard mine' }));
        await settled();
        await waitFor(() => expect(window.location.hash).toBe('#/'));
        expect(head()).toBe(before);
        expect(present(BEDS)).toBe(false);
      }
      expect(localStorage.getItem(draftKey(c.id))).toBeNull();
      expect(await fx.api.listConflicts!()).toEqual([]);
      await waitFor(() => expect(statusShown()).not.toBe('conflict'));
    },
  );

  it('the successor already closed elsewhere: draft A naming a record the server no longer has opens as a deletion; Accept deletion discards it', async () => {
    const c = await serverConflict(BEDS, 'na2');
    const recordA = await fx.api.getConflict!(c.conflictId);
    writeDraft(localStorage, {
      v: 1,
      noteId: c.id,
      file: BEDS,
      baseRev: c.note.rev,
      baseText: c.note.text,
      text: c.mine,
      updatedAt: 1,
      conflictId: c.conflictId,
    });
    await fx.remote.emacs.remove(BEDS);
    const other = await fx.api.resolveNote!(c.id, {
      text: `${c.theirs}Merged on another device.\n`,
      theirsRev: recordA.theirsRev,
      kind: 'merged',
      conflictId: c.conflictId,
      device: 'Tablet',
    });
    expect(other.kind).toBe('conflict');
    // The other device accepts the deletion of B before this one opens A.
    const b = await fx.api.getConflict!(other.kind === 'conflict' ? other.conflictId : '');
    expect((await fx.api.discardConflict!(b.id, { path: b.path, theirsRev: b.theirsRev })).ok).toBe(
      true,
    );
    expect(await fx.api.listConflicts!()).toEqual([]);

    await openLive('#/');
    await settled();
    const user = userEvent.setup();
    await openStatus(user);
    expect(
      await screen.findByText(/This note was deleted in .* while you were editing/),
    ).toBeTruthy();
    expect(screen.getByText(/na2-mine/, { selector: '[data-side-lines] span' })).toBeTruthy();
    expect(screen.getByRole('button', { name: 'Restore mine' })).toBeTruthy();
    const before = head();
    await user.click(screen.getByRole('button', { name: 'Accept deletion' }));
    await user.click(screen.getByRole('button', { name: 'Discard mine' }));
    await settled();
    await waitFor(() => expect(window.location.hash).toBe('#/'));
    expect(head()).toBe(before);
    expect(localStorage.getItem(draftKey(c.id))).toBeNull();
    await waitFor(() => expect(statusShown()).not.toBe('conflict'));
  });

  it('a plain device draft whose note was deleted in Emacs opens through the status as a deletion; Restore mine commits it', async () => {
    const id = await idOf(SEEDS);
    const note = await fx.api.getNote(id);
    const mine = `${note.text}A line kept on this device.\n`;
    writeDraft(localStorage, {
      v: 1,
      noteId: id,
      file: SEEDS,
      baseRev: note.rev,
      baseText: note.text,
      text: mine,
      updatedAt: 1,
      conflictId: `local:${note.rev}`,
    });
    await fx.remote.emacs.remove(SEEDS);
    await fx.api.sync!({ push: false });

    await openLive('#/');
    await settled();
    const user = userEvent.setup();
    await openStatus(user);
    expect(
      await screen.findByText(/This note was deleted in Emacs · desktop while you were editing/),
    ).toBeTruthy();
    expect(screen.getByText(/A line kept on this device\./)).toBeTruthy();
    expect(screen.getByRole('button', { name: 'Accept deletion' })).toBeTruthy();
    await user.click(screen.getByRole('button', { name: 'Restore mine' }));
    await settled();
    await waitFor(() => expect(window.location.hash).toMatch(/^#\/note\//));
    expect(blob(SEEDS)).toBe(mine);
    expect(localStorage.getItem(draftKey(id))).toBeNull();
    await waitFor(() => expect(statusShown()).toBe('saved'));
  });
});
