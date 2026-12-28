import type { QueryClient } from '@tanstack/react-query';
import { createRootRouteWithContext, createRoute, createRouter } from '@tanstack/react-router';
import type { NoteResponse, NotesApi } from './api/client';
import { isDayId, isTemplateKind } from '@org-roam-pocket/org';
import type { Clock } from './journal/clock';
import type { OfflineCache } from './offline/cache';
import type { PreviewMemory } from './api/preview-memory';
import type { JournalQueue } from './offline/queue';
import {
  AppFrame,
  AreaScreen,
  FindRouteScreen,
  NewArea,
  NewTitleArea,
  ConflictRouteScreen,
  NoteRouteScreen,
  NotSyncedRouteScreen,
  QueueRouteScreen,
  TodayArea,
  useLegacyLocation,
} from './shell/AppFrame';
import { appHistory } from './shell/history';
import {
  noteHeading,
  parseSearch,
  stringifySearch,
  validateFindSearch,
  validateNewSearch,
  validateNoteSearch,
  type Route,
} from './shell/nav';

/**
 * The screens as typed routes (design.md D14), on the hash history: every URL
 * the app used before keeps its meaning (`#/today`, `#/find`, `#/new`,
 * `#/settings` (`#/more` reads as it), `#/settings/<section>` (appearance,
 * sidebar, sync or offline: a sub-screen below 1024px, a section of the one
 * page from it; `about` is a section there only; any other name is Settings),
 * `#/note/<id>`, `#/note/<id>?h=<n>`; anything else is Today). The
 * table is in `refactor-query-router-decision.md`; `router.test.tsx` checks it.
 * Batch 8 adds `#/new?title=<t>` (cards, title from Find) and
 * `#/new/<template>?title=<t>` (the title step; `routerPath` knows the path).
 * Batch 9 adds `#/today/<YYYY-MM-DD>` (a journal day; `routerPath` knows it).
 */
export interface RouterContext {
  api: NotesApi;
  queryClient: QueryClient;
  /** The device clock (task 9.3); the system clock unless a test injects one. */
  clock?: Clock;
  /**
   * Live sync (batch 10): the periodic pull, the server's sync details and
   * open conflicts feed the status. The app turns it on (main.tsx); tests of
   * earlier batches leave it off, so they make no request they did not make before.
   */
  live?: boolean;
  /** The device's journal queue (batch 11); one per app. */
  queue?: JournalQueue;
  /** The device's read caches (batch 11); `api` already reads through them. */
  cache?: OfflineCache;
  /** The session's note and day previews (loading-continuity); `api` already evicts through it. */
  previewMemory?: PreviewMemory<NoteResponse>;
}

const rootRoute = createRootRouteWithContext<RouterContext>()({
  component: AppFrame,
  // Any other URL is read the way the hand-written hash routing read it:
  // Today for an unknown area, a note for a hand-typed `#/note/a/b`.
  notFoundComponent: LegacyScreen,
});

function LegacyScreen() {
  const at = useLegacyLocation();
  return at.noteId !== null ? (
    <NoteRouteScreen
      id={at.noteId}
      {...(at.heading !== undefined ? { heading: at.heading } : {})}
    />
  ) : (
    <AreaScreen route={at.route ?? 'today'} />
  );
}

const indexRoute = createRoute({
  getParentRoute: () => rootRoute,
  path: '/',
  staticData: { area: 'today' },
  component: () => <AreaScreen route="today" />,
});

const area = <R extends Route>(route: R) =>
  createRoute({
    getParentRoute: () => rootRoute,
    path: `/${route}`,
    staticData: { area: route },
    component: () => <AreaScreen route={route} />,
  });

/** Find: `?q=<query>&mode=text` starts it on a query (the quick search's "Search full text"). */
const findRoute = createRoute({
  getParentRoute: () => rootRoute,
  path: '/find',
  staticData: { area: 'find' },
  validateSearch: validateFindSearch,
  component: FindRoute,
});

function FindRoute() {
  const { q, mode } = findRoute.useSearch();
  return <FindRouteScreen q={q} mode={mode} />;
}

/** A journal day (batch 9). A date that is not real shows Today, as the old parser read it. */
const todayDateRoute = createRoute({
  getParentRoute: () => rootRoute,
  path: '/today/$date',
  staticData: { area: 'today' },
  component: TodayDateRoute,
});

function TodayDateRoute() {
  const { date } = todayDateRoute.useParams();
  return <TodayArea date={isDayId(date) ? date : null} />;
}

/** New: the template cards; `?title=` carries a title from Find's "Create note". */
const newRoute = createRoute({
  getParentRoute: () => rootRoute,
  path: '/new',
  staticData: { area: 'new' },
  validateSearch: validateNewSearch,
  component: NewRoute,
});

function NewRoute() {
  const { title } = newRoute.useSearch();
  return <NewArea title={title ?? ''} />;
}

/** New, title step for one template (an unknown template shows the cards). */
const newKindRoute = createRoute({
  getParentRoute: () => rootRoute,
  path: '/new/$kind',
  staticData: { area: 'new' },
  validateSearch: validateNewSearch,
  component: NewKindRoute,
});

function NewKindRoute() {
  const { kind } = newKindRoute.useParams();
  const { title } = newKindRoute.useSearch();
  return isTemplateKind(kind) ? (
    <NewTitleArea kind={kind} title={title ?? ''} />
  ) : (
    <NewArea title={title ?? ''} />
  );
}

/** A Settings sub-screen or page section (`#/settings/<section>`); the shell reads it. */
const settingsSectionRoute = createRoute({
  getParentRoute: () => rootRoute,
  path: '/settings/$section',
  staticData: { area: 'settings' },
  component: () => <AreaScreen route="settings" />,
});

const noteRoute = createRoute({
  getParentRoute: () => rootRoute,
  path: '/note/$id',
  staticData: { note: true },
  validateSearch: validateNoteSearch,
  component: NoteRoute,
});

function NoteRoute() {
  const { id } = noteRoute.useParams();
  const h = noteHeading(noteRoute.useSearch().h);
  return <NoteRouteScreen id={id} {...(h !== undefined ? { heading: h } : {})} />;
}

/** The conflict view (batch 10): `#/conflict/<record id | note:<note id>>`. */
const conflictRoute = createRoute({
  getParentRoute: () => rootRoute,
  path: '/conflict/$id',
  staticData: { detail: 'conflict' },
  component: ConflictRoute,
});

function ConflictRoute() {
  const { id } = conflictRoute.useParams();
  return <ConflictRouteScreen id={id} />;
}

/** The Not synced detail (batch 10). */
const notSyncedRoute = createRoute({
  getParentRoute: () => rootRoute,
  path: '/not-synced',
  staticData: { detail: 'not-synced' },
  component: NotSyncedRouteScreen,
});

/** The queued journal text on this device (batch 11). */
const queueRoute = createRoute({
  getParentRoute: () => rootRoute,
  path: '/queue',
  staticData: { detail: 'queue' },
  component: QueueRouteScreen,
});

const routeTree = rootRoute.addChildren([
  conflictRoute,
  notSyncedRoute,
  queueRoute,
  indexRoute,
  area('today'),
  todayDateRoute,
  findRoute,
  newRoute,
  newKindRoute,
  area('tasks'),
  area('settings'),
  settingsSectionRoute,
  noteRoute,
]);

/**
 * `#/more` (the More tab's address, now Settings): the address bar is
 * rewritten in place to `#/settings` (no new history entry), keeping a query.
 * `routerPath` already reads the old hash as Settings, so this is only the
 * address; bookmarks and installed PWA links keep working.
 */
function redirectOldMoreAddress(): void {
  const m = /^#\/more(?=[?]|$)/u.exec(window.location.hash);
  if (!m) return;
  const url = `${window.location.pathname}${window.location.search}#/settings${window.location.hash.slice(m[0].length)}`;
  window.history.replaceState(window.history.state, '', url);
}

export function createAppRouter(context: RouterContext) {
  redirectOldMoreAddress();
  const router = createRouter({
    routeTree,
    history: appHistory(),
    context,
    // `#/Find` was Today before; keep it so.
    caseSensitive: true,
    parseSearch,
    stringifySearch,
    scrollRestoration: false,
  });
  // The router scrolls the window to the top after every navigation, even
  // with scroll restoration off. The app never did: the browser keeps or
  // restores the scroll position. Drop that listener (the only one at this
  // point); `router.test.tsx` checks that no navigation scrolls.
  for (const listener of [...router.subscribers]) {
    if (listener.eventType === 'onRendered') router.subscribers.delete(listener);
  }
  return router;
}

export type AppRouter = ReturnType<typeof createAppRouter>;

declare module '@tanstack/react-router' {
  interface Register {
    router: AppRouter;
  }
  /**
   * What the shell shows for a route (`AppFrame` reads it from the active
   * match): the area whose tab is current, or a note (Back, no tab). A new
   * screen declares one of the two here, not in a list in the shell.
   */
  interface StaticDataRouteOption {
    area?: Route;
    note?: true;
    /** A full-screen detail with Back and no current tab (batch 10). */
    detail?: 'conflict' | 'not-synced' | 'queue';
  }
}
