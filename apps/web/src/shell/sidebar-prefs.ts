/**
 * The collapsible sidebar (app-shell spec, "Collapsible sidebar"): whether it
 * is hidden. It belongs to this device (localStorage), never to the server's
 * settings file, and is read synchronously so the first paint is right. Its
 * keyboard shortcut is one of `shortcuts.ts`.
 */
import { useSyncExternalStore } from 'react';
import { flushSync } from 'react-dom';
import { deviceRead, deviceSubscribe, deviceWrite } from './device-store';
import { moveFocus } from './move-focus';
import { useWide } from './wide';

export const COLLAPSED_KEY = 'orp-sidebar-collapsed';

const readCollapsed = () => deviceRead(COLLAPSED_KEY) === '1';

export const setSidebarCollapsed = (collapsed: boolean) =>
  deviceWrite(COLLAPSED_KEY, collapsed ? '1' : null);

/** True when the sidebar is hidden: the stored choice, at 1024px and above only. */
export function useSidebarHidden(): boolean {
  const collapsed = useSyncExternalStore(deviceSubscribe, readCollapsed);
  return useWide() && collapsed;
}

// ---------------------------------------------------------------------------
// Toggling

/**
 * Hides or shows the sidebar. Focus that was on something the toggle removes
 * (or on the pressed button: Safari does not focus it) goes to the counterpart
 * button, so it is never left in the hidden sidebar. Focus elsewhere, the
 * editor say, stays.
 */
export function toggleSidebar(fromButton = false): void {
  const move =
    fromButton || !!document.activeElement?.closest('[data-sidebar], [data-sidebar-controls]');
  flushSync(() => setSidebarCollapsed(!readCollapsed()));
  if (!move) return;
  const next = readCollapsed() ? '[data-sidebar-show]' : '[data-sidebar-hide]';
  moveFocus(document.querySelector<HTMLElement>(next), { preventScroll: true });
}
