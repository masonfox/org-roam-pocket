import { Icon } from '../components/icons';
import { TypeLabel } from '../components/TypeLabel';
import type { NoteSummary } from '../read/lookup';
import { StatusIndicator } from '../sync/StatusIndicator';
import type { SyncStatus } from '../sync/status';
import { isPlainClick } from './links';
import { NAV_ITEMS, type Route } from './nav';

interface SidebarProps {
  route: Route | null;
  onNavigate: (route: Route) => void;
  recent: readonly NoteSummary[];
  status: SyncStatus;
  onOpenStatus?: (status: SyncStatus) => void;
}

/**
 * Left sidebar at 1024px and above: the top-level areas (Today, Find, New note,
 * More), a Recent list and the sync status. Recent rows with an `href` open
 * their note in the read view. Areas come from NAV_ITEMS, so a new one is one
 * more entry.
 */
export function Sidebar({ route, onNavigate, recent, status, onOpenStatus }: SidebarProps) {
  return (
    <aside className="sticky top-0 hidden h-dvh w-68 shrink-0 flex-col border-0 border-r border-solid border-border bg-raised pt-safe pl-safe lg:flex">
      <div className="px-5 pt-6 pb-4 font-reading text-[19px] font-semibold text-ink">
        org-roam-pocket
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
                  className={`flex min-h-11 items-center gap-3 rounded-md px-3 no-underline type-ui ${
                    current ? 'bg-sunken text-ink' : 'text-muted hover:bg-sunken hover:text-ink'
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
                  className="flex min-h-11 flex-col justify-center rounded-md px-3 py-1.5 no-underline hover:bg-sunken"
                >
                  <span className="truncate font-reading text-[15px] text-ink">{note.title}</span>
                  <TypeLabel type={note.type} />
                </a>
              ) : (
                <div className="flex min-h-11 flex-col justify-center rounded-md px-3 py-1.5">
                  <span className="truncate font-reading text-[15px] text-ink">{note.title}</span>
                  <TypeLabel type={note.type} />
                </div>
              )}
            </li>
          ))}
        </ul>
      </section>
      <div className="flex items-center justify-between border-0 border-t border-solid border-border px-5 py-2 pb-safe">
        <span className="type-ui text-muted">Sync</span>
        <StatusIndicator status={status} {...(onOpenStatus ? { onOpen: onOpenStatus } : {})} />
      </div>
    </aside>
  );
}
