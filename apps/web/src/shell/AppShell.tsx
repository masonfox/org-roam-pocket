import type { ReactNode } from 'react';
import type { NoteSummary } from '../read/lookup';
import { StatusAnnouncer, StatusIndicator } from '../sync/StatusIndicator';
import type { SyncStatus } from '../sync/status';
import { SCREEN_TITLES, type Route } from './nav';
import { Sidebar } from './Sidebar';
import { TabBar } from './TabBar';

interface AppShellProps {
  /** The current area, or null on a screen that is no area (a note). */
  route: Route | null;
  onNavigate: (route: Route) => void;
  status: SyncStatus;
  onOpenStatus?: (status: SyncStatus) => void;
  recent: readonly NoteSummary[];
  /** Header title; defaults to the area's title. Null shows none (the screen has its own h1). */
  title?: string | null;
  /** Header content before the title, e.g. a Back button. */
  leading?: ReactNode;
  /**
   * A wider content column (the note view with its side rail) at 1024 px and above:
   * 1152 px, against 896 px for the other screens (Mason, batch 9; pulled forward from
   * batch 13's wide layout). Below 1024 px both are 672 px.
   */
  wide?: boolean;
  /** Extra header content (right side), e.g. a screen action on wide layouts. */
  headerAction?: ReactNode;
  /** A short notice above the content on every screen (batch 10: the blocked server). */
  banner?: ReactNode;
  /** The shell's toast, above the tab bar (batch 10: push failed, Keep … Undo). */
  toast?: ReactNode;
  children: ReactNode;
}

/**
 * The navigation shell (app-shell spec, "Phone navigation" and "Wide
 * navigation"). Below 1024px: a sticky header with the screen title and sync
 * status, and the bottom tab bar. At 1024px and above: the sidebar replaces
 * the tab bar and carries the sync status. Content is one centered column with
 * a readable line length. Safe-area insets pad every edge that meets the
 * screen, so no control sits under the notch or the home indicator.
 */
export function AppShell({
  route,
  onNavigate,
  status,
  onOpenStatus,
  recent,
  headerAction,
  title,
  leading,
  wide = false,
  banner,
  toast,
  children,
}: AppShellProps) {
  const heading = title === undefined ? (route ? SCREEN_TITLES[route] : null) : title;
  const width = wide ? 'max-w-2xl lg:max-w-6xl' : 'max-w-2xl lg:max-w-4xl';
  const openProps = onOpenStatus ? { onOpen: onOpenStatus } : {};
  return (
    <div data-ready className="min-h-dvh bg-surface text-ink lg:flex">
      <a
        href="#main"
        onClick={(e) => {
          // A #main fragment would reach the hash router and switch to Today;
          // move focus to the content instead and leave the route alone. Main
          // starts right after the sticky header, so scrolling to the top puts
          // its first content just below the header, not under it.
          e.preventDefault();
          document.getElementById('main')?.focus({ preventScroll: true });
          window.scrollTo({ top: 0 });
        }}
        className="sr-only focus:not-sr-only focus:fixed focus:top-2 focus:left-2 focus:z-50 focus:inline-flex focus:min-h-11 focus:min-w-11 focus:items-center focus:rounded-md focus:bg-raised focus:p-3 focus:text-ink"
      >
        Skip to content
      </a>
      <Sidebar
        route={route}
        onNavigate={onNavigate}
        recent={recent}
        status={status}
        {...(onOpenStatus ? { onOpenStatus } : {})}
      />
      <div className="min-w-0 flex-1">
        <header className="sticky top-0 z-10 border-0 border-b border-solid border-border bg-surface pt-safe pr-safe pl-safe">
          <div
            className={`mx-auto flex min-h-14 ${width} items-center justify-between gap-3 px-4 lg:min-h-16 lg:px-8`}
          >
            <div className="flex min-w-0 items-center gap-1">
              {leading}
              {heading && <h1 className="type-title-sm m-0 text-ink">{heading}</h1>}
            </div>
            <div className="flex items-center gap-2">
              {headerAction}
              <StatusIndicator status={status} className="lg:hidden" {...openProps} />
            </div>
          </div>
        </header>
        <main
          id="main"
          tabIndex={-1}
          className={`mx-auto ${width} pt-4 pr-[max(var(--space-5),env(safe-area-inset-right))] pb-[calc(var(--tabbar-height)+env(safe-area-inset-bottom)+88px)] pl-[max(var(--space-5),env(safe-area-inset-left))] lg:px-8 lg:pt-8 lg:pb-16`}
        >
          {banner}
          {children}
        </main>
      </div>
      <TabBar route={route} onNavigate={onNavigate} />
      {toast}
      <StatusAnnouncer status={status} />
    </div>
  );
}
