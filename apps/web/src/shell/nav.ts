import type { IconName } from '../components/icons';

/**
 * Top-level areas, in order. The tab bar (phones) and the sidebar (>= 1024px)
 * both render NAV_ITEMS, derived from this tuple and ROUTE_META, so a later area
 * (tasks, agenda) is one more route plus its metadata and needs no change to
 * existing screens (app-shell spec, "Add an area later").
 */
export const ROUTES = ['today', 'find', 'new', 'more'] as const;
export type Route = (typeof ROUTES)[number];

interface RouteMeta {
  /** Tab bar label. */
  label: string;
  /** Sidebar wording when it differs from the tab label. */
  sidebarLabel?: string;
  /** Screen title in the header, when it differs from `sidebarLabel ?? label`. */
  title?: string;
  icon: IconName;
}

/** Every route's metadata, keyed by route: a missing route fails to typecheck. */
const ROUTE_META: Record<Route, RouteMeta> = {
  today: { label: 'Today', icon: 'today' },
  find: { label: 'Find', icon: 'find' },
  new: { label: 'New', sidebarLabel: 'New note', icon: 'new' },
  more: { label: 'More', icon: 'more' },
};

export interface NavItem extends RouteMeta {
  route: Route;
}

/** The nav entries, one per route, in ROUTES order. */
export const NAV_ITEMS: readonly NavItem[] = ROUTES.map((route) => ({
  route,
  ...ROUTE_META[route],
}));

export const SCREEN_TITLES = Object.fromEntries(
  ROUTES.map((route) => {
    const meta = ROUTE_META[route];
    return [route, meta.title ?? meta.sidebarLabel ?? meta.label];
  }),
) as Record<Route, string>;

export function parseRoute(hash: string): Route {
  const name = hash.replace(/^#\/?/, '').split(/[/?]/)[0];
  return (ROUTES as readonly string[]).includes(name ?? '') ? (name as Route) : 'today';
}

/** Where the hash points: a top-level area, or a note (`#/note/<id>`), which is no area. */
export interface AppLocation {
  route: Route | null;
  noteId: string | null;
  /** `#/note/<id>?h=<n>`: open the note scrolled to its heading number n (0-based). */
  heading?: number;
}

export function parseLocation(hash: string): AppLocation {
  const m = /^#\/?note\/([^?]+)(?:\?(.*))?$/u.exec(hash);
  if (m) {
    try {
      const id = decodeURIComponent(m[1] as string);
      const h = new URLSearchParams(m[2] ?? '').get('h');
      if (id && h !== null && /^\d{1,6}$/u.test(h)) {
        return { route: null, noteId: id, heading: Number(h) };
      }
      if (id) return { route: null, noteId: id };
    } catch {
      // A malformed escape: fall through to the default area.
    }
  }
  return { route: parseRoute(hash), noteId: null };
}

/** A note route's search (`#/note/<id>?h=<n>`). */
export interface NoteSearch {
  h?: number | undefined;
}

/**
 * A valid heading number, or undefined: `?h=<n>` is the 0-based heading to
 * open at; anything but 1 to 6 digits is ignored. Accepts the number a
 * search already validated, too.
 */
export function noteHeading(h: unknown): number | undefined {
  if (typeof h === 'string' && /^\d{1,6}$/u.test(h)) return Number(h);
  if (typeof h === 'number' && Number.isInteger(h) && h >= 0 && h <= 999_999) return h;
  return undefined;
}

/**
 * The note route's search. An invalid `h` is cleared explicitly: the router
 * merges this result over the raw search, so leaving it out would keep the
 * raw string.
 */
export function validateNoteSearch(raw: Record<string, unknown>): NoteSearch {
  return { h: noteHeading(raw.h) };
}

/**
 * The path the router matches for a hash: what `parseLocation` reads it as,
 * written in the router's own form (the note ID as one encoded segment, `h`
 * only when valid). The router never sees the raw hash, so a form its own
 * normalisation would read differently (`#/note/abc/`, `#/note/abc#x`,
 * `#/note//abc`, `#//note/abc`) still opens what it opened before, and the
 * address bar keeps the hash as typed.
 */
export function routerPath(hash: string): string {
  const at = parseLocation(hash);
  if (at.noteId !== null) {
    const h = at.heading !== undefined ? `?h=${at.heading}` : '';
    return `/note/${encodeURIComponent(at.noteId)}${h}`;
  }
  if (/^#?\/?$/u.test(hash)) return '/';
  return `/${at.route ?? 'today'}`;
}
