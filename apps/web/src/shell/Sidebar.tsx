import { BrandMark } from '../brand/BrandMark';
import { Icon } from '../components/icons';
import type { NoteSummary } from '../read/lookup';
import { StatusIndicator } from '../sync/StatusIndicator';
import type { SyncStatus } from '../sync/status';
import { isPlainClick } from './links';
import { RecentList } from './RecentList';
import { focusFindField } from './find-field';
import { NAV_ITEMS, type Route } from './nav';
import { shortcutHint } from './quick-search';
import { chordText, useAriaShortcut, useShortcut } from './shortcuts';
import { toggleSidebar } from './sidebar-prefs';
import { useSidebarTitle } from './sidebar-title';

/** The sidebar's search field's text (C37); it opens the quick search. */
export const SIDEBAR_SEARCH = 'Search notes…';
/** The footer's wording of the idle status, Saved (C37). */
export const ALL_SAVED = 'All changes saved';

interface SidebarProps {
  route: Route | null;
  onNavigate: (route: Route) => void;
  /** Opens the quick search (the search field). */
  onOpenSearch?: () => void;
  recent: readonly NoteSummary[];
  status: SyncStatus;
  onOpenStatus?: (status: SyncStatus) => void;
}

/** The sidebar's areas: every area but Find, which the search field above them replaces. */
const SIDEBAR_ITEMS = NAV_ITEMS.filter((item) => item.route !== 'find');

/**
 * Left sidebar at 1024px and above (C37): the title ("Notes" unless the user
 * set one on Settings; never the app's name by default), a search field
 * that opens the quick search, the top-level areas (Today, New note, Tasks,
 * Settings; the current one on a sunken pill), a Recent list of one-line
 * titles and the sync status ("All changes saved" when idle). Recent rows with
 * an `href` open their note in the read view. Areas come from NAV_ITEMS (the
 * tab bar keeps Find), so a new one is one more entry.
 *
 * The search field is a button drawn as the pill field, with the shortcut
 * (⌘K, Ctrl K) at its right. Without `onOpenSearch` (a story) it goes to Find.
 */
export function Sidebar({
  route,
  onNavigate,
  onOpenSearch,
  recent,
  status,
  onOpenStatus,
}: SidebarProps) {
  // The device's own title; "Notes" until one is set on Settings.
  const title = useSidebarTitle();
  const { chord, off, blocked } = useShortcut('sidebar');
  const keys = useAriaShortcut('sidebar');
  const linkKeys: Partial<Record<Route, string | undefined>> = {
    today: useAriaShortcut('today'),
    new: useAriaShortcut('new'),
  };
  return (
    <aside
      data-sidebar
      className="sticky top-0 hidden h-dvh w-68 shrink-0 flex-col border-0 border-r border-solid border-border bg-raised pt-safe pl-safe lg:flex"
    >
      <div className="flex items-center gap-1 pt-6 pr-2 pb-4">
        <div
          data-sidebar-title
          className="flex min-w-0 flex-1 items-center gap-3 pl-5 font-reading fs-19 font-semibold text-ink"
        >
          <BrandMark />
          <span className="min-w-0 break-words">{title}</span>
        </div>
        <button
          type="button"
          data-sidebar-hide
          aria-label="Hide sidebar"
          aria-keyshortcuts={keys}
          title={off || blocked ? 'Hide sidebar' : `Hide sidebar (${chordText(chord)})`}
          onClick={() => toggleSidebar(true)}
          className="-my-2 flex size-11 shrink-0 cursor-pointer items-center justify-center rounded-md border-0 bg-transparent text-muted hover:bg-sunken hover:text-ink forced-colors:not-focus-visible:outline-1 forced-colors:not-focus-visible:outline-current forced-colors:not-focus-visible:outline-solid"
        >
          <Icon name="sidebar" size={20} />
        </button>
      </div>
      <div className="px-3 pb-4">
        <button
          type="button"
          data-sidebar-search
          aria-haspopup="dialog"
          aria-keyshortcuts="Control+K Meta+K /"
          onClick={() => {
            if (onOpenSearch) onOpenSearch();
            else if (route === 'find') focusFindField();
            else onNavigate('find');
          }}
          className="flex min-h-11 w-full cursor-pointer items-center gap-2 rounded-pill border border-solid border-border bg-raised px-3 text-left type-ui text-muted hover:text-ink"
        >
          <Icon name="find" size={20} className="shrink-0" />
          <span className="flex-1">{SIDEBAR_SEARCH}</span>
          <kbd aria-hidden="true" className="font-ui fs-12 text-muted">
            {shortcutHint()}
          </kbd>
        </button>
      </div>
      <nav aria-label="Primary" className="px-3">
        <ul className="m-0 flex list-none flex-col gap-0.5 p-0">
          {SIDEBAR_ITEMS.map((item) => {
            const current = item.route === route;
            return (
              <li key={item.route}>
                <a
                  href={`#/${item.route}`}
                  aria-current={current ? 'page' : undefined}
                  aria-keyshortcuts={linkKeys[item.route]}
                  onClick={(e) => {
                    if (!isPlainClick(e)) return;
                    e.preventDefault();
                    onNavigate(item.route);
                  }}
                  className={`flex min-h-11 items-center gap-3 rounded-pill px-3 no-underline type-ui ${
                    current
                      ? 'bg-sunken text-ink forced-colors:not-focus-visible:outline-1 forced-colors:not-focus-visible:outline-current forced-colors:not-focus-visible:outline-solid'
                      : 'text-muted hover:bg-sunken hover:text-ink'
                  }`}
                >
                  <Icon name={item.icon} size={20} className={current ? 'text-accent' : ''} />
                  {item.sidebarLabel ?? item.label}
                </a>
              </li>
            );
          })}
        </ul>
      </nav>
      <section
        aria-labelledby="sidebar-recent"
        className="mt-6 min-h-0 flex-1 overflow-y-auto px-3"
      >
        <h2 id="sidebar-recent" className="type-label m-0 mb-1 px-3 text-muted uppercase">
          Recent
        </h2>
        <RecentList recent={recent} />
      </section>
      <div data-sidebar-footer className="flex items-center px-3 py-2 pb-safe">
        <StatusIndicator
          status={status}
          savedLabel={ALL_SAVED}
          {...(onOpenStatus ? { onOpen: onOpenStatus } : {})}
        />
      </div>
    </aside>
  );
}
