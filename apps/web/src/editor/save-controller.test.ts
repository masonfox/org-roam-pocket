/**
 * The save controller against a scripted API (batch 6 review fixes): each
 * save and refresh answers only when the test says so, so the order of
 * responses, typing and leaving can be set exactly. Drafts go to an in-memory
 * storage shared between controllers (two tabs).
 */
import { Text } from '@codemirror/state';
import { afterEach, describe, expect, it, vi } from 'vitest';
import type { NoteResponse, SaveRequest, SaveResult } from '../api/client';
import { readDraft, writeDraft, type DraftStorage } from './drafts';
import { confirmPushed } from './push-confirmed';
import { PENDING_MESSAGE, SaveController, type SaveFlowNote } from './useSaveFlow';

const NOTE: SaveFlowNote = {
  id: 'note-1',
  file: 'note.org',
  rev: 'r1',
  text: 'alpha\nbeta\ngamma\n',
};

function memoryStorage(): DraftStorage {
  const m = new Map<string, string>();
  return {
    getItem: (k) => m.get(k) ?? null,
    setItem: (k, v) => void m.set(k, v),
    removeItem: (k) => void m.delete(k),
  };
}

/** A promise the test settles. */
function deferred<T>() {
  let resolve!: (v: T) => void;
  let reject!: (e: unknown) => void;
  const promise = new Promise<T>((res, rej) => {
    resolve = res;
    reject = rej;
  });
  return { promise, resolve, reject };
}

const tick = () => new Promise((r) => setTimeout(r, 0));

const controllers: SaveController[] = [];
afterEach(() => {
  for (const c of controllers.splice(0)) c.dispose();
});

/** One editor: a plain-string buffer, a controller, and the calls it made. */
function editor(
  storage: DraftStorage,
  note: SaveFlowNote = NOTE,
  Controller: typeof SaveController = SaveController,
) {
  const saves: { body: SaveRequest; answer: ReturnType<typeof deferred<SaveResult>> }[] = [];
  const gets: ReturnType<typeof deferred<NoteResponse>>[] = [];
  const ed = { text: note.text };
  const ctl = new Controller({
    note,
    storage,
    device: 'Browser',
    idleMs: 60_000,
    draftIntervalMs: 60_000,
    api: {
      saveNote: (_id, body) => {
        const answer = deferred<SaveResult>();
        saves.push({ body, answer });
        return answer.promise;
      },
      getNote: () => {
        const answer = deferred<NoteResponse>();
        gets.push(answer);
        return answer.promise;
      },
    },
    getText: () => ed.text,
    applyRemote: (changes, text) => {
      ed.text = changes.apply(Text.of(ed.text.split('\n'))).toString();
      expect(ed.text).toBe(text);
    },
  });
  controllers.push(ctl);
  const type = (text: string) => {
    ed.text = text;
    ctl.onChange();
  };
  /** The refresh GET answer for the note at `rev` with `text`. */
  const fresh = (rev: string, text: string): NoteResponse => ({
    id: note.id,
    title: 'Note',
    aliases: [],
    file: note.file,
    level: 0,
    olp: null,
    tags: [],
    type: 'note',
    rev,
    text,
    backlinks: [],
  });
  return { ctl, ed, saves, gets, type, fresh };
}

describe('two tabs on one storage (round 3, HB)', () => {
  it("a late conflict never writes over the other tab's draft, even of the same generation: not on Close, not on unmount", async () => {
    const storage = memoryStorage();
    // Two pages: each counts its own generations, so both start at 1.
    vi.resetModules();
    const tabA = await import('./useSaveFlow');
    vi.resetModules();
    const tabB = await import('./useSaveFlow');
    const a = editor(storage, NOTE, tabA.SaveController);
    const b = editor(storage, NOTE, tabB.SaveController);
    a.type('alpha\nbeta (A)\ngamma\n');
    const done = a.ctl.saveNow();
    expect(readDraft(storage, NOTE.id)?.text).toBe('alpha\nbeta (A)\ngamma\n');
    // The other tab types and keeps its draft.
    const textB = 'alpha\nbeta\ngamma (B)\n';
    b.type(textB);
    b.ctl.flushDraft();
    const kept = readDraft(storage, NOTE.id);
    expect(kept?.text).toBe(textB);
    a.saves[0]!.answer.resolve({ kind: 'conflict', conflictId: 'c-late' });
    await done;
    expect(readDraft(storage, NOTE.id)).toEqual(kept);
    // Close (keepDraft), the unmount flush and leaving leave it alone too.
    a.ctl.keepDraft();
    a.ctl.flushDraft();
    await a.ctl.leave();
    expect(readDraft(storage, NOTE.id)).toEqual(kept);
    // B's own writes still go through.
    b.type('alpha\nbeta\ngamma (B2)\n');
    b.ctl.flushDraft();
    expect(readDraft(storage, NOTE.id)?.text).toBe('alpha\nbeta\ngamma (B2)\n');
  });

  it('each controller has its own writer id, stored with its draft', () => {
    const storage = memoryStorage();
    const a = editor(storage);
    a.type('alpha\nbeta (A)\ngamma\n');
    a.ctl.flushDraft();
    const first = readDraft(storage, NOTE.id)?.writer;
    expect(typeof first).toBe('string');
    const b = editor(storage);
    b.type('alpha\nbeta (B)\ngamma\n');
    b.ctl.flushDraft();
    const second = readDraft(storage, NOTE.id)?.writer;
    expect(typeof second).toBe('string');
    expect(second).not.toBe(first);
  });
});

describe('a finished save and drafts written by others', () => {
  it("does not delete another controller's newer draft", async () => {
    const storage = memoryStorage();
    const a = editor(storage);
    const b = editor(storage);
    const textA = 'alpha\nbeta (A)\ngamma\n';
    a.type(textA);
    const done = a.ctl.saveNow();
    a.saves[0]!.answer.resolve({ kind: 'saved', rev: 'r2', changed: true });
    await tick();
    // While A's refresh is pending, the other tab stores its own draft.
    const textB = 'alpha\nbeta\ngamma (B)\n';
    b.type(textB);
    void b.ctl.saveNow();
    expect(readDraft(storage, NOTE.id)?.text).toBe(textB);
    a.gets[0]!.resolve(a.fresh('r2', textA));
    await done;
    expect(a.ctl.getState().status.kind).toBe('saved');
    expect(readDraft(storage, NOTE.id)?.text).toBe(textB);
  });

  it('keeps a draft with the same text but other metadata', async () => {
    const storage = memoryStorage();
    const a = editor(storage);
    const textA = 'alpha\nbeta (A)\ngamma\n';
    a.type(textA);
    const done = a.ctl.saveNow();
    a.saves[0]!.answer.resolve({ kind: 'saved', rev: 'r2', changed: true });
    await tick();
    const other = {
      v: 1 as const,
      noteId: NOTE.id,
      file: NOTE.file,
      baseRev: 'r9',
      baseText: NOTE.text,
      text: textA,
      updatedAt: 1,
      conflictId: 'c-1',
    };
    writeDraft(storage, other);
    a.gets[0]!.resolve(a.fresh('r2', textA));
    await done;
    expect(readDraft(storage, NOTE.id)).toEqual(other);
  });

  it("keeps another controller's draft with the same text whose save is still owed", async () => {
    const storage = memoryStorage();
    const TEXT_B = 'alpha\nbeta (B)\ngamma\n';
    const a = editor(storage);
    a.type(TEXT_B);
    const doneA = a.ctl.saveNow();
    a.saves[0]!.answer.resolve({ kind: 'saved', rev: 'r2', changed: true });
    await tick();
    // A's refresh is held while B saves the same text: 202, its refresh fails.
    const b = editor(storage);
    b.type(TEXT_B);
    const doneB = b.ctl.saveNow();
    b.saves[0]!.answer.resolve({ kind: 'not-synced', rev: 'r3', message: 'not pushed' });
    await tick();
    b.gets[0]!.reject(new TypeError('Failed to fetch'));
    await doneB;
    expect(readDraft(storage, NOTE.id)?.unverified?.rev).toBe('r3');
    a.gets[0]!.resolve(a.fresh('r2', TEXT_B));
    await doneA;
    expect(readDraft(storage, NOTE.id)).toMatchObject({
      notSynced: true,
      unverified: { rev: 'r3', sent: TEXT_B },
    });
  });

  it("keeps another controller's draft that differs only by notSynced (its save went offline)", async () => {
    const storage = memoryStorage();
    const TEXT_B = 'alpha\nbeta (B)\ngamma\n';
    const a = editor(storage);
    a.type(TEXT_B);
    const doneA = a.ctl.saveNow();
    a.saves[0]!.answer.resolve({ kind: 'saved', rev: 'r2', changed: true });
    await tick();
    // A's refresh is held while B saves the same text on the same base: offline.
    const b = editor(storage);
    b.type(TEXT_B);
    const doneB = b.ctl.saveNow();
    b.saves[0]!.answer.resolve({ kind: 'offline' });
    await doneB;
    const stored = readDraft(storage, NOTE.id);
    expect(stored).toMatchObject({ baseRev: NOTE.rev, text: TEXT_B, notSynced: true });
    expect(stored?.unverified).toBeUndefined();
    a.gets[0]!.resolve(a.fresh('r2', TEXT_B));
    await doneA;
    expect(readDraft(storage, NOTE.id)).toEqual(stored);
  });

  it.each([
    ['another sent text', { rev: 'r2', sent: 'alpha\nother\ngamma\n' }],
    ['another revision', { rev: 'r7', sent: 'alpha\nbeta (P)\ngamma\n' }],
  ])(
    'keeps a draft with the same notSynced but other unverified metadata (%s)',
    async (_name, unverified) => {
      const storage = memoryStorage();
      const TEXT_P = 'alpha\nbeta (P)\ngamma\n';
      const pending = {
        v: 1 as const,
        noteId: NOTE.id,
        file: NOTE.file,
        baseRev: NOTE.rev,
        baseText: NOTE.text,
        text: TEXT_P,
        updatedAt: 1,
        notSynced: true as const,
        unverified: { rev: 'r2', sent: TEXT_P },
      };
      // A adopts a pending draft with an unverified commit and saves it.
      const a = editor(storage);
      a.ctl.adoptDraft(pending);
      a.ed.text = TEXT_P;
      const doneA = a.ctl.saveNow();
      expect(readDraft(storage, NOTE.id)).toMatchObject({
        notSynced: true,
        unverified: pending.unverified,
      });
      // The refresh first (verify), then the save itself.
      a.gets[0]!.resolve(a.fresh('r2', TEXT_P));
      await tick();
      a.saves[0]!.answer.resolve({ kind: 'saved', rev: 'r3', changed: true });
      await tick();
      // While A's last refresh is held, another editor stores the same draft
      // with other unverified metadata.
      const other = { ...readDraft(storage, NOTE.id)!, unverified };
      writeDraft(storage, other);
      a.gets[1]!.resolve(a.fresh('r3', TEXT_P));
      await doneA;
      expect(a.ctl.getState().status.kind).toBe('saved');
      expect(readDraft(storage, NOTE.id)).toEqual(other);
    },
  );

  it('deletes its own draft after the save', async () => {
    const storage = memoryStorage();
    const a = editor(storage);
    const textA = 'alpha\nbeta (A)\ngamma\n';
    a.type(textA);
    const done = a.ctl.saveNow();
    expect(readDraft(storage, NOTE.id)?.text).toBe(textA);
    a.saves[0]!.answer.resolve({ kind: 'saved', rev: 'r2', changed: true });
    await tick();
    a.gets[0]!.resolve(a.fresh('r2', textA));
    await done;
    expect(readDraft(storage, NOTE.id)).toBeNull();
  });
});

describe('a reversion during a save', () => {
  it('undo back to the opening text while a save is in flight keeps that text as a draft', async () => {
    const storage = memoryStorage();
    const a = editor(storage);
    const textB = 'alpha\nbeta (B)\ngamma\n';
    a.type(textB);
    const done = a.ctl.saveNow();
    // Undo to the opening text, then the page is hidden before the response.
    a.type(NOTE.text);
    void a.ctl.leave();
    expect(readDraft(storage, NOTE.id)?.text).toBe(NOTE.text);
    expect(a.saves).toHaveLength(1);
    // The server took B: the reversion is still kept, now based on B.
    a.saves[0]!.answer.resolve({ kind: 'saved', rev: 'r2', changed: true });
    await tick();
    a.gets[0]!.resolve(a.fresh('r2', textB));
    await done;
    const draft = readDraft(storage, NOTE.id);
    expect(draft?.text).toBe(NOTE.text);
    expect(draft?.baseRev).toBe('r2');
    expect(draft?.baseText).toBe(textB);
  });
});

describe('discard after a conflict', () => {
  it('is refused: the conflict draft and the read-only state stay', () => {
    const storage = memoryStorage();
    const draft = {
      v: 1 as const,
      noteId: NOTE.id,
      file: NOTE.file,
      baseRev: NOTE.rev,
      baseText: NOTE.text,
      text: `${NOTE.text}conflicting\n`,
      updatedAt: 1,
      conflictId: 'c-1',
    };
    writeDraft(storage, draft);
    const a = editor(storage);
    expect(a.ctl.restoreDraft().kind).toBe('restore');
    a.ctl.discardDraft();
    expect(readDraft(storage, NOTE.id)).toEqual(draft);
    expect(a.ctl.getState()).toMatchObject({ readOnly: true, conflictId: 'c-1' });
  });
});

describe('discard while a save is in flight (V7)', () => {
  it('is refused: the restored pending draft is sent, the base and draft unchanged', async () => {
    const storage = memoryStorage();
    const draft = {
      v: 1 as const,
      noteId: NOTE.id,
      file: NOTE.file,
      baseRev: NOTE.rev,
      baseText: NOTE.text,
      text: `${NOTE.text}restored\n`,
      updatedAt: 1,
      notSynced: true as const,
    };
    writeDraft(storage, draft);
    const a = editor(storage);
    expect(a.ctl.restoreDraft().kind).toBe('restore');
    a.ed.text = draft.text;
    // Page hidden: leaving sends the restored draft in the background.
    const done = a.ctl.leave();
    expect(a.saves).toHaveLength(1);
    expect(a.ctl.discardDraft()).toBe(false);
    expect(a.ctl.getState().status.kind).toBe('saving');
    expect(readDraft(storage, NOTE.id)).toMatchObject({ text: draft.text, notSynced: true });
    a.saves[0]!.answer.resolve({ kind: 'saved', rev: 'r2', changed: true });
    await tick();
    a.gets[0]!.resolve(a.fresh('r2', draft.text));
    await done;
    // Nothing reverted: no further save, and the next one goes on r2.
    void a.ctl.leave();
    expect(a.saves).toHaveLength(1);
    a.type(`${draft.text}more\n`);
    void a.ctl.saveNow();
    expect(a.saves[1]!.body).toMatchObject({ baseRev: 'r2', text: `${draft.text}more\n` });
  });
});

describe('the base after a save', () => {
  type Ed = ReturnType<typeof editor>;
  /**
   * Saves one change (answered `answer`, its refresh by `refresh`), then
   * types `next` (by default one more line changed) and saves again; a
   * refresh asked for before that second save is answered by `verify`.
   */
  async function saveWith(
    answer: SaveResult,
    refresh: (a: Ed) => void,
    verify?: (a: Ed) => void,
    next?: string,
  ) {
    const storage = memoryStorage();
    const a = editor(storage);
    const textA = 'alpha\nbeta (A)\ngamma\n';
    a.type(textA);
    const done = a.ctl.saveNow();
    a.saves[0]!.answer.resolve(answer);
    await tick();
    refresh(a);
    await done;
    a.type(next ?? a.ed.text.replace('gamma\n', 'gamma (more)\n'));
    const again = a.ctl.saveNow();
    await tick();
    if (verify) {
      verify(a);
      await tick();
    }
    return { a, storage, again, second: a.saves[1]?.body };
  }

  it('200, refresh serves another revision: nothing folded until the next save refreshes first', async () => {
    const later = 'alpha\nbeta (A)\ngamma\nlater\n';
    const { a, second } = await saveWith(
      { kind: 'saved', rev: 'r2', changed: true },
      (e) => e.gets[0]!.resolve(e.fresh('r3', later)),
      (e) => e.gets[1]!.resolve(e.fresh('r3', later)),
    );
    // Never sent on r1, older than the commit r2 this controller made.
    expect(second?.baseRev).toBe('r3');
    expect(second?.text).toBe('alpha\nbeta (A)\ngamma (more)\nlater\n');
    expect(a.ed.text).toBe(second?.text);
  });

  it('200, refresh serves that revision: its text is folded in and becomes the base', async () => {
    const { a, second, storage } = await saveWith(
      { kind: 'saved', rev: 'r2', changed: true },
      (e) => e.gets[0]!.resolve(e.fresh('r2', 'upstream\nalpha\nbeta (A)\ngamma\n')),
    );
    expect(a.gets).toHaveLength(1);
    expect(second?.baseRev).toBe('r2');
    expect(a.ed.text).toBe('upstream\nalpha\nbeta (A)\ngamma (more)\n');
    expect(readDraft(storage, NOTE.id)?.baseText).toBe('upstream\nalpha\nbeta (A)\ngamma\n');
  });

  it('202, refresh fails: the next save refreshes first and goes on that commit', async () => {
    const { second } = await saveWith(
      { kind: 'not-synced', rev: 'r2', message: 'not pushed' },
      (e) => e.gets[0]!.reject(new TypeError('Failed to fetch')),
      (e) => e.gets[1]!.resolve(e.fresh('r2', 'alpha\nbeta (A)\ngamma\n')),
    );
    expect(second?.baseRev).toBe('r2');
  });

  it('202, refresh serves that revision: it becomes the base', async () => {
    const { second } = await saveWith(
      { kind: 'not-synced', rev: 'r2', message: 'not pushed' },
      (e) => e.gets[0]!.resolve(e.fresh('r2', 'alpha\nbeta (A)\ngamma\n')),
    );
    expect(second?.baseRev).toBe('r2');
  });

  it('200, refresh fails, then an undo: sent on that commit, so the undo is kept', async () => {
    const { a, second } = await saveWith(
      { kind: 'saved', rev: 'r2', changed: true },
      (e) => e.gets[0]!.reject(new TypeError('Failed to fetch')),
      (e) => e.gets[1]!.resolve(e.fresh('r2', 'alpha\nbeta (A)\ngamma\n')),
      NOTE.text,
    );
    expect(second).toEqual({ text: NOTE.text, baseRev: 'r2', device: 'Browser' });
    expect(a.ed.text).toBe(NOTE.text);
  });

  it('200, refresh fails twice: Not synced, nothing sent, the draft kept; the next trigger retries', async () => {
    const { a, again, storage } = await saveWith(
      { kind: 'saved', rev: 'r2', changed: true },
      (e) => e.gets[0]!.reject(new TypeError('Failed to fetch')),
      (e) => e.gets[1]!.reject(new TypeError('Failed to fetch')),
      NOTE.text,
    );
    await again;
    expect(a.saves).toHaveLength(1);
    expect(a.ctl.getState().status.kind).toBe('not-synced');
    expect(readDraft(storage, NOTE.id)?.text).toBe(NOTE.text);
    const retry = a.ctl.saveNow();
    await tick();
    a.gets[2]!.resolve(a.fresh('r2', 'alpha\nbeta (A)\ngamma\n'));
    await tick();
    expect(a.saves[1]?.body).toMatchObject({ text: NOTE.text, baseRev: 'r2' });
    a.saves[1]!.answer.resolve({ kind: 'saved', rev: 'r3', changed: true });
    await tick();
    a.gets[3]!.resolve(a.fresh('r3', NOTE.text));
    await retry;
    expect(a.ctl.getState().status.kind).toBe('saved');
    expect(readDraft(storage, NOTE.id)).toBeNull();
  });
});

describe('overlapping edits during a save (C03)', () => {
  const OPEN: SaveFlowNote = { ...NOTE, text: 'A\nred\nz\n' };

  it('red -> blue upstream, red -> green typed during the refresh: Conflict, draft intact, nothing sent', async () => {
    const storage = memoryStorage();
    const a = editor(storage, OPEN);
    a.type('A\nred\nz (typed)\n');
    const done = a.ctl.saveNow();
    a.saves[0]!.answer.resolve({ kind: 'saved', rev: 'r2', changed: true });
    await tick();
    a.type('A\ngreen\nz (typed)\n');
    a.gets[0]!.resolve(a.fresh('r2', 'A\nblue\nz (typed)\n'));
    await done;
    expect(a.ed.text).toBe('A\ngreen\nz (typed)\n');
    expect(a.ctl.getState()).toMatchObject({
      status: { kind: 'conflict' },
      readOnly: true,
      conflictId: 'local:r2',
    });
    expect(readDraft(storage, NOTE.id)).toMatchObject({
      text: 'A\ngreen\nz (typed)\n',
      baseRev: 'r1',
      baseText: OPEN.text,
      conflictId: 'local:r2',
    });
    await a.ctl.saveNow();
    await a.ctl.leave();
    a.ctl.onOnline();
    await tick();
    expect(a.saves).toHaveLength(1);
  });

  it('a 202 whose refresh overlaps the typing is a conflict too', async () => {
    const storage = memoryStorage();
    const a = editor(storage, OPEN);
    a.type('A\nred\nz (typed)\n');
    const done = a.ctl.saveNow();
    a.saves[0]!.answer.resolve({ kind: 'not-synced', rev: 'r2', message: 'not pushed' });
    await tick();
    a.type('A\ngreen\nz (typed)\n');
    a.gets[0]!.resolve(a.fresh('r2', 'A\nblue\nz (typed)\n'));
    await done;
    expect(a.ctl.getState().conflictId).toBe('local:r2');
    expect(a.ed.text).toBe('A\ngreen\nz (typed)\n');
    expect(readDraft(storage, NOTE.id)?.conflictId).toBe('local:r2');
  });

  it('the refresh before a later save (unverified commit) overlapping the typing: Conflict, nothing sent', async () => {
    const storage = memoryStorage();
    const a = editor(storage, OPEN);
    a.type('A\nred\nz (typed)\n');
    const done = a.ctl.saveNow();
    a.saves[0]!.answer.resolve({ kind: 'saved', rev: 'r2', changed: true });
    await tick();
    a.gets[0]!.reject(new TypeError('Failed to fetch'));
    await done;
    a.type('A\ngreen\nz (typed)\n');
    const again = a.ctl.saveNow();
    await tick();
    a.gets[1]!.resolve(a.fresh('r3', 'A\nblue\nz (typed)\n'));
    await again;
    expect(a.saves).toHaveLength(1);
    expect(a.ctl.getState().conflictId).toBe('local:r3');
    expect(readDraft(storage, NOTE.id)?.text).toBe('A\ngreen\nz (typed)\n');
  });

  it('typing on another line still merges', async () => {
    const storage = memoryStorage();
    const a = editor(storage, OPEN);
    a.type('A\nred\nz (typed)\n');
    const done = a.ctl.saveNow();
    a.saves[0]!.answer.resolve({ kind: 'saved', rev: 'r2', changed: true });
    await tick();
    a.type('A (typed)\nred\nz (typed)\n');
    a.gets[0]!.resolve(a.fresh('r2', 'A\nblue\nz (typed)\n'));
    await done;
    expect(a.ed.text).toBe('A (typed)\nblue\nz (typed)\n');
    expect(a.ctl.getState().status.kind).toBe('saved');
    expect(readDraft(storage, NOTE.id)).toMatchObject({ baseRev: 'r2', text: a.ed.text });
  });
});

describe('a pending save across reload (C07)', () => {
  /** Saves one change answered 202 (`rev` r2); `refresh` answers its refresh. */
  async function pending202(
    storage: DraftStorage,
    refresh: (a: ReturnType<typeof editor>) => void,
  ) {
    const a = editor(storage);
    a.type('alpha\nbeta (A)\ngamma\n');
    const done = a.ctl.saveNow();
    a.saves[0]!.answer.resolve({ kind: 'not-synced', rev: 'r2', message: 'not pushed' });
    await tick();
    refresh(a);
    await done;
    expect(a.ctl.getState().status.kind).toBe('not-synced');
    a.ctl.dispose();
    return a;
  }
  const TEXT_A = 'alpha\nbeta (A)\ngamma\n';

  it('202, unverified commit (its refresh failed): reopened as Not synced, nothing sent until Save, which refreshes first', async () => {
    const storage = memoryStorage();
    await pending202(storage, (a) => a.gets[0]!.reject(new TypeError('Failed to fetch')));
    expect(readDraft(storage, NOTE.id)).toMatchObject({
      text: TEXT_A,
      baseRev: 'r1',
      notSynced: true,
      unverified: { rev: 'r2', sent: TEXT_A },
    });
    // Reload: the server serves its own unpushed commit, same text as the draft.
    const b = editor(storage, { ...NOTE, rev: 'r2', text: TEXT_A });
    const found = b.ctl.restoreDraft();
    expect(found.kind).toBe('restore');
    b.ed.text = TEXT_A;
    expect(b.ctl.getState()).toMatchObject({
      status: { kind: 'not-synced' },
      message: PENDING_MESSAGE,
      readOnly: false,
    });
    b.ctl.onOnline();
    await tick();
    expect(b.saves).toHaveLength(0);
    expect(b.gets).toHaveLength(0);
    expect(readDraft(storage, NOTE.id)?.notSynced).toBe(true);
    // An explicit Save: refresh first (the commit is verified), then sent on it.
    const save = b.ctl.saveNow();
    await tick();
    expect(b.gets).toHaveLength(1);
    b.gets[0]!.resolve(b.fresh('r2', TEXT_A));
    await tick();
    expect(b.saves[0]?.body).toEqual({ text: TEXT_A, baseRev: 'r2', device: 'Browser' });
    b.saves[0]!.answer.resolve({ kind: 'saved', rev: 'r2', changed: false });
    await tick();
    b.gets[1]!.resolve(b.fresh('r2', TEXT_A));
    await save;
    expect(b.ctl.getState().status.kind).toBe('saved');
    expect(readDraft(storage, NOTE.id)).toBeNull();
  });

  it('202, reload while its refresh is still pending: the stored draft already owes the save', async () => {
    const storage = memoryStorage();
    const a = editor(storage);
    a.type(TEXT_A);
    void a.ctl.saveNow();
    a.saves[0]!.answer.resolve({ kind: 'not-synced', rev: 'r2', message: 'not pushed' });
    await tick();
    expect(a.gets).toHaveLength(1); // the refresh is held
    expect(readDraft(storage, NOTE.id)).toMatchObject({
      text: TEXT_A,
      baseRev: 'r1',
      notSynced: true,
      unverified: { rev: 'r2', sent: TEXT_A },
    });
    a.ctl.dispose();
    // Reload now: the server serves its own unpushed commit, same text.
    const b = editor(storage, { ...NOTE, rev: 'r2', text: TEXT_A });
    expect(b.ctl.restoreDraft().kind).toBe('restore');
    expect(b.ctl.getState()).toMatchObject({
      status: { kind: 'not-synced' },
      message: PENDING_MESSAGE,
    });
  });

  it('202, verified commit: reopened as Not synced; leaving (a normal trigger) retries it', async () => {
    const storage = memoryStorage();
    await pending202(storage, (a) => a.gets[0]!.resolve(a.fresh('r2', TEXT_A)));
    expect(readDraft(storage, NOTE.id)).toMatchObject({ baseRev: 'r2', notSynced: true });
    expect(readDraft(storage, NOTE.id)?.unverified).toBeUndefined();
    const b = editor(storage, { ...NOTE, rev: 'r2', text: TEXT_A });
    expect(b.ctl.restoreDraft().kind).toBe('restore');
    b.ed.text = TEXT_A;
    expect(b.ctl.getState().status.kind).toBe('not-synced');
    void b.ctl.leave();
    await tick();
    expect(b.saves[0]?.body).toEqual({ text: TEXT_A, baseRev: 'r2', device: 'Browser' });
  });

  it('200 with a failed refresh, an undo, Done failing to verify, reopen, Save: the undo is sent on that commit', async () => {
    const storage = memoryStorage();
    const a = editor(storage);
    a.type(TEXT_A);
    const done = a.ctl.saveNow();
    a.saves[0]!.answer.resolve({ kind: 'saved', rev: 'r2', changed: true });
    await tick();
    a.gets[0]!.reject(new TypeError('Failed to fetch'));
    await done;
    // Undo the saved change and add a paragraph; Done cannot verify r2.
    const undone = NOTE.text + 'new paragraph\n';
    a.type(undone);
    const again = a.ctl.saveNow();
    await tick();
    a.gets[1]!.reject(new TypeError('Failed to fetch'));
    await again;
    expect(a.saves).toHaveLength(1);
    a.ctl.dispose();
    expect(readDraft(storage, NOTE.id)).toMatchObject({
      text: undone,
      baseRev: 'r1',
      unverified: { rev: 'r2', sent: TEXT_A },
    });
    // Reopen: the server has r2 (TEXT_A). Save refreshes first, so the undo
    // is sent on r2 (never merged on r1, which would bring TEXT_A back).
    const b = editor(storage, { ...NOTE, rev: 'r2', text: TEXT_A });
    expect(b.ctl.restoreDraft().kind).toBe('restore');
    b.ed.text = undone;
    const save = b.ctl.saveNow();
    await tick();
    b.gets[0]!.resolve(b.fresh('r2', TEXT_A));
    await tick();
    expect(b.saves[0]?.body).toEqual({ text: undone, baseRev: 'r2', device: 'Browser' });
    b.saves[0]!.answer.resolve({ kind: 'saved', rev: 'r3', changed: true });
    await tick();
    b.gets[1]!.resolve(b.fresh('r3', undone));
    await save;
    expect(b.ed.text).toBe(undone);
    expect(readDraft(storage, NOTE.id)).toBeNull();
  });

  it('an ordinary untouched restored draft is still not sent on leaving', async () => {
    const storage = memoryStorage();
    writeDraft(storage, {
      v: 1,
      noteId: NOTE.id,
      file: NOTE.file,
      baseRev: 'r1',
      baseText: NOTE.text,
      text: TEXT_A,
      updatedAt: 0,
    });
    const b = editor(storage);
    expect(b.ctl.restoreDraft().kind).toBe('restore');
    b.ed.text = TEXT_A;
    expect(b.ctl.getState().status.kind).toBe('saved');
    await b.ctl.leave();
    expect(b.saves).toHaveLength(0);
  });
});

describe('leaving after a failed save (C18)', () => {
  it('does not send the same save again; typing since makes leaving save', async () => {
    const storage = memoryStorage();
    const a = editor(storage);
    a.type('alpha\nbeta (A)\ngamma\n');
    const done = a.ctl.saveNow();
    a.saves[0]!.answer.resolve({ kind: 'offline' });
    await done;
    expect(a.ctl.getState().status.kind).toBe('not-synced');
    // Done went to Read; the unmount leaves.
    await a.ctl.leave();
    expect(a.saves).toHaveLength(1);
    expect(readDraft(storage, NOTE.id)).toMatchObject({ text: a.ed.text, notSynced: true });
    a.type('alpha\nbeta (B)\ngamma\n');
    void a.ctl.leave();
    await tick();
    expect(a.saves).toHaveLength(2);
  });

  it('typing while the failed save was out still makes leaving save', async () => {
    const a = editor(memoryStorage());
    a.type('alpha\nbeta (A)\ngamma\n');
    const done = a.ctl.saveNow();
    a.type('alpha\nbeta (B)\ngamma\n');
    a.saves[0]!.answer.resolve({ kind: 'offline' });
    await done;
    void a.ctl.leave();
    await tick();
    expect(a.saves).toHaveLength(2);
    expect(a.saves[1]!.body.text).toBe('alpha\nbeta (B)\ngamma\n');
  });

  it('a draft storage that fails does not send it again either', async () => {
    const storage = memoryStorage();
    const a = editor(storage);
    a.type('alpha\nbeta (A)\ngamma\n');
    const done = a.ctl.saveNow();
    // The device storage fails from now on (quota).
    storage.setItem = () => {
      throw new Error('quota');
    };
    a.saves[0]!.answer.resolve({ kind: 'offline' });
    await done;
    expect(a.ctl.getState().status.kind).toBe('not-synced');
    void a.ctl.leave();
    await tick();
    expect(a.saves).toHaveLength(1);
  });

  it('online still retries it', async () => {
    const a = editor(memoryStorage());
    a.type('alpha\nbeta (A)\ngamma\n');
    const done = a.ctl.saveNow();
    a.saves[0]!.answer.resolve({ kind: 'offline' });
    await done;
    a.ctl.onOnline();
    await tick();
    expect(a.saves).toHaveLength(2);
  });
});

describe('a confirmed push (round 1, JD)', () => {
  it('a 202 then a confirmed push: Saved, the draft no longer owed', async () => {
    const storage = memoryStorage();
    const a = editor(storage);
    a.type('alpha\nbeta (pushed later)\ngamma\n');
    const done = a.ctl.saveNow();
    a.saves[0]!.answer.resolve({ kind: 'not-synced', rev: 'r2', message: 'not pushed' });
    await tick();
    a.gets[0]!.resolve(a.fresh('r2', 'alpha\nbeta (pushed later)\ngamma\n'));
    await done;
    expect(a.ctl.getState().status.kind).toBe('not-synced');
    expect(readDraft(storage, NOTE.id)).toMatchObject({ notSynced: true, committed: 'r2' });
    expect(confirmPushed()).toBe(false);
    expect(a.ctl.getState().status.kind).toBe('saved');
    expect(readDraft(storage, NOTE.id)).toBeNull();
    // Nothing left to send.
    await a.ctl.leave();
    expect(a.saves).toHaveLength(1);
  });

  it('with newer typing since the 202 it stays on the newer state: still owed, the newer text kept', async () => {
    const storage = memoryStorage();
    const a = editor(storage);
    a.type('alpha\nbeta (pushed later)\ngamma\n');
    const done = a.ctl.saveNow();
    a.saves[0]!.answer.resolve({ kind: 'not-synced', rev: 'r2', message: 'not pushed' });
    await tick();
    a.gets[0]!.resolve(a.fresh('r2', 'alpha\nbeta (pushed later)\ngamma\n'));
    await done;
    a.type('alpha\nbeta (pushed later)\ngamma (newer)\n');
    expect(confirmPushed()).toBe(true);
    expect(a.ctl.getState().status.kind).toBe('not-synced');
    a.ctl.flushDraft();
    expect(readDraft(storage, NOTE.id)?.text).toBe('alpha\nbeta (pushed later)\ngamma (newer)\n');
  });

  it.each([
    ['nothing typed since: Saved, the draft goes', null],
    ['newer typing: it stays on the newer state', 'alpha\nbeta (pushed later)\ngamma (newer)\n'],
  ])(
    'round 2, MD: a 202 whose follow-up read failed, then a confirmed push; %s',
    async (_name, newer) => {
      const storage = memoryStorage();
      const a = editor(storage);
      const sent = 'alpha\nbeta (pushed later)\ngamma\n';
      a.type(sent);
      const done = a.ctl.saveNow();
      a.saves[0]!.answer.resolve({ kind: 'not-synced', rev: 'r2', message: 'not pushed' });
      await tick();
      a.gets[0]!.reject(new Error('offline'));
      await done;
      expect(readDraft(storage, NOTE.id)?.unverified).toEqual({ rev: 'r2', sent });
      if (newer) a.type(newer);
      expect(confirmPushed()).toBe(true);
      a.gets[1]!.resolve(a.fresh('r2', sent));
      await tick();
      if (newer) {
        expect(a.ctl.getState().status.kind).toBe('not-synced');
        a.ctl.flushDraft();
        expect(readDraft(storage, NOTE.id)).toMatchObject({ text: newer, notSynced: true });
      } else {
        expect(a.ctl.getState().status.kind).toBe('saved');
        expect(readDraft(storage, NOTE.id)).toBeNull();
      }
    },
  );

  it('a device-only failure (offline, no commit) is still owed after a confirmed push', async () => {
    const storage = memoryStorage();
    const a = editor(storage);
    a.type('alpha\nbeta (offline)\ngamma\n');
    const done = a.ctl.saveNow();
    a.saves[0]!.answer.resolve({ kind: 'offline' });
    await done;
    expect(confirmPushed()).toBe(true);
    expect(a.ctl.getState().status.kind).toBe('not-synced');
    expect(readDraft(storage, NOTE.id)?.text).toBe('alpha\nbeta (offline)\ngamma\n');
  });
});

describe('offline (review round 1, PE)', () => {
  it('an open editor starts no write offline: the text is kept, Not synced', async () => {
    vi.stubGlobal('navigator', { onLine: false });
    try {
      const storage = memoryStorage();
      const e = editor(storage);
      e.type('alpha\nbeta, typed offline\ngamma\n');
      await e.ctl.saveNow();
      expect(e.saves).toHaveLength(0);
      expect(e.gets).toHaveLength(0);
      expect(e.ctl.getState().status.kind).toBe('not-synced');
      expect(readDraft(storage, NOTE.id)?.text).toBe('alpha\nbeta, typed offline\ngamma\n');
    } finally {
      vi.unstubAllGlobals();
    }
  });
});
