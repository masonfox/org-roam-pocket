import type { IconName } from '../components/icons';

/**
 * Top-level areas. The tab bar (phones) and the sidebar (>= 1024px) both render
 * this list, so a later area (tasks, agenda) is one more entry here and needs no
 * change to existing screens (app-shell spec, "Add an area later").
 */
export const ROUTES = ['today', 'find', 'new', 'more'] as const;
export type Route = (typeof ROUTES)[number];

export interface NavItem {
  route: Route;
  label: string;
  /** Sidebar wording when it differs from the tab label. */
  sidebarLabel?: string;
  icon: IconName;
}

export const NAV_ITEMS: readonly NavItem[] = [
  { route: 'today', label: 'Today', icon: 'today' },
  { route: 'find', label: 'Find', icon: 'find' },
  { route: 'new', label: 'New', sidebarLabel: 'New note', icon: 'new' },
  { route: 'more', label: 'More', icon: 'more' },
];

export const SCREEN_TITLES: Record<Route, string> = {
  today: 'Today',
  find: 'Find',
  new: 'New note',
  more: 'More',
};

export function parseRoute(hash: string): Route {
  const name = hash.replace(/^#\/?/, '').split(/[/?]/)[0];
  return (ROUTES as readonly string[]).includes(name ?? '') ? (name as Route) : 'today';
}
