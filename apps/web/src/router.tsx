import type { QueryClient } from '@tanstack/react-query';
import { createRootRouteWithContext, createRoute, createRouter } from '@tanstack/react-router';
import type { NotesApi } from './api/client';
import { AppFrame, AreaScreen, NoteRouteScreen, useLegacyLocation } from './shell/AppFrame';
import { appHistory } from './shell/history';
import { noteHeading, validateNoteSearch, type Route } from './shell/nav';

/**
 * The screens as typed routes (design.md D14), on the hash history: every URL
 * the app used before keeps its meaning (`#/today`, `#/find`, `#/new`,
 * `#/more`, `#/note/<id>`, `#/note/<id>?h=<n>`; anything else is Today). The
 * table is in `refactor-query-router-decision.md`; `router.test.tsx` checks it.
 */
export interface RouterContext {
  api: NotesApi;
  queryClient: QueryClient;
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

const routeTree = rootRoute.addChildren([
  indexRoute,
  area('today'),
  area('find'),
  area('new'),
  area('more'),
  noteRoute,
]);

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

export function createAppRouter(context: RouterContext) {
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
  }
}
