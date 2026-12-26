/** @vitest-environment jsdom */
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import {
  classifyDraft,
  createDraftWriter,
  deleteDraft,
  type Draft,
  type DraftStorage,
  draftKey,
  onDraftsChanged,
  readDraft,
  replaceDraftIf,
  setAside,
  writeDraft,
  onlyAwaitedPush,
} from './drafts';
import { deviceLabel } from './device';
import { SaveController } from './useSaveFlow';

const NOTE = { id: 'note-1', file: 'garden/sample.org', rev: 'a'.repeat(40), text: 'one\n' };

const draft = (text: string, extra: Partial<Draft> = {}): Draft => ({
  v: 1,
  noteId: NOTE.id,
  file: NOTE.file,
  baseRev: NOTE.rev,
  baseText: NOTE.text,
  text,
  updatedAt: 1000,
  ...extra,
});

/** localStorage with a write counter. */
function countingStorage() {
  const writes: string[] = [];
  const storage: DraftStorage = {
    getItem: (k) => localStorage.getItem(k),
    setItem: (k, v) => {
      writes.push(v);
      localStorage.setItem(k, v);
    },
    removeItem: (k) => localStorage.removeItem(k),
  };
  return { storage, writes };
}

const quotaStorage = (): DraftStorage => ({
  getItem: () => null,
  setItem: () => {
    throw new DOMException('quota', 'QuotaExceededError');
  },
  removeItem: () => undefined,
});

beforeEach(() => localStorage.clear());
afterEach(() => vi.useRealTimers());

describe('draft storage', () => {
  it('tells listeners when a set-aside draft is rewritten into another slot', async () => {
    const kept = draft('two\n', { conflictId: 'c1' });
    writeDraft(localStorage, kept);
    expect(setAside(localStorage, kept)).toBe(true);
    await Promise.resolve();
    const heard = vi.fn();
    const stop = onDraftsChanged(heard);

    expect(replaceDraftIf(localStorage, kept, { ...kept, conflictId: 'c2' })).toBe(true);
    await Promise.resolve();
    stop();

    expect(heard).toHaveBeenCalled();
  });

  it('round-trips under orp-draft:<noteId>', () => {
    expect(writeDraft(localStorage, draft('two\n'))).toEqual({ ok: true });
    expect(localStorage.getItem('orp-draft:note-1')).not.toBeNull();
    expect(draftKey('x')).toBe('orp-draft:x');
    expect(readDraft(localStorage, NOTE.id)).toEqual(draft('two\n'));
    deleteDraft(localStorage, NOTE.id);
    expect(readDraft(localStorage, NOTE.id)).toBeNull();
  });

  it('ignores unreadable or foreign values', () => {
    localStorage.setItem(draftKey(NOTE.id), '{not json');
    expect(readDraft(localStorage, NOTE.id)).toBeNull();
    localStorage.setItem(draftKey(NOTE.id), JSON.stringify({ ...draft('x'), v: 2 }));
    expect(readDraft(localStorage, NOTE.id)).toBeNull();
    localStorage.setItem(draftKey(NOTE.id), JSON.stringify({ ...draft('x'), noteId: 'other' }));
    expect(readDraft(localStorage, NOTE.id)).toBeNull();
  });

  it('classifies a draft on open', () => {
    expect(classifyDraft(localStorage, NOTE)).toEqual({ kind: 'none' });
    writeDraft(localStorage, draft(NOTE.text));
    expect(classifyDraft(localStorage, NOTE)).toEqual({ kind: 'identical' });
    expect(readDraft(localStorage, NOTE.id)).toBeNull();
    writeDraft(localStorage, draft('two\n'));
    expect(classifyDraft(localStorage, NOTE)).toEqual({ kind: 'restore', draft: draft('two\n') });
  });

  it('C07: a draft whose save is pending is kept even when it equals the server text', () => {
    const notSynced = draft(NOTE.text, { notSynced: true });
    writeDraft(localStorage, notSynced);
    expect(readDraft(localStorage, NOTE.id)).toEqual(notSynced);
    expect(classifyDraft(localStorage, NOTE)).toEqual({ kind: 'restore', draft: notSynced });
    const unverified = draft(NOTE.text, { unverified: { rev: 'b'.repeat(40), sent: NOTE.text } });
    writeDraft(localStorage, unverified);
    expect(classifyDraft(localStorage, NOTE)).toEqual({ kind: 'restore', draft: unverified });
    expect(readDraft(localStorage, NOTE.id)).toEqual(unverified);
  });

  it('C07: malformed pending fields make the draft unreadable', () => {
    localStorage.setItem(draftKey(NOTE.id), JSON.stringify({ ...draft('x'), notSynced: 'yes' }));
    expect(readDraft(localStorage, NOTE.id)).toBeNull();
    localStorage.setItem(
      draftKey(NOTE.id),
      JSON.stringify({ ...draft('x'), unverified: { rev: 1 } }),
    );
    expect(readDraft(localStorage, NOTE.id)).toBeNull();
  });
});

describe('draft writer', () => {
  it('written on change (coalesced)', () => {
    vi.useFakeTimers();
    const { storage, writes } = countingStorage();
    const writer = createDraftWriter({ storage, noteId: NOTE.id });
    let text = NOTE.text;
    for (let i = 0; i < 20; i++) {
      text += 'x';
      writer.schedule(() => draft(text));
      vi.advanceTimersByTime(20);
    }
    // 400 ms of typing at one key per 20 ms: at most one write per 250 ms.
    expect(writes.length).toBe(1);
    vi.advanceTimersByTime(250);
    expect(writes.length).toBe(2);
    expect(readDraft(storage, NOTE.id)?.text).toBe(text);
    // Nothing pending: no more writes.
    vi.advanceTimersByTime(1000);
    expect(writes.length).toBe(2);
  });

  it('flush writes at once and null deletes', () => {
    vi.useFakeTimers();
    const { storage, writes } = countingStorage();
    const writer = createDraftWriter({ storage, noteId: NOTE.id });
    writer.schedule(() => draft('two\n'));
    expect(writer.pending).toBe(true);
    expect(writer.flush()).toBe(true);
    expect(writes.length).toBe(1);
    expect(writer.pending).toBe(false);
    writer.schedule(() => null);
    writer.flush();
    expect(readDraft(storage, NOTE.id)).toBeNull();
  });

  it('flushed on pagehide', () => {
    vi.useFakeTimers();
    const { storage, writes } = countingStorage();
    let text = NOTE.text;
    const api = {
      saveNote: vi.fn(() => new Promise<never>(() => undefined)),
      getNote: vi.fn(() => new Promise<never>(() => undefined)),
    };
    const flow = new SaveController({
      note: NOTE,
      api,
      getText: () => text,
      applyRemote: () => undefined,
      storage,
      device: 'Browser',
    });
    window.addEventListener('pagehide', () => void flow.leave(), { once: true });
    text = 'one\ntwo\n';
    flow.onChange();
    expect(writes.length).toBe(0);
    window.dispatchEvent(new Event('pagehide'));
    // Written synchronously inside the event, before any timer runs.
    expect(writes.length).toBe(1);
    expect(readDraft(storage, NOTE.id)?.text).toBe('one\ntwo\n');
    expect(api.saveNote).toHaveBeenCalledTimes(1);
  });

  it('quota error is reported, not thrown, and the draft stays pending', () => {
    vi.useFakeTimers();
    const onError = vi.fn();
    const writer = createDraftWriter({ storage: quotaStorage(), noteId: NOTE.id, onError });
    writer.schedule(() => draft('two\n'));
    expect(() => vi.advanceTimersByTime(250)).not.toThrow();
    expect(onError).toHaveBeenCalledTimes(1);
    expect((onError.mock.calls[0]?.[0] as DOMException).name).toBe('QuotaExceededError');
    expect(writer.pending).toBe(true);
    expect(writer.flush()).toBe(false);
    expect(onError).toHaveBeenCalledTimes(2);
  });

  it('quota error shows Not synced and saves at once', () => {
    vi.useFakeTimers();
    let text = NOTE.text;
    const api = {
      saveNote: vi.fn(() => new Promise<never>(() => undefined)),
      getNote: vi.fn(() => new Promise<never>(() => undefined)),
    };
    const flow = new SaveController({
      note: NOTE,
      api,
      getText: () => text,
      applyRemote: () => undefined,
      storage: quotaStorage(),
      device: 'Browser',
    });
    text = 'two\n';
    flow.onChange();
    vi.advanceTimersByTime(250);
    // The save started at once (before the 5 s idle timer), so the status is Saving.
    expect(api.saveNote).toHaveBeenCalledTimes(1);
    expect(flow.getState().status).toEqual({ kind: 'saving' });
  });
});

describe('device label', () => {
  it('names iPhone, iPad and Browser', () => {
    const iphone =
      'Mozilla/5.0 (iPhone; CPU iPhone OS 18_0 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/18.0 Mobile/15E148 Safari/604.1';
    const ipad =
      'Mozilla/5.0 (iPad; CPU OS 17_0 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/17.0 Mobile/15E148 Safari/604.1';
    const mac =
      'Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/18.0 Safari/605.1.15';
    const win =
      'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/140.0 Safari/537.36';
    expect(deviceLabel(iphone)).toBe('iPhone');
    expect(deviceLabel(ipad)).toBe('iPad');
    expect(deviceLabel(mac, 5)).toBe('iPad');
    expect(deviceLabel(mac)).toBe('Browser');
    expect(deviceLabel(win)).toBe('Browser');
  });
});

describe('onlyAwaitedPush', () => {
  const awaiting: Draft = {
    v: 1,
    noteId: 'n-1',
    file: 'permanent/sample.org',
    baseRev: 'r2',
    baseText: '* Pond\n',
    text: '* Pond\n',
    updatedAt: 0,
    notSynced: true,
    committed: 'r2',
  };

  it('is true for a committed save that nothing was typed after', () => {
    expect(onlyAwaitedPush(awaiting)).toBe(true);
  });

  it('is false when text was typed after the commit', () => {
    expect(onlyAwaitedPush({ ...awaiting, text: '* Pond\nHerons.\n' })).toBe(false);
  });
});
