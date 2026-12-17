/**
 * One owner per note while a save is in flight (batch 9 round 2, GC). Module
 * level, so it outlives the screen and the field that started the save
 * (remounts, route changes): while a save of a note is out, from a section
 * field or the editor on any screen, opening a section field or the editor on
 * that note is refused (`NOTE_STILL_SAVING`), so no second session can write
 * that note's draft before the first save's outcome is stored.
 */
import { useCallback, useSyncExternalStore } from 'react';

/** Opening a field or the editor while the note's save is out (also the create flow's sentence). */
export const NOTE_STILL_SAVING = 'This note is still saving. Try again in a moment.';

const saving = new Map<string, number>();
const listeners = new Set<() => void>();

function changed(): void {
  for (const fn of [...listeners]) fn();
}

/** A save of `noteId` started; the returned function ends it (once). */
export function beginSave(noteId: string): () => void {
  saving.set(noteId, (saving.get(noteId) ?? 0) + 1);
  changed();
  let ended = false;
  return () => {
    if (ended) return;
    ended = true;
    const n = (saving.get(noteId) ?? 1) - 1;
    if (n > 0) saving.set(noteId, n);
    else saving.delete(noteId);
    changed();
  };
}

/** True while a save of `noteId` is in flight anywhere in the page. */
export function isSaving(noteId: string): boolean {
  return saving.has(noteId);
}

function subscribe(fn: () => void): () => void {
  listeners.add(fn);
  return () => listeners.delete(fn);
}

/** `isSaving(noteId)`, re-rendering when it changes (false for no note). */
export function useNoteSaving(noteId: string | null): boolean {
  const get = useCallback(() => (noteId === null ? false : saving.has(noteId)), [noteId]);
  return useSyncExternalStore(subscribe, get, get);
}

/**
 * A write that is not one note's save (a conflict resolution, Sync now,
 * review round 1 JH) in the same in-flight state: the returned function ends
 * it (once; call it in `finally`).
 */
export function beginWrite(key: string): () => void {
  return beginSave(`\0${key}`);
}

/** The offline queue's replay (batch 11): `beginWrite('queue')`. */
const QUEUE = '\0queue';

/**
 * While the queue's replay is out, a promise that resolves once it is not;
 * else null (no wait, not even a tick). Review round 1, PK: every writer
 * registers here first (`beginSave` / `beginWrite`), then awaits this (when
 * not null) before sending: the queue never starts while any write is
 * registered, and no write is sent while the queue's is out, so the two are
 * never in flight together.
 */
export function queueSettled(): Promise<void> | null {
  if (!saving.has(QUEUE)) return null;
  return new Promise((resolve) => {
    const check = () => {
      if (saving.has(QUEUE)) return;
      listeners.delete(check);
      resolve();
    };
    listeners.add(check);
  });
}

/** True while any save or other write is in flight anywhere in the page. */
export function anyWriteOut(): boolean {
  return saving.size > 0;
}

/** `anyWriteOut()`, re-rendering when it changes (the periodic pull waits on it). */
export function useAnyWriteOut(): boolean {
  return useSyncExternalStore(subscribe, anyWriteOut, anyWriteOut);
}

/** True while a save or write other than `beginWrite(key)`'s is in flight (batch 11). */
export function writesOutExcept(key: string): boolean {
  const own = `\0${key}`;
  for (const id of saving.keys()) if (id !== own) return true;
  return false;
}

/** `writesOutExcept(key)`, re-rendering when it changes (the queue waits on other writes). */
export function useWritesOutExcept(key: string): boolean {
  const get = useCallback(() => writesOutExcept(key), [key]);
  return useSyncExternalStore(subscribe, get, get);
}
