import { createContext, useContext, type ReactNode } from 'react';
import { Icon } from '../components/icons';
import { StatusIndicator } from '../sync/StatusIndicator';
import type { SyncStatus } from '../sync/status';

/** The in-app Back of a screen that is no area: where it goes, and what that screen is called. */
export interface ShellBack {
  /** The previous screen's name ("Find", a note's title), shown as "‹ <label>". */
  label: string;
  onBack: () => void;
}

/**
 * What the shell lends a screen's own header row below 1024px (C01): the sync
 * status, and Back on a screen that is no area. Phone screens have no title
 * bar; the eyebrow row (or a note's back-link row) is the screen's header and
 * carries these. At 1024px and above the sidebar carries the status and the
 * shell's header carries Back, so both are hidden there.
 */
export interface ShellChrome {
  status: SyncStatus;
  onOpenStatus?: ((status: SyncStatus) => void) | undefined;
  back: ShellBack | null;
}

export const ShellChromeContext = createContext<ShellChrome | null>(null);

/** The sync status for a screen's header row, below 1024px only; nothing outside the shell. */
export function ShellStatus() {
  const chrome = useContext(ShellChromeContext);
  if (!chrome) return null;
  return (
    <StatusIndicator
      status={chrome.status}
      className="shrink-0 lg:hidden"
      {...(chrome.onOpenStatus ? { onOpen: chrome.onOpenStatus } : {})}
    />
  );
}

/**
 * The quiet back link of a screen that is no area (C25): "‹ <previous
 * screen>" in muted UI text, below 1024px only (the shell's header has Back
 * there). Named "Back to <previous screen>" for assistive technology.
 */
export function ShellBackLink() {
  const back = useContext(ShellChromeContext)?.back;
  if (!back) return null;
  return (
    <button
      type="button"
      data-back-link
      onClick={back.onBack}
      aria-label={`Back to ${back.label}`}
      className="-ml-2 flex min-h-11 min-w-11 shrink cursor-pointer items-center gap-0.5 rounded-md border-0 bg-transparent pr-2 pl-1 type-ui text-muted hover:bg-sunken lg:hidden"
    >
      <Icon name="back" size={18} className="shrink-0" />
      <span className="truncate">{back.label}</span>
    </button>
  );
}

/**
 * A screen's header row below 1024px: what names or leaves the screen at the
 * left, the status at the right (C01). Its height is the 44px of its controls.
 */
export function ScreenRow({
  children,
  className = '',
}: {
  children: ReactNode;
  className?: string;
}) {
  return (
    <div
      data-screen-row
      className={`flex min-h-11 min-w-0 items-center justify-between gap-3 ${className}`}
    >
      {children}
    </div>
  );
}
