import { isDayId, isTemplateKind } from '@org-roam-pocket/org';
import type { IconName } from '../components/icons';

/**
 * Top-level areas, in order. The tab bar (phones) and the sidebar (>= 1024px)
 * both render NAV_ITEMS, derived from this tuple and ROUTE_META, so a later area
 * (tasks, agenda) is one more route plus its metadata and needs no change to
 * existing screens (app-shell spec, "Add an area later").
 */
export const ROUTES = ['today', 'find', 'new', 'tasks', 'settings'] as const;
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
  tasks: { label: 'Tasks', icon: 'tasks' },
  settings: { label: 'Settings', icon: 'settings' },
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
  // `#/recent` (the Recent tab, removed: app-shell "Old Recent link"):
  // Find's default list carries it now.
  if (name === 'recent') return 'find';
  // `#/more` (the More tab, renamed Settings): old bookmarks and installed
  // PWA links open Settings (app-shell "Old More link").
  if (name === 'more') return 'settings';
  return (ROUTES as readonly string[]).includes(name ?? '') ? (name as Route) : 'today';
}

/**
 * The Settings sub-screens below 1024px (`#/settings/<section>`; app-shell
 * "Settings sub-screens"), with each one's heading.
 */
export const SETTINGS_SECTIONS = {
  appearance: 'Appearance',
  sidebar: 'Sidebar title',
  sync: 'Sync details',
  offline: 'Offline copy',
} as const;
export type SettingsSection = keyof typeof SETTINGS_SECTIONS;

/** The sub-screen an address segment names, or null (the Settings root). */
export function settingsSection(name: unknown): SettingsSection | null {
  return typeof name === 'string' && Object.hasOwn(SETTINGS_SECTIONS, name)
    ? (name as SettingsSection)
    : null;
}

/**
 * The sections of the one page at 1024px and above, in the section nav's order.
 * `shortcuts` and `about` are addresses only there: below, it is an unknown sub-route (the root).
 */
export const WIDE_SECTIONS = {
  sync: 'Sync',
  appearance: 'Appearance',
  sidebar: 'Sidebar',
  shortcuts: 'Keyboard shortcuts',
  offline: 'Offline',
  about: 'About',
} as const;
export type WideSection = keyof typeof WIDE_SECTIONS;

/** The section an address segment names on the one page, or null (its top). */
export function wideSection(name: unknown): WideSection | null {
  return typeof name === 'string' && Object.hasOwn(WIDE_SECTIONS, name)
    ? (name as WideSection)
    : null;
}

/** Where the hash points: a top-level area, or a note (`#/note/<id>`), which is no area. */
export interface AppLocation {
  route: Route | null;
  noteId: string | null;
  /** `#/note/<id>?h=<n>`: open the note scrolled to its heading number n (0-based). */
  heading?: number;
  /** A full-screen detail (batch 10): the conflict view or the Not synced detail. */
  detail?: 'conflict' | 'not-synced' | 'queue';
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

/** New's search (`#/new?title=<t>`, `#/new/<template>?title=<t>`): a title to start from. */
export interface NewSearch extends Record<string, unknown> {
  title?: string | undefined;
}

/** A non-empty title string (at most 1,000 characters), or nothing. */
export function validateNewSearch(raw: Record<string, unknown>): NewSearch {
  const t = raw.title;
  return { title: typeof t === 'string' && t !== '' ? t.slice(0, 1000) : undefined };
}

/** Find's search (`#/find?q=<query>&mode=text`): a query to start from, and the mode it is for. */
export interface FindSearch extends Record<string, unknown> {
  q?: string | undefined;
  mode?: 'text' | undefined;
}

/**
 * A non-empty query (at most 1,000 characters) and, only for `text`, the Full
 * text mode (Titles is the default and is never written). Keys are returned in
 * the order `routerPath` compares them in: `q`, then `mode`.
 */
export function validateFindSearch(raw: Record<string, unknown>): FindSearch {
  const q = raw.q;
  const query = typeof q === 'string' && q.trim() !== '' ? q.slice(0, 1000) : undefined;
  return { q: query, mode: query !== undefined && raw.mode === 'text' ? 'text' : undefined };
}

/**
 * Search strings as plain strings, first value wins (as `URLSearchParams.get`
 * read them before), not the router's default JSON parsing.
 */
export function parseSearch(search: string): Record<string, string> {
  const out: Record<string, string> = {};
  for (const [k, v] of new URLSearchParams(search)) if (!(k in out)) out[k] = v;
  return out;
}

export function stringifySearch(search: Record<string, unknown>): string {
  const params = new URLSearchParams();
  for (const [k, v] of Object.entries(search)) {
    if (v !== undefined && v !== null) params.set(k, String(v as string | number));
  }
  const s = params.toString();
  return s ? `?${s}` : '';
}

/**
 * The path the router matches for a hash: what `parseLocation` reads it as.
 *
 * A hash already in the router's own form passes through unchanged, search
 * included: its path is the one `parseLocation` reads (a registered route),
 * it has no second `#`, and the router reads its search back as typed (for a
 * note, with the same heading). So a route's search params reach the router.
 *
 * Any other form is rewritten to the router's form of what `parseLocation`
 * reads (the note ID as one encoded segment, `h` only when valid, an area
 * without the rest): `#find`, `#/find/extra`, `#/note/abc/`, `#/note/a/b`,
 * `#/note/abc#x`, `?h=002`, `#//note/abc`. The router never sees those raw,
 * so it opens what the old parser opened, and the address bar keeps the hash
 * as typed (the router rewrites an address whose search it reads otherwise).
 *
 * A nested path such as `#/today/2026-12-15` is a rewritten form (the old
 * parser reads it as Today): a route that gives such a path a meaning of its
 * own must extend this function (design.md D14).
 */
export function routerPath(hash: string): string {
  // `#/conflict/<id>` and `#/not-synced` (batch 10): the conflict view and the
  // Not synced detail. The old parser reads both as Today; the router has
  // routes of their own (design.md D14 rule 2). The id stays one segment.
  const conflict = /^#\/conflict\/([^/?#]+)$/u.exec(hash);
  if (conflict) return `/conflict/${conflict[1]}`;
  if (hash === '#/not-synced') return '/not-synced';
  // `#/queue` (batch 11): the queued items. Read as Today by the old parser.
  if (hash === '#/queue') return '/queue';
  // `#/today/<YYYY-MM-DD>` (batch 9): a journal day. The old parser reads it as
  // Today; the router has a route of its own for a real date (design.md D14
  // rule 2). Anything else after `#/today/` stays Today.
  const day = /^#\/today\/(\d{4}-\d{2}-\d{2})$/u.exec(hash);
  if (day && isDayId(day[1])) return `/today/${day[1]}`;
  // `#/new/<template>` (batch 8): the title step. The old parser reads it as
  // New; the router has a route of its own for it (design.md D14 rule 2).
  const step = /^#\/new\/([^/?#]+)(\?[^#]*)?$/u.exec(hash);
  if (step && isTemplateKind(step[1])) {
    const search =
      step[2] === undefined ? '' : stringifySearch(validateNewSearch(parseSearch(step[2])));
    return `/new/${step[1]}${search}`;
  }
  // `#/settings/<section>`: a Settings sub-screen, or a section of the one page.
  // The old parser reads it as Settings, which is what an unknown name stays.
  const settings = /^#\/settings\/([^/?#]+)(\?[^#]*)?$/u.exec(hash);
  if (settings && wideSection(settings[1])) return `/settings/${settings[1]}`;
  const at = parseLocation(hash);
  const typed = /^#(\/[^?#]*)(\?[^#]*)?$/u.exec(hash);
  let path: string;
  let validate: (raw: Record<string, string>) => Record<string, unknown> = (raw) => raw;
  if (at.noteId !== null) {
    path = `/note/${encodeURIComponent(at.noteId)}`;
    validate = (raw) => ({ ...raw, ...validateNoteSearch(raw) });
  } else if (/^#?\/?$/u.test(hash)) {
    return '/';
  } else {
    // `#/?…` is the index route (Today), as `#/` is.
    path = typed?.[1] === '/' ? '/' : `/${at.route ?? 'today'}`;
    if (path === '/new') validate = (raw) => ({ ...validateNewSearch(raw) });
    if (path === '/find') validate = (raw) => ({ ...validateFindSearch(raw) });
  }
  if (typed?.[1] === path && typed[2] !== undefined) {
    const raw = parseSearch(typed[2]);
    const same = at.noteId === null || noteHeading(raw.h) === at.heading;
    if (same && stringifySearch(validate(raw)) === typed[2]) return `${path}${typed[2]}`;
  }
  const h = at.heading !== undefined ? `?h=${at.heading}` : '';
  return `${path}${h}`;
}
