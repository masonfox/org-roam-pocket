import type { ReactNode } from 'react';
import type { SampleNote } from '../sample/sample-notes';
import { StatusAnnouncer, StatusIndicator } from '../sync/StatusIndicator';
import type { SyncStatus } from '../sync/status';
import { SCREEN_TITLES, type Route } from './nav';
import { Sidebar } from './Sidebar';
import { TabBar } from './TabBar';

interface AppShellProps {
  route: Route;
  onNavigate: (route: Route) => void;
  status: SyncStatus;
  onOpenStatus?: (status: SyncStatus) => void;
  recent: readonly SampleNote[];
  /** Extra header content (right side), e.g. a screen action on wide layouts. */
  headerAction?: ReactNode;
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
  children,
}: AppShellProps) {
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
          <div className="mx-auto flex min-h-14 max-w-2xl items-center justify-between gap-3 px-4 lg:min-h-16 lg:px-8">
            <h1 className="type-title-sm m-0 text-ink">{SCREEN_TITLES[route]}</h1>
            <div className="flex items-center gap-2">
              {headerAction}
              <StatusIndicator status={status} className="lg:hidden" {...openProps} />
            </div>
          </div>
        </header>
        <main
          id="main"
          tabIndex={-1}
          className="mx-auto max-w-2xl px-4 pt-4 pr-[max(16px,env(safe-area-inset-right))] pb-[calc(var(--tabbar-height)+env(safe-area-inset-bottom)+88px)] pl-[max(16px,env(safe-area-inset-left))] lg:px-8 lg:pt-8 lg:pb-16"
        >
          {children}
        </main>
      </div>
      <TabBar route={route} onNavigate={onNavigate} />
      <StatusAnnouncer status={status} />
    </div>
  );
}
