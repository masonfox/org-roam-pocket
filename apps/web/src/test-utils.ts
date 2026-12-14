/**
 * Test helpers for jsdom: a controllable `prefers-color-scheme` media query, and
 * a minimal `<dialog>` showModal()/close() where jsdom lacks them.
 */
import { vi } from 'vitest';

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
