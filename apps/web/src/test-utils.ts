/**
 * Test helpers for jsdom: a Query-wrapped render, a controllable `prefers-color-scheme` media query, and
 * a minimal `<dialog>` showModal()/close() where jsdom lacks them.
 */
import { QueryClientProvider } from '@tanstack/react-query';
import {
  act,
  render,
  waitFor,
  type RenderOptions,
  type RenderResult,
} from '@testing-library/react';
import { createElement, type ReactElement, type ReactNode } from 'react';
import { vi } from 'vitest';
import { createQueryClient } from './api/queries';

export interface FakeDarkQuery {
  /** Change the OS appearance and fire `change` listeners. */
  setDark(dark: boolean): void;
  restore(): void;
}

export function installMatchMedia(initialDark: boolean): FakeDarkQuery {
  let dark = initialDark;
  const listeners = new Set<(e: MediaQueryListEvent) => void>();
  const original = window.matchMedia;
  const matchMedia = vi.fn((query: string) => {
    const isDarkQuery = query.includes('prefers-color-scheme: dark');
    return {
      get matches() {
        return isDarkQuery ? dark : false;
      },
      media: query,
      onchange: null,
      addEventListener: (_: string, fn: (e: MediaQueryListEvent) => void) => {
        if (isDarkQuery) listeners.add(fn);
      },
      removeEventListener: (_: string, fn: (e: MediaQueryListEvent) => void) => {
        listeners.delete(fn);
      },
      addListener: () => undefined,
      removeListener: () => undefined,
      dispatchEvent: () => true,
    } as unknown as MediaQueryList;
  });
  window.matchMedia = matchMedia;
  return {
    setDark(next) {
      dark = next;
      for (const fn of [...listeners]) fn({ matches: next } as MediaQueryListEvent);
    },
    restore() {
      window.matchMedia = original;
    },
  };
}

/**
 * jsdom has no HTMLDialogElement showModal()/close(). Installs stand-ins that
 * set and remove the `open` attribute (close() also fires `close`); returns a
 * function that removes them again. A no-op where the methods exist.
 */
export function installDialogPolyfill(): () => void {
  const proto = HTMLDialogElement.prototype as Partial<HTMLDialogElement>;
  if (typeof proto.showModal === 'function') return () => undefined;
  proto.showModal = function (this: HTMLDialogElement) {
    this.setAttribute('open', '');
  };
  proto.close = function (this: HTMLDialogElement) {
    if (!this.hasAttribute('open')) return;
    this.removeAttribute('open');
    this.dispatchEvent(new Event('close'));
  };
  return () => {
    delete proto.showModal;
    delete proto.close;
  };
}

/**
 * `render` with a fresh TanStack Query client around the tree (no retries, as
 * the app's), for screens rendered without the app (NoteScreen loads its note
 * through Query).
 */
export function renderWithQuery(ui: ReactElement, options?: RenderOptions): RenderResult {
  const client = createQueryClient();
  const Wrapper = ({ children }: { children: ReactNode }) =>
    createElement(QueryClientProvider, { client }, children);
  return render(ui, { ...options, wrapper: Wrapper });
}

/** Waits for the app's first screen: the router matches the URL just after mounting. */
export async function appReady(): Promise<void> {
  await waitFor(() => {
    if (!document.querySelector('[data-ready]')) throw new Error('the app has not rendered yet');
  });
}

/**
 * Runs every task and microtask already queued (one zero-delay task, queued
 * after them), inside `act`. For asserting that something did not happen
 * once everything it could have started has run; not a wait for time to pass.
 */
export async function flushQueued(): Promise<void> {
  await act(async () => new Promise<void>((r) => setTimeout(r, 0)));
}

/**
 * A fresh, empty IndexedDB for one test (batch 11: the offline caches and
 * the queue). `restore` closes the app's database and removes it again, so
 * tests without it keep a device with no offline storage.
 */
export async function installFakeIdb(): Promise<{
  factory: IDBFactory;
  restore: () => Promise<void>;
}> {
  const { IDBFactory } = await import('fake-indexeddb');
  const { closeDbForTests } = await import('./offline/idb');
  await closeDbForTests();
  const factory = new IDBFactory();
  const had = Object.getOwnPropertyDescriptor(globalThis, 'indexedDB');
  Object.defineProperty(globalThis, 'indexedDB', {
    value: factory,
    configurable: true,
    writable: true,
  });
  return {
    factory,
    restore: async () => {
      await closeDbForTests();
      if (had) Object.defineProperty(globalThis, 'indexedDB', had);
      else delete (globalThis as { indexedDB?: IDBFactory }).indexedDB;
    },
  };
}
