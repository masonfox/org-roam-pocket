/** @vitest-environment jsdom */
/**
 * The save flow (task 6.4, AC13 to AC16) against the REAL API over a temporary
 * bare remote (`startFixtureApi`). Only setTimeout/clearTimeout are faked, so
 * the 5 s idle timer and the draft writer are driven by the test while git and
 * Fastify run for real.
 */
import { renameSync } from 'node:fs';
import { ChangeSet, Text } from '@codemirror/state';
import { act, cleanup, renderHook } from '@testing-library/react';
import { StrictMode, useEffect } from 'react';
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { commitInfo, git } from '../../../api/test/bare-remote';
import { READ_VIEW, startFixtureApi, type FixtureApi } from '../../test/fixture-api';
import type { NoteResponse, NotesApi, SaveResult } from '../api/client';
import { readDraft, writeDraft, type Draft } from './drafts';
import {
  foldRemote,
  OFFLINE_MESSAGE,
  PENDING_MESSAGE,
  UNKNOWN_BASE_MESSAGE,
  useSaveFlow,
  type SaveFlow,
} from './useSaveFlow';

let fx: FixtureApi;

beforeAll(async () => {
  fx = await startFixtureApi(READ_VIEW);
});
afterAll(async () => {
  await fx.close();
});
beforeEach(() => {
  vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout'] });
  localStorage.clear();
  fx.calls.length = 0;
  fx.setOffline(false);
});
afterEach(async () => {
  cleanup();
  vi.useRealTimers();
  // A save started by an unmount finishes before the next test (shared remote).
  await fx.settled();
});

const posts = (calls = fx.calls) => calls.filter((c) => c.method === 'POST');
const WAIT = { timeout: 30_000, interval: 20 };

interface Editor {
  text: string;
  /** Status kinds in render order. */
  history: string[];
  applied: ChangeSet[];
}

/** Opens a note in a hook-only "editor" whose text is a plain string. */
async function open(title: string, api: NotesApi = fx.api, source: FixtureApi = fx) {
  const note = await source.api.getNote(source.idOf(title));
  const ed: Editor = { text: note.text, history: [], applied: [] };
  const hook = renderHook(() => {
    const flow = useSaveFlow({
      api,
      note: { id: note.id, file: note.file, rev: note.rev, text: note.text },
      getText: () => ed.text,
      applyRemote: (changes, text) => {
        ed.text = changes.apply(Text.of(ed.text.split('\n'))).toString();
        expect(ed.text).toBe(text);
        ed.applied.push(changes);
      },
      storage: localStorage,
      device: 'Browser',
    });
    if (ed.history.at(-1) !== flow.status.kind) ed.history.push(flow.status.kind);
    return flow;
  });
  const flow = (): SaveFlow => hook.result.current;
  const type = (next: string) =>
    act(() => {
      ed.text = next;
      flow().onChange();
    });
  return { note, ed, flow, type, hook };
}

/** Text of `file` on the remote's main branch (trimmed, as `git` returns it). */
const remoteText = (file: string, source: FixtureApi = fx) =>
  git(source.remote.bare, ['show', `main:${file}`]);

const commitsSince = async (before: string) =>
  Number(await git(fx.remote.bare, ['rev-list', '--count', `${before}..main`]));

describe('save triggers (AC14)', () => {
  it('spec: idle save after 5 s makes one #pocket: commit', async () => {
    const before = await fx.remoteHead();
    const { note, ed, flow, type } = await open('Compost basics');
    await type(ed.text.replace('slow', 'slow, patient'));
    await act(() => vi.advanceTimersByTime(4999));
    expect(posts()).toHaveLength(0);
    // The draft was written (coalesced writer, 250 ms) while waiting.
    expect(readDraft(localStorage, note.id)?.text).toBe(ed.text);
    await act(() => vi.advanceTimersByTime(1));
    expect(posts()).toHaveLength(1);
    await vi.waitFor(() => expect(flow().status.kind).toBe('saved'), WAIT);
    expect(await commitsSince(before)).toBe(1);
    const info = await commitInfo(fx.remote, 'main');
    expect(info.subject?.startsWith('#pocket: UPDATE')).toBe(true);
    expect(await remoteText(note.file)).toBe(ed.text.trimEnd());
    expect(readDraft(localStorage, note.id)).toBeNull();
    const body = JSON.parse(posts()[0]!.body as string) as Record<string, string>;
    expect(body).toEqual({ text: ed.text, baseRev: note.rev, device: 'Browser' });
    expect(posts()[0]!.headers['content-type']).toBe('application/json');
  });

  it('Done saves', async () => {
    const before = await fx.remoteHead();
    const { note, ed, flow, type } = await open('Raised bed layout');
    await type(ed.text.replace('Three beds', 'Three raised beds'));
    await act(() => flow().saveNow());
    expect(posts()).toHaveLength(1);
    expect(flow().status.kind).toBe('saved');
    expect(await commitsSince(before)).toBe(1);
    expect(await remoteText(note.file)).toBe(ed.text.trimEnd());
    // The idle timer was cancelled: no second save later.
    await act(() => vi.advanceTimersByTime(10_000));
    expect(posts()).toHaveLength(1);
  });

  it('leaving saves (route change, Back, Read, hidden)', async () => {
    const title = 'Seed starting indoors';
    const n = (i: number) => (text: string) =>
      text.replace(/sample garden\.?.*\n/, `sample garden. (${i})\n`);

    // Read (leave), with keepalive for a small body.
    let ed = await open(title);
    await ed.type(n(1)(ed.ed.text));
    await act(() => ed.flow().leave());
    expect(posts()).toHaveLength(1);
    expect(posts()[0]!.keepalive).toBe(true);
    expect(ed.flow().status.kind).toBe('saved');
    expect(await remoteText(ed.note.file)).toBe(ed.ed.text.trimEnd());
    cleanup();

    // Route change and Back unmount the editor.
    ed = await open(title);
    await ed.type(n(2)(ed.ed.text));
    ed.hook.unmount();
    // The unmount save starts after a microtask (V6: StrictMode replay cancels it).
    await act(() => Promise.resolve());
    expect(posts()).toHaveLength(2);
    // The save outlives the editor; wait until the server serves its result.
    await vi.waitFor(
      async () => expect((await fx.api.getNote(ed.note.id)).text).toContain('(2)'),
      WAIT,
    );
    cleanup();

    // Page hidden.
    ed = await open(title);
    await ed.type(n(3)(ed.ed.text));
    vi.spyOn(document, 'visibilityState', 'get').mockReturnValue('hidden');
    await act(() => document.dispatchEvent(new Event('visibilitychange')));
    vi.restoreAllMocks();
    expect(posts()).toHaveLength(3);
    expect(readDraft(localStorage, ed.note.id)?.text).toBe(ed.ed.text);
    await vi.waitFor(() => expect(ed.flow().status.kind).toBe('saved'), WAIT);
    cleanup();

    // pagehide.
    ed = await open(title);
    await ed.type(n(4)(ed.ed.text));
    await act(() => window.dispatchEvent(new Event('pagehide')));
    expect(posts()).toHaveLength(4);
    await vi.waitFor(() => expect(ed.flow().status.kind).toBe('saved'), WAIT);
    expect(await remoteText(ed.note.file)).toBe(ed.ed.text.trimEnd());

    // Leaving with nothing changed sends nothing.
    await act(() => ed.flow().leave());
    expect(posts()).toHaveLength(4);
  });

  it('Saving then Saved', async () => {
    const { ed, flow, type } = await open('Compost basics');
    await type(ed.text.replace('turn it every week', 'turn it every week (or so)'));
    expect(ed.history).toEqual(['saved']);
    await act(() => flow().saveNow());
    expect(ed.history).toEqual(['saved', 'saving', 'saved']);
    expect(flow().message).toBeNull();
  });

  it('one save in flight', async () => {
    let active = 0;
    let maxActive = 0;
    const counting: NotesApi = {
      ...fx.api,
      async saveNote(...a) {
        active++;
        maxActive = Math.max(maxActive, active);
        try {
          return await fx.api.saveNote(...a);
        } finally {
          active--;
        }
      },
    };
    const { note, ed, flow, type } = await open('Raised bed layout', counting);
    await type(ed.text.replace('a barrow', 'a wide barrow'));
    let first!: Promise<void>;
    await act(() => {
      first = flow().saveNow();
    });
    // Typing and two more saves while the first is in flight: one follow-up.
    await type(ed.text.replace('fourth bed', 'fourth and fifth bed'));
    await act(async () => {
      void flow().saveNow();
      void flow().saveNow();
      await first;
    });
    expect(maxActive).toBe(1);
    expect(posts()).toHaveLength(2);
    expect(flow().status.kind).toBe('saved');
    expect(await remoteText(note.file)).toBe(ed.text.trimEnd());
  });
});

describe('stale base (AC15)', () => {
  it('spec: overlapping upstream change → Conflict, draft kept, read-only', async () => {
    const { note, ed, flow, type } = await open('Seed starting indoors');
    // Emacs changes the same line after the editor opened.
    const upstream = note.text.replace('Sow two seeds per cell.', 'Sow three seeds per cell.');
    await fx.remote.emacs.commit(note.file, upstream);
    const head = await fx.remoteHead();
    await type(ed.text.replace('Sow two seeds per cell.', 'Sow one seed per cell.'));
    await act(() => flow().saveNow());
    expect(flow().status.kind).toBe('conflict');
    expect(flow().readOnly).toBe(true);
    expect(flow().conflictId).toBeTruthy();
    const draft = readDraft(localStorage, note.id);
    expect(draft?.text).toBe(ed.text);
    expect(draft?.conflictId).toBe(flow().conflictId);
    expect(draft?.baseRev).toBe(note.rev);
    expect(await fx.remoteHead()).toBe(head);
    // Read-only: further changes and triggers do not save.
    await type(ed.text + 'more\n');
    await act(() => vi.advanceTimersByTime(10_000));
    await act(() => flow().saveNow());
    await act(() => flow().leave());
    expect(posts()).toHaveLength(1);
    // Reopening offers the conflict draft, still read-only.
    cleanup();
    const again = await open('Seed starting indoors');
    let found!: ReturnType<SaveFlow['restoreDraft']>;
    act(() => {
      found = again.flow().restoreDraft(again.note);
    });
    expect(found.kind).toBe('restore');
    expect(again.flow().status.kind).toBe('conflict');
    expect(again.flow().readOnly).toBe(true);
  });

  it('spec: disjoint upstream change merges and appears', async () => {
    let duringSave: (() => void) | null = null;
    const api: NotesApi = {
      ...fx.api,
      saveNote(...a) {
        const res = fx.api.saveNote(...a);
        duringSave?.();
        duringSave = null;
        return res;
      },
    };
    const { note, ed, flow, type } = await open('Compost basics', api);
    // Emacs edits the last paragraph after the editor opened (the editor's base is stale).
    await fx.remote.emacs.commit(
      note.file,
      note.text.replace('Missing link to', 'Still missing: a link to'),
    );
    await type(ed.text.replace('for the soil', 'for the garden soil'));
    // Typing continues while the save is in flight.
    duringSave = () => {
      ed.text = ed.text.replace('* Ratios', '* Ratios by volume');
    };
    await act(() => flow().saveNow());
    expect(flow().status.kind).toBe('saved');
    const sent = JSON.parse(posts()[0]!.body as string) as { baseRev: string; text: string };
    expect(sent.baseRev).toBe(note.rev);
    expect(sent.text).not.toContain('Still missing');
    // The upstream line appeared in the editor; the typing made during the save is kept.
    expect(ed.applied).toHaveLength(1);
    expect(ed.text).toContain('Still missing: a link to');
    expect(ed.text).toContain('for the garden soil');
    expect(ed.text).toContain('* Ratios by volume');
    const server = await remoteText(note.file);
    expect(server).toContain('Still missing: a link to');
    expect(server).toContain('for the garden soil');
    expect(server).not.toContain('Ratios by volume');
    // Unsaved typing remains: the draft is kept, based on the new rev.
    const draft = readDraft(localStorage, note.id);
    expect(draft?.text).toBe(ed.text);
    expect(draft?.baseRev).toBe(await fx.remoteHead());
    expect(draft?.baseText.trimEnd()).toBe(server);
    // The next save sends only that typing.
    await act(() => flow().saveNow());
    expect(await remoteText(note.file)).toBe(ed.text.trimEnd());
    expect(readDraft(localStorage, note.id)).toBeNull();
  });
});

describe('overlapping edits during a save (C03)', () => {
  it('upstream and typing on one line during the refresh: Conflict, draft intact, no commit', async () => {
    let releaseGet: (() => void) | null = null;
    let hold = false;
    const api: NotesApi = {
      ...fx.api,
      async getNote(...a) {
        if (hold) {
          hold = false;
          await new Promise<void>((r) => (releaseGet = r));
        }
        return fx.api.getNote(...a);
      },
    };
    const { note, ed, flow, type } = await open('A Sample Garden Book', api);
    // Emacs changes one line (red -> blue) after the editor opened.
    await fx.remote.emacs.commit(note.file, note.text.replace('Lent to me by', 'Given to me by'));
    // An edit of another line is saved and merged on the server.
    await type(ed.text.replace('#+source:', '#+source: a shelf'));
    hold = true;
    let first!: Promise<void>;
    act(() => {
      first = flow().saveNow();
    });
    await vi.waitFor(() => expect(releaseGet).not.toBeNull(), WAIT);
    const merged = await fx.remoteHead();
    // Before the refresh lands, the same line is typed over (red -> green).
    await type(ed.text.replace('Lent to me by', 'Borrowed from'));
    const typed = ed.text;
    await act(async () => {
      releaseGet!();
      await first;
    });
    expect(flow().status.kind).toBe('conflict');
    expect(flow().readOnly).toBe(true);
    expect(flow().conflictId).toBe(`local:${merged}`);
    // Nothing folded in, nothing joined: the editor and the draft hold the typing as is.
    expect(ed.applied).toHaveLength(0);
    expect(ed.text).toBe(typed);
    const draft = readDraft(localStorage, note.id);
    expect(draft?.text).toBe(typed);
    expect(draft?.conflictId).toBe(flow().conflictId);
    expect(draft?.baseRev).toBe(note.rev);
    // No further commit, whatever the trigger.
    await act(() => vi.advanceTimersByTime(10_000));
    await act(() => flow().saveNow());
    await act(() => flow().leave());
    await act(() => window.dispatchEvent(new Event('online')));
    expect(posts()).toHaveLength(1);
    expect(await fx.remoteHead()).toBe(merged);
    const server = await remoteText(note.file);
    expect(server).toContain('Given to me by');
    expect(server).not.toContain('Borrowed');
  });
});

describe('the base after a save (revision and text kept together)', () => {
  it('a failed refresh: nothing folded; the next save refreshes first and goes on the merged commit', async () => {
    let failGets = 0;
    const api: NotesApi = {
      ...fx.api,
      getNote(...a) {
        if (failGets > 0) {
          failGets--;
          return Promise.reject(new TypeError('Failed to fetch'));
        }
        return fx.api.getNote(...a);
      },
    };
    const { note, ed, flow, type } = await open('Compost basics', api);
    // Emacs edits the last paragraph after the editor opened.
    await fx.remote.emacs.commit(
      note.file,
      note.text.replace('(an invented line)', '(an invented line, kept upstream)'),
    );
    await type(ed.text.replace('Kitchen scraps', 'Kitchen peels '));
    failGets = 1;
    await act(() => flow().saveNow());
    expect(flow().status.kind).toBe('saved');
    // The merged commit's text is unknown here: nothing folded, base unchanged.
    expect(ed.applied).toHaveLength(0);
    expect(ed.text).not.toContain('kept upstream');
    expect(await remoteText(note.file)).toContain('kept upstream');
    const merged = await fx.remoteHead();
    // More typing on another line: before it is sent, a refresh serves the
    // merged commit, folded in as the base (never sent on the older base).
    await type(ed.text.replace('Build the second bay', 'Build the second bay (base kept)'));
    await act(() => vi.advanceTimersByTime(250));
    expect(readDraft(localStorage, note.id)?.baseRev).toBe(note.rev);
    await act(() => flow().saveNow());
    expect(flow().status.kind).toBe('saved');
    expect(ed.applied).toHaveLength(1);
    const second = JSON.parse(posts()[1]!.body as string) as { baseRev: string };
    expect(second.baseRev).toBe(merged);
    const server = await remoteText(note.file);
    expect(server).toContain('kept upstream');
    expect(server).toContain('Kitchen peels ');
    expect(server).toContain('(base kept)');
    // The upstream line is folded in.
    expect(ed.text.trimEnd()).toBe(server);
    expect(readDraft(localStorage, note.id)).toBeNull();
  });
});

describe('an undo after a commit whose refresh failed', () => {
  /** `fx.api` with its next `n` refreshes (GETs) failing. */
  function flaky() {
    const state = { failGets: 0 };
    const api: NotesApi = {
      ...fx.api,
      getNote(...a) {
        if (state.failGets > 0) {
          state.failGets--;
          return Promise.reject(new TypeError('Failed to fetch'));
        }
        return fx.api.getNote(...a);
      },
    };
    return { api, state };
  }

  it('the undo is sent on that commit and wins', async () => {
    const { api, state } = flaky();
    const { note, flow, type } = await open('Compost basics', api);
    await type(note.text.replace('Dry leaves', 'Dry oak leaves'));
    state.failGets = 1;
    await act(() => flow().saveNow());
    expect(flow().status.kind).toBe('saved');
    const first = await fx.remoteHead();
    await type(note.text);
    await act(() => flow().saveNow());
    expect(flow().status.kind).toBe('saved');
    expect(posts()).toHaveLength(2);
    const second = JSON.parse(posts()[1]!.body as string) as { baseRev: string };
    expect(second.baseRev).toBe(first);
    expect(await remoteText(note.file)).toBe(note.text.trimEnd());
    expect(readDraft(localStorage, note.id)).toBeNull();
  });

  it('no refresh before the undo is sent: Not synced, the draft kept, nothing sent', async () => {
    const { api, state } = flaky();
    const { note, flow, type } = await open('Compost basics', api);
    await type(note.text.replace('Dry leaves', 'Dry oak leaves'));
    state.failGets = 2;
    await act(() => flow().saveNow());
    await type(note.text);
    await act(() => flow().saveNow());
    expect(flow().status.kind).toBe('not-synced');
    expect(posts()).toHaveLength(1);
    expect(readDraft(localStorage, note.id)?.text).toBe(note.text);
    expect(await remoteText(note.file)).toContain('Dry oak leaves');
    // Back online: refreshed, then sent; the undo wins.
    await act(() => window.dispatchEvent(new Event('online')));
    await vi.waitFor(() => expect(flow().status.kind).toBe('saved'), WAIT);
    expect(posts()).toHaveLength(2);
    expect(await remoteText(note.file)).toBe(note.text.trimEnd());
    expect(readDraft(localStorage, note.id)).toBeNull();
  });
});

describe('typing while the refresh after a save is pending', () => {
  it('Done and pagehide queue one follow-up: merged bytes on the refreshed base', async () => {
    let releaseGet: (() => void) | null = null;
    let hold = false;
    const api: NotesApi = {
      ...fx.api,
      async getNote(...a) {
        if (hold) {
          hold = false;
          await new Promise<void>((r) => (releaseGet = r));
        }
        return fx.api.getNote(...a);
      },
    };
    const { note, ed, flow, type } = await open('Pat Sample', api);
    // Emacs edits another line after the editor opened.
    await fx.remote.emacs.commit(
      note.file,
      note.text.replace('Prefers email:', 'Prefers email or a note:'),
    );
    await type(ed.text.replace('two doors down', 'three doors down'));
    hold = true;
    let first!: Promise<void>;
    act(() => {
      first = flow().saveNow();
    });
    // The save is in and merged; its refresh waits.
    await vi.waitFor(() => expect(releaseGet).not.toBeNull(), WAIT);
    const merged = await fx.remoteHead();
    expect(posts()).toHaveLength(1);
    // Typing (through onChange), then Done and pagehide, all before the refresh.
    await type(ed.text.replace('the borrowed sieve', 'the borrowed sieve and rake'));
    await act(() => {
      void flow().saveNow();
      window.dispatchEvent(new Event('pagehide'));
    });
    expect(posts()).toHaveLength(1);
    await act(async () => {
      releaseGet!();
      await first;
    });
    // Exactly one follow-up, based on the refreshed (merged) commit.
    expect(posts()).toHaveLength(2);
    const second = JSON.parse(posts()[1]!.body as string) as { baseRev: string; text: string };
    expect(second.baseRev).toBe(merged);
    expect(second.text).toBe(ed.text);
    for (const part of ['Prefers email or a note:', 'three doors down', 'sieve and rake']) {
      expect(second.text).toContain(part);
    }
    expect(flow().status.kind).toBe('saved');
    expect(await remoteText(note.file)).toBe(ed.text.trimEnd());
    expect(readDraft(localStorage, note.id)).toBeNull();
  });
});

describe('failures keep the draft (AC16)', () => {
  it('202 → Not synced, draft kept', async () => {
    const { note, ed, flow, type } = await open('Raised bed layout');
    await type(ed.text.replace('no-dig', 'no-dig (sheet mulch)'));
    const parked = `${fx.remote.bare}.away`;
    renameSync(fx.remote.bare, parked);
    try {
      await act(() => flow().saveNow());
    } finally {
      renameSync(parked, fx.remote.bare);
    }
    expect(flow().status.kind).toBe('not-synced');
    expect(flow().message).toBeTruthy();
    const draft = readDraft(localStorage, note.id);
    expect(draft?.text).toBe(ed.text);
    // The local commit is the new base.
    expect(draft?.baseRev).not.toBe(note.rev);
    // Retried on the next trigger, with no new typing.
    await act(() => flow().saveNow());
    expect(posts()).toHaveLength(2);
    expect(flow().status.kind).toBe('saved');
    expect(await remoteText(note.file)).toBe(ed.text.trimEnd());
    expect(readDraft(localStorage, note.id)).toBeNull();
  });

  it('202, then more typing: the retry sends it against the local commit', async () => {
    const { note, ed, flow, type } = await open('Raised bed layout');
    await type(ed.text.replace('no-dig', 'no-dig (cardboard)'));
    const parked = `${fx.remote.bare}.away`;
    renameSync(fx.remote.bare, parked);
    try {
      await act(() => flow().saveNow());
    } finally {
      renameSync(parked, fx.remote.bare);
    }
    expect(flow().status.kind).toBe('not-synced');
    const local = readDraft(localStorage, note.id)?.baseRev;
    expect(local).not.toBe(note.rev);
    await type(ed.text.replace('Three beds', 'Three long beds'));
    await act(() => flow().saveNow());
    expect(flow().status.kind).toBe('saved');
    const retry = JSON.parse(posts()[1]!.body as string) as { baseRev: string; text: string };
    expect(retry.baseRev).toBe(local);
    expect(await remoteText(note.file)).toBe(ed.text.trimEnd());
    expect(readDraft(localStorage, note.id)).toBeNull();
  });

  it('network failure retried on online', async () => {
    const { note, ed, flow, type } = await open('Seed starting indoors');
    await type(ed.text.replace('room temperature', 'a warm room temperature'));
    fx.setOffline(true);
    await act(() => flow().saveNow());
    expect(flow().status.kind).toBe('not-synced');
    expect(flow().message).toBe(OFFLINE_MESSAGE);
    expect(readDraft(localStorage, note.id)?.text).toBe(ed.text);
    fx.setOffline(false);
    await act(() => window.dispatchEvent(new Event('online')));
    await vi.waitFor(() => expect(flow().status.kind).toBe('saved'), WAIT);
    expect(posts()).toHaveLength(2);
    expect(await remoteText(note.file)).toBe(ed.text.trimEnd());
    expect(readDraft(localStorage, note.id)).toBeNull();
  });

  it('403 shows Not synced with sentence', async () => {
    const ro = await startFixtureApi(READ_VIEW, {
      writes: {
        enabled: false,
        reason: 'no deploy key',
        message: 'Writes disabled: no deploy key',
      },
    });
    try {
      const before = await ro.remoteHead();
      const { note, ed, flow, type } = await open('Compost basics', ro.api, ro);
      await type(ed.text.replace('slow', 'very slow'));
      await act(() => flow().saveNow());
      expect(flow().status.kind).toBe('not-synced');
      expect(flow().message).toBe('Writes disabled: no deploy key');
      expect(readDraft(localStorage, note.id)?.text).toBe(ed.text);
      expect(await ro.remoteHead()).toBe(before);
    } finally {
      cleanup();
      await ro.close();
    }
  });
});

describe('a pending save across reload (C07)', () => {
  /**
   * Saves an edit of `title` while the remote is unreachable (202: committed
   * on the server's clone, not pushed), then "reloads": the editor unmounts
   * (its leave runs, still unreachable) and the note is opened again. Returns
   * the new editor, its restore result, the remote head before the save
   * (`head`), the API calls the new editor starts (`apiCalls`), and a
   * function that brings the remote back.
   */
  async function reloadAfter202(title: string, api: NotesApi = fx.api) {
    const first = await open(title, api);
    await first.type(first.ed.text.replace('no-dig', 'no-dig (leaf mould)'));
    const typed = first.ed.text;
    const head = await fx.remoteHead();
    const parked = `${fx.remote.bare}.away`;
    renameSync(fx.remote.bare, parked);
    let back = false;
    const unpark = () => {
      if (!back) renameSync(parked, fx.remote.bare);
      back = true;
    };
    try {
      await act(() => first.flow().saveNow());
      expect(first.flow().status.kind).toBe('not-synced');
      cleanup();
      fx.calls.length = 0;
      const apiCalls: string[] = [];
      const recording: NotesApi = {
        ...fx.api,
        getNote(...a) {
          apiCalls.push('GET');
          return fx.api.getNote(...a);
        },
        saveNote(...a) {
          apiCalls.push('POST');
          return fx.api.saveNote(...a);
        },
      };
      const again = await open(title, recording);
      // The server serves its own unpushed commit: the same text as the draft.
      expect(again.note.text).toBe(typed);
      let found!: ReturnType<SaveFlow['restoreDraft']>;
      act(() => {
        found = again.flow().restoreDraft(again.note);
      });
      return { ...again, found, typed, head, apiCalls, unpark, note: first.note };
    } catch (e) {
      unpark();
      throw e;
    }
  }

  it('after a 202: restored as Not synced, not deleted, not retried silently; Save pushes it', async () => {
    const r = await reloadAfter202('Raised bed layout');
    try {
      expect(r.found.kind).toBe('restore');
      if (r.found.kind !== 'restore') return;
      r.ed.text = r.found.draft.text;
      expect(r.ed.text).toBe(r.typed);
      expect(r.flow().status.kind).toBe('not-synced');
      expect(r.flow().message).toBe(PENDING_MESSAGE);
      expect(readDraft(localStorage, r.note.id)).toMatchObject({ text: r.typed, notSynced: true });
      // No silent retry: no idle save, none on online.
      r.unpark();
      await act(() => vi.advanceTimersByTime(20_000));
      await act(() => window.dispatchEvent(new Event('online')));
      expect(r.apiCalls).toEqual([]);
      expect(posts()).toHaveLength(0);
      expect(await fx.remoteHead()).toBe(r.head);
      // An explicit Save pushes it.
      await act(() => r.flow().saveNow());
      expect(posts()).toHaveLength(1);
      expect(r.flow().status.kind).toBe('saved');
      expect(await remoteText(r.note.file)).toBe(r.typed.trimEnd());
      expect(readDraft(localStorage, r.note.id)).toBeNull();
    } finally {
      r.unpark();
    }
  });

  it('after a 202 whose commit could not be verified: the same', async () => {
    let failGet = false;
    const api: NotesApi = {
      ...fx.api,
      async getNote(...a) {
        if (failGet) {
          failGet = false;
          throw new TypeError('Failed to fetch');
        }
        return fx.api.getNote(...a);
      },
    };
    const wrapped: NotesApi = {
      ...api,
      async saveNote(...a) {
        const res = await fx.api.saveNote(...a);
        failGet = true; // the refresh after this save fails
        return res;
      },
    };
    const r = await reloadAfter202('Raised bed layout', wrapped);
    try {
      expect(r.found.kind).toBe('restore');
      if (r.found.kind !== 'restore') return;
      expect(r.found.draft.unverified?.sent).toBe(r.typed);
      r.ed.text = r.found.draft.text;
      expect(r.flow().status.kind).toBe('not-synced');
      r.unpark();
      await act(() => vi.advanceTimersByTime(20_000));
      await act(() => window.dispatchEvent(new Event('online')));
      expect(r.apiCalls).toEqual([]);
      expect(posts()).toHaveLength(0);
      expect(await fx.remoteHead()).toBe(r.head);
      expect(readDraft(localStorage, r.note.id)?.unverified).toBeDefined();
      await act(() => r.flow().saveNow());
      expect(posts()).toHaveLength(1);
      expect(r.flow().status.kind).toBe('saved');
      expect(await remoteText(r.note.file)).toBe(r.typed.trimEnd());
      expect(readDraft(localStorage, r.note.id)).toBeNull();
    } finally {
      r.unpark();
    }
  });

  it('V6: StrictMode effect replay sends nothing; a real unmount then sends the draft', async () => {
    const note = { id: 'strict-note', file: 'strict.org', rev: 'r1', text: 'A\n' };
    const sent: string[] = [];
    const api: Pick<NotesApi, 'saveNote' | 'getNote'> = {
      saveNote: (_id, body) => {
        sent.push(body.text);
        return new Promise<SaveResult>(() => undefined);
      },
      getNote: () => new Promise<NoteResponse>(() => undefined),
    };
    const draft = {
      v: 1 as const,
      noteId: note.id,
      file: note.file,
      baseRev: note.rev,
      baseText: note.text,
      text: 'B\n',
      updatedAt: 42,
      notSynced: true as const,
    };
    writeDraft(localStorage, draft);
    // The save flow's effect, then the draft adopted (EditorScreen's order).
    const hook = renderHook(
      () => {
        const flow = useSaveFlow({
          api,
          note,
          getText: () => draft.text,
          applyRemote: () => undefined,
          storage: localStorage,
          device: 'Browser',
        });
        // Once per mount, as EditorScreen does.
        // eslint-disable-next-line react-hooks/exhaustive-deps
        useEffect(() => flow.adoptDraft(draft), []);
        return flow;
      },
      { wrapper: StrictMode },
    );
    await act(() => Promise.resolve());
    expect(sent).toEqual([]);
    expect(hook.result.current.status.kind).toBe('not-synced');
    expect(readDraft(localStorage, note.id)).toMatchObject({ text: 'B\n', notSynced: true });
    // Leaving the note sends it.
    hook.unmount();
    expect(sent).toEqual([]);
    await act(() => Promise.resolve());
    expect(sent).toEqual(['B\n']);
  });

  it('r2-correctness-1: StrictMode replay sends nothing when storage fails; leave rules still apply', async () => {
    const note = { id: 'strict-full', file: 'strict.org', rev: 'r1', text: 'A\n' };
    const sent: string[] = [];
    const api: Pick<NotesApi, 'saveNote' | 'getNote'> = {
      saveNote: (_id, body) => {
        sent.push(body.text);
        return new Promise<SaveResult>(() => undefined);
      },
      getNote: () => new Promise<NoteResponse>(() => undefined),
    };
    // Reads work, every write fails (quota).
    const storage = {
      getItem: (k: string) => localStorage.getItem(k),
      setItem: () => {
        throw new DOMException('full', 'QuotaExceededError');
      },
      removeItem: (k: string) => localStorage.removeItem(k),
    };
    const mount = (draft: Draft) =>
      renderHook(
        () => {
          const flow = useSaveFlow({
            api,
            note,
            getText: () => draft.text,
            applyRemote: () => undefined,
            storage,
            device: 'Browser',
          });
          // eslint-disable-next-line react-hooks/exhaustive-deps
          useEffect(() => flow.adoptDraft(draft), []);
          return flow;
        },
        { wrapper: StrictMode },
      );
    const base = {
      v: 1 as const,
      noteId: note.id,
      file: note.file,
      baseRev: note.rev,
      baseText: note.text,
      updatedAt: 42,
    };
    // A pending draft: nothing sent on mount, the real unmount sends it.
    const pending = mount({ ...base, text: 'B\n', notSynced: true });
    await act(() => Promise.resolve());
    expect(sent).toEqual([]);
    pending.unmount();
    await act(() => Promise.resolve());
    expect(sent).toEqual(['B\n']);
    // An ordinary untouched restored draft: never sent, not even on unmount.
    sent.length = 0;
    const plain = mount({ ...base, text: 'C\n' });
    await act(() => Promise.resolve());
    expect(sent).toEqual([]);
    plain.unmount();
    await act(() => Promise.resolve());
    expect(sent).toEqual([]);
  });
});

describe('restore (AC13)', () => {
  it('restore: identical draft deleted silently', async () => {
    const note = await fx.api.getNote(fx.idOf('Compost basics'));
    writeDraft(localStorage, {
      v: 1,
      noteId: note.id,
      file: note.file,
      baseRev: note.rev,
      baseText: note.text,
      text: note.text,
      updatedAt: 0,
    });
    const { flow } = await open('Compost basics');
    expect(flow().restoreDraft(note)).toEqual({ kind: 'identical' });
    expect(readDraft(localStorage, note.id)).toBeNull();
    expect(flow().status.kind).toBe('saved');
  });

  it('restore offers draft', async () => {
    const note = await fx.api.getNote(fx.idOf('Raised bed layout'));
    const text = note.text.replace('wide enough', 'just wide enough');
    writeDraft(localStorage, {
      v: 1,
      noteId: note.id,
      file: note.file,
      baseRev: note.rev,
      baseText: note.text,
      text,
      updatedAt: 0,
    });
    const { ed, flow, type } = await open('Raised bed layout');
    const found = flow().restoreDraft(note);
    expect(found.kind).toBe('restore');
    if (found.kind !== 'restore') return;
    expect(found.draft.text).toBe(text);
    ed.text = found.draft.text;
    // No idle save, no leave save until the user types or taps Save.
    await act(() => vi.advanceTimersByTime(20_000));
    await act(() => flow().leave());
    await act(() => window.dispatchEvent(new Event('online')));
    expect(posts()).toHaveLength(0);
    expect(readDraft(localStorage, note.id)?.text).toBe(text);
    // Typing makes it an ordinary edit again.
    await type(ed.text.replace('just wide enough', 'just about wide enough'));
    await act(() => vi.advanceTimersByTime(5000));
    await vi.waitFor(() => expect(flow().status.kind).toBe('saved'), WAIT);
    expect(posts()).toHaveLength(1);
    expect(await remoteText(note.file)).toContain('just about wide enough');
  });

  it('discard deletes the draft', async () => {
    const note = await fx.api.getNote(fx.idOf('Raised bed layout'));
    writeDraft(localStorage, {
      v: 1,
      noteId: note.id,
      file: note.file,
      baseRev: note.rev,
      baseText: note.text,
      text: note.text + 'extra\n',
      updatedAt: 0,
    });
    const { flow } = await open('Raised bed layout');
    expect(flow().restoreDraft(note).kind).toBe('restore');
    act(() => flow().discardDraft());
    expect(readDraft(localStorage, note.id)).toBeNull();
    await act(() => flow().leave());
    expect(posts()).toHaveLength(0);
  });

  it('unknown base sentence', async () => {
    const note = await fx.api.getNote(fx.idOf('Seed starting indoors'));
    const text = note.text.replace('damp mix', 'damp seed mix');
    writeDraft(localStorage, {
      v: 1,
      noteId: note.id,
      file: note.file,
      baseRev: 'f'.repeat(40),
      baseText: note.text,
      text,
      updatedAt: 0,
    });
    const { ed, flow } = await open('Seed starting indoors');
    expect(flow().restoreDraft(note).kind).toBe('restore');
    ed.text = text;
    await act(() => flow().saveNow());
    expect(flow().status.kind).toBe('not-synced');
    expect(flow().message).toBe(UNKNOWN_BASE_MESSAGE);
    expect(readDraft(localStorage, note.id)?.text).toBe(text);
  });
});

describe('foldRemote', () => {
  const sent = 'alpha\nbeta\ngamma\n';
  /** The fold, which these cases expect to merge. */
  const fold = (a: string, b: string, c: string) => {
    const r = foldRemote(a, b, c);
    expect(r).not.toBeNull();
    return r!;
  };

  it('returns nothing when the server kept the sent text', () => {
    const r = fold(sent, sent, sent + 'x');
    expect(r.changes.empty).toBe(true);
    expect(r.text).toBe(sent + 'x');
  });

  it('applies the server change when nothing was typed since', () => {
    const server = 'alpha\nbeta (upstream)\ngamma\n';
    const r = fold(sent, server, sent);
    expect(r.text).toBe(server);
  });

  it('maps the server change through typing made since the save', () => {
    const server = 'alpha\nbeta\ngamma (upstream)\n';
    const current = 'ALPHA first\nalpha\nbeta\ngamma\n';
    const r = fold(sent, server, current);
    expect(r.text).toBe('ALPHA first\nalpha\nbeta\ngamma (upstream)\n');
    expect(r.changes.apply(Text.of(current.split('\n'))).toString()).toBe(r.text);
  });

  it('keeps CR bytes and a missing final newline', () => {
    const crlf = 'one\r\ntwo\r\nthree';
    const server = 'one\r\ntwo (upstream)\r\nthree';
    const current = 'one typed\r\ntwo\r\nthree';
    expect(fold(crlf, server, current).text).toBe('one typed\r\ntwo (upstream)\r\nthree');
  });

  it('C03: changes on adjacent lines still merge', () => {
    const server = 'alpha\nbeta (upstream)\ngamma\n';
    const current = 'alpha (typed)\nbeta\ngamma (typed)\n';
    expect(fold(sent, server, current).text).toBe(
      'alpha (typed)\nbeta (upstream)\ngamma (typed)\n',
    );
  });

  it('C03: red -> blue upstream and red -> green typed is a conflict, never joined', () => {
    // Before the fix this gave 'A\ngblueen\n'.
    expect(foldRemote('A\nred\n', 'A\nblue\n', 'A\ngreen\n')).toBeNull();
  });

  it('C03: two edits of one line at different places are a conflict (by line, as git merges)', () => {
    const line = 'the quick brown fox\n';
    expect(foldRemote(line, 'the slow brown fox\n', 'the quick brown dog\n')).toBeNull();
  });

  it('C03: a server insertion inside a line deleted locally is a conflict', () => {
    expect(foldRemote(sent, 'alpha\nbeta and more\ngamma\n', 'alpha\ngamma\n')).toBeNull();
  });

  it('C03: joining two lines upstream and editing the second line locally is a conflict', () => {
    expect(foldRemote('public\nSECRET', 'publicSECRET', 'public\nPRIVATE')).toBeNull();
  });

  it('C03: joining two lines locally and editing the second line upstream is a conflict', () => {
    expect(foldRemote('public\nSECRET', 'public\nPRIVATE', 'publicSECRET')).toBeNull();
  });

  it('r2-correctness-2: replacing a whole line by text without a line break joins the next line: a conflict', () => {
    expect(foldRemote('x\nPRIVATE', 'x\nPRIVATEx', 'PUBLICPRIVATE')).toBeNull();
    expect(foldRemote('x\r\nPRIVATE', 'x\r\nPRIVATEx', 'PUBLICPRIVATE')).toBeNull();
    expect(foldRemote('x\nPRIVATE', 'PUBLICPRIVATE', 'x\nPRIVATEx')).toBeNull();
  });

  it('C03: deleting a whole line next to an edit of the following line still merges', () => {
    const server = 'alpha\nbeta\ngamma (upstream)\n';
    expect(fold(sent, server, 'alpha\ngamma\n').text).toBe('alpha\ngamma (upstream)\n');
    expect(fold(sent, 'alpha\ngamma\n', 'alpha\nbeta\ngamma (typed)\n').text).toBe(
      'alpha\ngamma (typed)\n',
    );
  });
});
