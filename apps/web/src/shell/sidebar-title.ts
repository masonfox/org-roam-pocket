import { useSyncExternalStore } from 'react';
import type { NotesApi } from '../api/client';

/**
 * The sidebar's title (app-shell spec, "Sidebar title setting"; C37). The
 * server keeps the title, so every device shows the same one
 * (`PUT /api/settings`); this module holds this device's copy in localStorage
 * so the first paint has it with no wait, and so it still shows offline. The
 * server's value wins whenever it is read (`refreshSidebarTitle`). Unset
 * means "Notes" (the notes, not the app's name). The value is a string only:
 * React renders it as text, never as HTML.
 */
export const SIDEBAR_TITLE_KEY = 'orp-sidebar-title';
export const DEFAULT_SIDEBAR_TITLE = 'Notes';
/** The longest title kept, in characters (the sidebar is 17rem wide). */
export const SIDEBAR_TITLE_MAX = 40;

/**
 * What a typed title saves as: trimmed, cut at SIDEBAR_TITLE_MAX characters
 * (whole characters, not half an emoji), or the default when nothing is left.
 */
export function normalizeSidebarTitle(raw: string): string {
  const trimmed = Array.from(raw.trim()).slice(0, SIDEBAR_TITLE_MAX).join('').trim();
  return trimmed === '' ? DEFAULT_SIDEBAR_TITLE : trimmed;
}

type StorageLike = Pick<Storage, 'getItem' | 'setItem' | 'removeItem'>;

function storage(): StorageLike | undefined {
  try {
    return window.localStorage;
  } catch {
    return undefined;
  }
}

/** The saved title, or the default when unset, blank or unreadable. Never writes. */
export function readSidebarTitle(store: StorageLike | undefined = storage()): string {
  try {
    const saved = store?.getItem(SIDEBAR_TITLE_KEY) ?? null;
    return saved === null ? DEFAULT_SIDEBAR_TITLE : normalizeSidebarTitle(saved);
  } catch {
    // Storage can throw (private mode, disabled storage): the default.
    return DEFAULT_SIDEBAR_TITLE;
  }
}

/** Same-document subscribers: the `storage` event only fires in other tabs. */
const listeners = new Set<() => void>();

/** Memory fallback while storage is unavailable, so the setting still applies this session. */
let sessionTitle: string | null = null;

function emit(): void {
  for (const listener of listeners) listener();
}

/**
 * Saves a title (normalized; blank or the default clears the key) and tells
 * every sidebar in this document. Returns what was saved.
 */
export function writeSidebarTitle(raw: string, store: StorageLike | undefined = storage()): string {
  const title = normalizeSidebarTitle(raw);
  sessionTitle = title;
  try {
    if (title === DEFAULT_SIDEBAR_TITLE) store?.removeItem(SIDEBAR_TITLE_KEY);
    else store?.setItem(SIDEBAR_TITLE_KEY, title);
  } catch {
    // Not persisted; the setting still applies for this session.
  }
  emit();
  return title;
}

function snapshot(): string {
  const stored = storage();
  if (stored === undefined) return sessionTitle ?? DEFAULT_SIDEBAR_TITLE;
  let readable = true;
  try {
    stored.getItem(SIDEBAR_TITLE_KEY);
  } catch {
    readable = false;
  }
  return readable ? readSidebarTitle(stored) : (sessionTitle ?? DEFAULT_SIDEBAR_TITLE);
}

function subscribe(listener: () => void): () => void {
  listeners.add(listener);
  const onStorage = (e: StorageEvent) => {
    if (e.key === null || e.key === SIDEBAR_TITLE_KEY) listener();
  };
  window.addEventListener('storage', onStorage);
  return () => {
    listeners.delete(listener);
    window.removeEventListener('storage', onStorage);
  };
}

/**
 * The title in effect. Read from storage on the first render, so the sidebar's
 * first paint already has it (no "Notes" flash), and live: a save on Settings
 * (or in another tab) changes it at once.
 */
export function useSidebarTitle(): string {
  return useSyncExternalStore(subscribe, snapshot, () => DEFAULT_SIDEBAR_TITLE);
}

/** Saves in flight: a refresh that lands meanwhile must not undo the value just typed. */
let savesInFlight = 0;

/**
 * Brings the device's copy of the title in line with the server's (the server
 * wins). The copy is what the first paint and offline use. A failed request
 * leaves the copy alone, and so does a refresh that overlaps a save.
 */
export async function refreshSidebarTitle(
  api: Pick<NotesApi, 'getSettings'>,
  signal?: AbortSignal,
): Promise<void> {
  if (!api.getSettings) return;
  try {
    const settings = await api.getSettings(signal);
    if (savesInFlight === 0 && !signal?.aborted) writeSidebarTitle(settings.sidebarTitle ?? '');
  } catch {
    // Offline or the server is down: the device's copy stands.
  }
}

export type SaveTitleResult = { ok: true } | { ok: false; message: string };

/**
 * Saves a typed title to the server, which every device then reads. The
 * sidebar shows it at once; if the server does not take it (offline, refused)
 * the previous title comes back and the result says why. With no server in
 * reach of this api (a story or a test double) it is the device's copy only.
 */
export async function saveSidebarTitle(
  api: Pick<NotesApi, 'saveSidebarTitle'>,
  raw: string,
): Promise<SaveTitleResult> {
  const previous = readSidebarTitle();
  const title = writeSidebarTitle(raw);
  if (!api.saveSidebarTitle) return { ok: true };
  savesInFlight += 1;
  try {
    const res = await api.saveSidebarTitle(title === DEFAULT_SIDEBAR_TITLE ? null : title);
    if (res.kind === 'saved') {
      writeSidebarTitle(res.settings.sidebarTitle ?? '');
      return { ok: true };
    }
    writeSidebarTitle(previous === DEFAULT_SIDEBAR_TITLE ? '' : previous);
    return {
      ok: false,
      message: res.kind === 'offline' ? 'Offline. Connect to change the title.' : res.message,
    };
  } finally {
    savesInFlight -= 1;
  }
}
