/**
 * The save controller against a scripted API (batch 6 review fixes): each
 * save and refresh answers only when the test says so, so the order of
 * responses, typing and leaving can be set exactly. Drafts go to an in-memory
 * storage shared between controllers (two tabs).
 */
import { Text } from '@codemirror/state';
import { afterEach, describe, expect, it } from 'vitest';
import type { NoteResponse, SaveRequest, SaveResult } from '../api/client';
import { readDraft, writeDraft, type DraftStorage } from './drafts';
import { SaveController, type SaveFlowNote } from './useSaveFlow';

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
function editor(storage: DraftStorage, note: SaveFlowNote = NOTE) {
  const saves: { body: SaveRequest; answer: ReturnType<typeof deferred<SaveResult>> }[] = [];
  const gets: ReturnType<typeof deferred<NoteResponse>>[] = [];
  const ed = { text: note.text };
  const ctl = new SaveController({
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

describe('the base after a save', () => {
  async function saveWith(answer: SaveResult, refresh: (a: ReturnType<typeof editor>) => void) {
    const storage = memoryStorage();
    const a = editor(storage);
    const textA = 'alpha\nbeta (A)\ngamma\n';
    a.type(textA);
    const done = a.ctl.saveNow();
    a.saves[0]!.answer.resolve(answer);
    await tick();
    refresh(a);
    await done;
    a.type(a.ed.text.replace('gamma\n', 'gamma (more)\n'));
    void a.ctl.saveNow();
    return { a, storage, second: a.saves[1]!.body };
  }

  it('200, refresh serves another revision: the previous base stays, nothing folded', async () => {
    const { a, second } = await saveWith({ kind: 'saved', rev: 'r2', changed: true }, (e) =>
      e.gets[0]!.resolve(e.fresh('r3', 'alpha\nbeta (A)\ngamma\nlater\n')),
    );
    expect(second.baseRev).toBe('r1');
    expect(a.ed.text).not.toContain('later');
  });

  it('200, refresh serves that revision: its text is folded in and becomes the base', async () => {
    const { a, second, storage } = await saveWith(
      { kind: 'saved', rev: 'r2', changed: true },
      (e) => e.gets[0]!.resolve(e.fresh('r2', 'upstream\nalpha\nbeta (A)\ngamma\n')),
    );
    expect(second.baseRev).toBe('r2');
    expect(a.ed.text).toBe('upstream\nalpha\nbeta (A)\ngamma (more)\n');
    expect(readDraft(storage, NOTE.id)?.baseText).toBe('upstream\nalpha\nbeta (A)\ngamma\n');
  });

  it('202, refresh fails: the previous base stays', async () => {
    const { second } = await saveWith(
      { kind: 'not-synced', rev: 'r2', message: 'not pushed' },
      (e) => e.gets[0]!.reject(new TypeError('Failed to fetch')),
    );
    expect(second.baseRev).toBe('r1');
  });

  it('202, refresh serves that revision: it becomes the base', async () => {
    const { second } = await saveWith(
      { kind: 'not-synced', rev: 'r2', message: 'not pushed' },
      (e) => e.gets[0]!.resolve(e.fresh('r2', 'alpha\nbeta (A)\ngamma\n')),
    );
    expect(second.baseRev).toBe('r2');
  });
});
