import { Icon } from '../components/icons';
import { focusFindField } from './find-field';
import { isPlainClick } from './links';
import { NAV_ITEMS, type Route } from './nav';

interface TabBarProps {
  /** The current area, or null on a screen that is no area (a note). */
  route: Route | null;
  onNavigate: (route: Route) => void;
}

/**
 * Bottom tab bar for phones and iPad portrait: 56px tall plus the bottom
 * safe-area inset, so nothing sits under the home indicator. Hidden at 1024px
 * and above, where the sidebar replaces it.
 */
export function TabBar({ route, onNavigate }: TabBarProps) {
  return (
    <nav
      aria-label="Primary"
      className="fixed inset-x-0 bottom-0 z-20 border-0 border-t border-solid border-border bg-surface pb-safe pl-safe pr-safe lg:hidden"
    >
      <ul className="m-0 mx-auto flex h-(--tabbar-height) max-w-xl list-none p-0">
        {NAV_ITEMS.map((item) => {
          const current = item.route === route;
          return (
            <li key={item.route} className="flex flex-1">
              <a
                href={`#/${item.route}`}
                aria-current={current ? 'page' : undefined}
                onClick={(e) => {
                  if (!isPlainClick(e)) return;
                  e.preventDefault();
                  // Find's tab while on Find: the field takes focus (typing starts at once).
                  if (current && item.route === 'find') focusFindField();
                  onNavigate(item.route);
                }}
                className={`flex min-h-11 flex-1 flex-col items-center justify-center gap-0.5 no-underline type-label tracking-normal ${
                  current ? 'text-accent' : 'text-muted'
                }`}
              >
                <Icon name={item.icon} size={24} />
                <span className="fs-11 font-medium">{item.label}</span>
              </a>
            </li>
          );
        })}
      </ul>
    </nav>
  );
}
