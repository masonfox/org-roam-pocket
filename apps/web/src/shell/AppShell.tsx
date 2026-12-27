import { useMemo, type ReactNode } from 'react';
import { Icon } from '../components/icons';
import type { NoteSummary } from '../read/lookup';
import type { SyncStatus } from '../sync/status';
import { StatusAnnouncer, StatusIndicator } from '../sync/StatusIndicator';
import {
  ScreenRow,
  ShellBackLink,
  ShellChromeContext,
  ShellStatus,
  type ShellBack,
  type ShellChrome,
} from './chrome';
import { SCREEN_TITLES, type Route } from './nav';
import { Sidebar } from './Sidebar';
import { useAriaShortcut } from './shortcuts';
import { toggleSidebar, useSidebarHidden } from './sidebar-prefs';
import { TabBar } from './TabBar';

interface AppShellProps {
  /** The current area, or null on a screen that is no area (a note). */
  route: Route | null;
  onNavigate: (route: Route) => void;
  status: SyncStatus;
  onOpenStatus?: (status: SyncStatus) => void;
  recent: readonly NoteSummary[];
  /**
   * The screen's name: the eyebrow (the page's h1) below 1024px and the
   * header's title at 1024px and above. Defaults to the area's title. Null
   * names none (the screen has its own h1).
   */
  title?: string | null;
  /** Back, on a screen that is no area: the header's Back, and the phone's "‹ <label>". */
  back?: ShellBack;
  /**
   * The screen draws its own header row (Today's eyebrow, a note's back-link
   * row) with the status and Back from `ShellChromeContext`; the shell draws none.
   */
  ownRow?: boolean;
  /**
   * A wider content column (the note view with its side rail) at 1024 px and above:
   * 1152 px, against 896 px for the other screens (Mason, batch 9; pulled forward from
   * batch 13's wide layout). Below 1024 px both are 672 px.
   */
  wide?: boolean;
  /**
   * The sticky header at 1024px and above (Back and the screen title). A note
   * draws none (C37): the sidebar and the note's own row stand in for it.
   */
  topBar?: boolean;
  /** A short notice above the content on every screen (batch 10: the blocked server). */
  banner?: ReactNode;
  /** The shell's toast, above the tab bar (batch 10: push failed, Keep … Undo). */
  toast?: ReactNode;
  /** Opens the quick search, from the sidebar's search field (1024px and above). */
  onOpenSearch?: () => void;
  children: ReactNode;
}

/**
 * The navigation shell (app-shell spec, "Phone navigation" and "Wide
 * navigation"). Below 1024px there is no title bar (C01): each screen starts
 * with its header row, the eyebrow naming the screen (or a note's back link)
 * with the sync status at its right, and the bottom tab bar. At 1024px and
 * above: a sticky header with Back and the screen title (none on a note, C37), and the sidebar
 * replaces the tab bar and carries the sync status. Content is one centered
 * column with a readable line length. Safe-area insets pad every edge that
 * meets the screen, so no control sits under the notch or the home indicator.
 */
export function AppShell({
  route,
  onNavigate,
  status,
  onOpenStatus,
  recent,
  title,
  back,
  ownRow = false,
  wide = false,
  topBar = true,
  banner,
  toast,
  onOpenSearch,
  children,
}: AppShellProps) {
  const heading = title === undefined ? (route ? SCREEN_TITLES[route] : null) : title;
  const width = wide ? 'max-w-2xl lg:max-w-6xl' : 'max-w-2xl lg:max-w-4xl';
  // Focus mode (1024px and above): no sidebar, and the header carries what it did.
  const hidden = useSidebarHidden();
  const keys = useAriaShortcut('sidebar');
  const chrome = useMemo<ShellChrome>(
    () => ({ status, onOpenStatus, back: back ?? null }),
    [status, onOpenStatus, back],
  );
  return (
    <ShellChromeContext.Provider value={chrome}>
      <div
        data-ready
        {...(hidden ? { 'data-sidebar-collapsed': true } : {})}
        className="min-h-dvh bg-surface text-ink lg:flex"
      >
        <a
          href="#main"
          onClick={(e) => {
            // A #main fragment would reach the hash router and switch to Today;
            // move focus to the content instead and leave the route alone. Main
            // starts right after the sticky header (wide screens), so scrolling
            // to the top puts its first content just below the header, not under it.
            e.preventDefault();
            document.getElementById('main')?.focus({ preventScroll: true });
            window.scrollTo({ top: 0 });
          }}
          className="sr-only focus:not-sr-only focus:fixed focus:top-2 focus:left-2 focus:z-50 focus:inline-flex focus:min-h-11 focus:min-w-11 focus:items-center focus:rounded-md focus:bg-raised focus:p-3 focus:text-ink"
        >
          Skip to content
        </a>
        {!hidden && (
          <Sidebar
            route={route}
            onNavigate={onNavigate}
            {...(onOpenSearch ? { onOpenSearch } : {})}
            recent={recent}
            status={status}
            {...(onOpenStatus ? { onOpenStatus } : {})}
          />
        )}
        <div className="min-w-0 flex-1">
          {/* Wide screens only: phones have no title bar (C01). The title here
              repeats the page's h1 (the eyebrow, or the screen's own), so it is
              hidden from assistive technology. */}
          {(topBar || hidden) && (
            // A note has no bar with a rule (C37): hidden, it gets a plain row.
            <header
              className={`sticky top-0 z-10 hidden border-0 bg-surface pt-safe pr-safe pl-safe lg:block ${topBar ? 'border-b border-solid border-border' : ''}`}
            >
              <div className={`mx-auto flex ${width} min-h-16 items-center gap-1 px-8`}>
                {hidden && (
                  <button
                    type="button"
                    data-sidebar-show
                    data-sidebar-controls
                    aria-label="Show sidebar"
                    aria-keyshortcuts={keys}
                    title="Show sidebar"
                    onClick={() => toggleSidebar(true)}
                    className="mr-2 -ml-3 flex size-11 shrink-0 cursor-pointer items-center justify-center rounded-md border-0 bg-transparent text-muted hover:bg-sunken hover:text-ink forced-colors:not-focus-visible:outline-1 forced-colors:not-focus-visible:outline-current forced-colors:not-focus-visible:outline-solid"
                  >
                    <Icon name="sidebar" size={20} />
                  </button>
                )}
                {topBar && back && (
                  <button
                    type="button"
                    onClick={back.onBack}
                    className={`${hidden ? '' : '-ml-3'} flex min-h-11 cursor-pointer items-center gap-1 rounded-md border-0 bg-transparent pr-3 pl-2 type-ui text-accent hover:bg-sunken`}
                  >
                    <Icon name="back" size={20} />
                    Back
                  </button>
                )}
                {topBar && heading && (
                  <p aria-hidden="true" className="type-title-sm m-0 text-ink">
                    {heading}
                  </p>
                )}
                {hidden && (
                  <span data-sidebar-controls className="ml-auto shrink-0">
                    <StatusIndicator
                      status={status}
                      {...(onOpenStatus ? { onOpen: onOpenStatus } : {})}
                    />
                  </span>
                )}
              </div>
            </header>
          )}
          <main
            id="main"
            tabIndex={-1}
            className={`mx-auto ${width} pt-[calc(env(safe-area-inset-top,0px)+var(--space-4))] pr-[max(var(--space-5),env(safe-area-inset-right))] pb-[calc(var(--tabbar-height)+env(safe-area-inset-bottom)+88px)] pl-[max(var(--space-5),env(safe-area-inset-left))] lg:px-8 ${hidden && !topBar ? 'lg:pt-2' : 'lg:pt-8'} lg:pb-16`}
          >
            {!ownRow && (heading || back) && (
              // The screen's header row below 1024px: the eyebrow naming the
              // screen (the page's h1; on wide screens read but not shown, as
              // the header shows the title), or Back; the status at the right.
              <ScreenRow className={`mb-2 ${heading ? 'lg:mb-0 lg:min-h-0' : 'lg:hidden'}`}>
                <ShellBackLink />
                {heading && (
                  <h1 className="type-label m-0 min-w-0 text-muted uppercase lg:sr-only">
                    {heading}
                  </h1>
                )}
                <ShellStatus />
              </ScreenRow>
            )}
            {banner}
            {children}
          </main>
        </div>
        <TabBar route={route} onNavigate={onNavigate} />
        {toast}
        <StatusAnnouncer status={status} />
      </div>
    </ShellChromeContext.Provider>
  );
}
