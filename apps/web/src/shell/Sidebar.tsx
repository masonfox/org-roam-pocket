import { BrandMark } from '../brand/BrandMark';
import { Icon } from '../components/icons';
import type { NoteSummary } from '../read/lookup';
import { StatusIndicator } from '../sync/StatusIndicator';
import type { SyncStatus } from '../sync/status';
import { isPlainClick } from './links';
import { NAV_ITEMS, type Route } from './nav';

/** The sidebar's title (C37): the notes, not the app's name. */
export const SIDEBAR_TITLE = 'Notes';
/** The sidebar's search field's text (C37); it opens Find. */
export const SIDEBAR_SEARCH = 'Search notes…';
/** The footer's wording of the idle status, Saved (C37). */
export const ALL_SAVED = 'All changes saved';

interface SidebarProps {
  route: Route | null;
  onNavigate: (route: Route) => void;
  recent: readonly NoteSummary[];
  status: SyncStatus;
  onOpenStatus?: (status: SyncStatus) => void;
}

/** Find's own search field, once Find is on screen. */
function focusFindField() {
  document.querySelector<HTMLInputElement>('#main [data-find] input[type="search"]')?.focus();
}

/**
 * Left sidebar at 1024px and above (C37): the title "Notes", a search field
 * that opens Find, the top-level areas (Today, Find, New note, More; the
 * current one on a sunken pill), a Recent list of one-line titles and the
 * sync status ("All changes saved" when idle). Recent rows with an `href`
 * open their note in the read view. Areas come from NAV_ITEMS, so a new one
 * is one more entry.
 *
 * The search field is a link to Find drawn as the pill field: Find's own
 * field takes focus as Find opens (or at once, on Find), so typing goes there
 * and there is one search, not two.
 */
export function Sidebar({ route, onNavigate, recent, status, onOpenStatus }: SidebarProps) {
  return (
    <aside className="sticky top-0 hidden h-dvh w-68 shrink-0 flex-col border-0 border-r border-solid border-border bg-raised pt-safe pl-safe lg:flex">
      <div
        data-sidebar-title
        className="flex items-center gap-3 px-5 pt-6 pb-4 font-reading fs-19 font-semibold text-ink"
      >
        <BrandMark />
        {SIDEBAR_TITLE}
      </div>
      <div className="px-3 pb-4">
        <a
          href="#/find"
          data-sidebar-search
          onClick={(e) => {
            if (!isPlainClick(e)) return;
            e.preventDefault();
            if (route === 'find') focusFindField();
            else onNavigate('find');
          }}
          className="flex min-h-11 items-center gap-2 rounded-pill border border-solid border-border bg-raised px-3 no-underline type-ui text-muted hover:text-ink"
        >
          <Icon name="find" size={20} className="shrink-0" />
          {SIDEBAR_SEARCH}
        </a>
      </div>
      <nav aria-label="Primary" className="px-3">
        <ul className="m-0 flex list-none flex-col gap-0.5 p-0">
          {NAV_ITEMS.map((item) => {
            const current = item.route === route;
            return (
              <li key={item.route}>
                <a
                  href={`#/${item.route}`}
                  aria-current={current ? 'page' : undefined}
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
        <ul className="m-0 list-none p-0">
          {recent.map((note) => (
            <li key={note.key}>
              {note.href ? (
                <a
                  href={note.href}
                  data-recent-row
                  className="flex min-h-11 items-center rounded-md px-3 no-underline type-ui text-muted hover:bg-sunken hover:text-ink"
                >
                  <span className="truncate">{note.title}</span>
                </a>
              ) : (
                <div
                  data-recent-row
                  className="flex min-h-11 items-center rounded-md px-3 type-ui text-muted"
                >
                  <span className="truncate">{note.title}</span>
                </div>
              )}
            </li>
          ))}
        </ul>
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
