import { describe, expect, it } from 'vitest';
import type { Draft } from '../editor/drafts';
import { conflictRouteId, deriveStatus, deviceDrafts, draftConditions, NO_INPUTS } from './model';

const draft = (noteId: string, extra: Partial<Draft> = {}): Draft => ({
  v: 1,
  noteId,
  file: `${noteId}.org`,
  baseRev: 'r1',
  baseText: 'base\n',
  text: 'text\n',
  updatedAt: 1,
  ...extra,
});

describe('deriveStatus (task 10.1: one status from every pending thing)', () => {
  it('is Saved when nothing is pending', () => {
    expect(deriveStatus(NO_INPUTS)).toEqual({ kind: 'saved' });
  });

  it('Conflict > Saving > Not synced > N queued > Saved', () => {
    const all = {
      ...NO_INPUTS,
      activity: { kind: 'saving' } as const,
      serverConflicts: 1,
      serverUnpushed: 1,
      queued: 2,
    };
    expect(deriveStatus(all)).toEqual({ kind: 'conflict' });
    expect(deriveStatus({ ...all, serverConflicts: 0 })).toEqual({ kind: 'saving' });
    expect(deriveStatus({ ...all, serverConflicts: 0, activity: { kind: 'saved' } })).toEqual({
      kind: 'not-synced',
    });
    expect(
      deriveStatus({ ...all, serverConflicts: 0, serverUnpushed: 0, activity: { kind: 'saved' } }),
    ).toEqual({ kind: 'queued', count: 2 });
  });

  it('each standing condition alone sets its state', () => {
    expect(deriveStatus({ ...NO_INPUTS, deviceConflicts: 1 }).kind).toBe('conflict');
    expect(deriveStatus({ ...NO_INPUTS, activity: { kind: 'conflict' } }).kind).toBe('conflict');
    expect(deriveStatus({ ...NO_INPUTS, deviceNotSynced: 1 }).kind).toBe('not-synced');
    expect(deriveStatus({ ...NO_INPUTS, serverUnpushed: 3 }).kind).toBe('not-synced');
    expect(deriveStatus({ ...NO_INPUTS, activity: { kind: 'not-synced' } }).kind).toBe(
      'not-synced',
    );
  });

  it('N queued is display only: the batch 11 hook count or the activity count, whichever is larger', () => {
    expect(deriveStatus({ ...NO_INPUTS, queued: 4 })).toEqual({ kind: 'queued', count: 4 });
    expect(deriveStatus({ ...NO_INPUTS, activity: { kind: 'queued', count: 2 } })).toEqual({
      kind: 'queued',
      count: 2,
    });
  });
});

describe('the offline queue in the status (batch 11)', () => {
  it('a queued entry being sent is Saving; one whose replay failed is Not synced; else N queued', () => {
    expect(deriveStatus({ ...NO_INPUTS, queued: 2, queueSending: true })).toEqual({
      kind: 'saving',
    });
    expect(deriveStatus({ ...NO_INPUTS, queued: 2, queueFailed: 1 })).toEqual({
      kind: 'not-synced',
    });
    expect(deriveStatus({ ...NO_INPUTS, queued: 2 })).toEqual({ kind: 'queued', count: 2 });
    expect(deriveStatus({ ...NO_INPUTS, queued: 2, queueFailed: 1, serverConflicts: 1 })).toEqual({
      kind: 'conflict',
    });
  });
});

describe('device drafts', () => {
  it('reads every orp-draft: entry and skips unreadable ones and other keys', () => {
    const store = new Map<string, string>([
      ['orp-draft:a', JSON.stringify(draft('a'))],
      ['orp-draft:b', '{not json'],
      ['orp-other', JSON.stringify(draft('c'))],
      ['orp-draft:d', JSON.stringify({ v: 2 })],
    ]);
    const keys = [...store.keys()];
    const storage = {
      length: keys.length,
      key: (i: number) => keys[i] ?? null,
      getItem: (k: string) => store.get(k) ?? null,
      setItem: () => undefined,
      removeItem: () => undefined,
    };
    expect(deviceDrafts(storage).map((d) => d.noteId)).toEqual(['a']);
    expect(deviceDrafts(null)).toEqual([]);
  });

  it('sorts drafts into conflicts and owed saves; a plain draft is neither', () => {
    const c = draft('c', { conflictId: 'c1', notSynced: true });
    const n = draft('n', { notSynced: true });
    const u = draft('u', { unverified: { rev: 'r2', sent: 'x' } });
    const plain = draft('p');
    expect(draftConditions([c, n, u, plain])).toEqual({ conflicts: [c], notSynced: [n, u] });
  });

  it("a conflict's route id is its server record, or note:<id> for one found on this device", () => {
    expect(conflictRouteId(draft('a', { conflictId: 'c7' }))).toBe('c7');
    expect(conflictRouteId(draft('a', { conflictId: 'local:r1' }))).toBe('note:a');
  });
});
