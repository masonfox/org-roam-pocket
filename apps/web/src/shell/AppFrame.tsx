import { useQuery, useQueryClient } from '@tanstack/react-query';
import { Outlet, useNavigate, useRouteContext, useRouterState } from '@tanstack/react-router';
import { createContext, useCallback, useContext, useEffect, useMemo, useState } from 'react';
import type { IndexSnapshot, NoteResponse, NotesApi } from '../api/client';
import { indexQuery, queryKeys } from '../api/queries';
import { Icon } from '../components/icons';
import {
  buildLookup,
  noteHref,
  UNAVAILABLE_LOOKUP,
  type NoteLookup,
  type NoteSummary,
} from '../read/lookup';
import { NoteScreen } from '../read/NoteScreen';
import { readViewed, recentNotes, rememberViewed, type Viewed } from '../read/recent';
import { FIND_START, FindScreen, type FindState } from '../search/FindScreen';
import type { SyncStatus } from '../sync/status';
import { AppShell } from './AppShell';
import { goBack } from './history';
import {
  noteHeading,
  parseLocation,
  routerPath,
  type AppLocation,
  type NoteSearch,
  type Route,
} from './nav';
import { MoreScreen } from './screens/MoreScreen';
import { NewScreen } from './screens/NewScreen';
import { TodayScreen } from './screens/TodayScreen';

/** What the screens share with the frame: the index, recent notes, status, navigation. */
interface Screens {
  api: NotesApi;
  index: IndexSnapshot | null;
  indexError: boolean;
  retryIndex: () => void;
  lookup: NoteLookup;
  recent: readonly NoteSummary[];
  tags: readonly string[];
  viewed: readonly Viewed[];
  status: SyncStatus;
  onStatus: (s: SyncStatus) => void;
  openNote: (id: string, heading?: number) => void;
  openFromFind: (id: string, heading?: number) => void;
  focusNote: string | null;
  focused: () => void;
  onLoaded: (note: NoteResponse) => void;
  findState: FindState;
  setFindState: (s: FindState) => void;
}

const ScreensContext = createContext<Screens | null>(null);

function useScreens(): Screens {
  const screens = useContext(ScreensContext);
  if (!screens) throw new Error('screens rendered outside AppFrame');
  return screens;
}

/** The location the router last resolved, read as the hand-written hash routing read it. */
export function useLegacyLocation(): AppLocation {
  const href = useRouterState({ select: (s) => (s.resolvedLocation ?? s.location).href });
  return useMemo(() => parseLocation(`#${href}`), [href]);
}

/** Where the current match points, in the shell's terms (area, or a note). */
function useAppLocation(): AppLocation {
  // The active match's `staticData` (declared on each route in router.tsx);
  // each value is selected on its own, so an equal location does not
  // re-render the frame.
  const area = useRouterState({ select: (s) => s.matches.at(-1)?.staticData.area ?? null });
  const noteId = useRouterState({
    select: (s) => {
      const m = s.matches.at(-1);
      return m?.staticData.note ? ((m.params as { id?: string }).id ?? null) : null;
    },
  });
  const heading = useRouterState({
    select: (s) => {
      const m = s.matches.at(-1);
      return m?.staticData.note ? noteHeading((m.search as NoteSearch).h) : undefined;
    },
  });
  // Only an unmatched URL (a safety net: the history hands the router
  // canonical paths) is read by the old parser.
  const legacy = useLegacyLocation();
  return useMemo((): AppLocation => {
    if (noteId !== null) {
      return heading !== undefined ? { route: null, noteId, heading } : { route: null, noteId };
    }
    if (area !== null) return { route: area, noteId: null };
    return legacy;
  }, [area, noteId, heading, legacy]);
}

/**
 * Goes to `href` (`#/find`, `#/note/abc?h=2`) as the hash routing before the
 * router did: a new entry unless the address is already exactly `href`. When
 * the address is another form of the same screen (`#find`, `#/find/extra`),
 * the router sees no change and would add no entry, so the hash is assigned
 * directly; Back then returns to the form typed.
 */
function go(href: string, push: () => void): void {
  const hash = window.location.hash;
  if (hash !== href && routerPath(hash) === routerPath(href)) window.location.hash = href;
  else push();
}

/**
 * The root route: the navigation shell around the current screen, and the
 * state the screens share (index snapshot, recent notes, sync status, Find's
 * query). The index is a query (`['index']`); notes load in their screen.
 */
export function AppFrame() {
  const { api } = useRouteContext({ from: '__root__' });
  const queryClient = useQueryClient();
  const navigate = useNavigate();
  const at = useAppLocation();
  // Driven by the editor's save flow (batch 6) until the sync state machine lands (batch 10).
  const [status, setStatus] = useState<SyncStatus>({ kind: 'saved' });
  const onStatus = useCallback((s: SyncStatus) => setStatus(s), []);
  // Fetched alongside the note, not before it: a refetch keeps the previous
  // snapshot in place until the new one arrives.
  const indexLoad = useQuery(indexQuery(api));
  const [viewed, setViewed] = useState(readViewed);
  // The latest note load (`n` counts loads) and the last load reconciled with the index.
  const [loaded, setLoaded] = useState<{ rev: string; n: number } | null>(null);
  const [reconciled, setReconciled] = useState(0);
  // Refetches asked for by the reconciliation below (sent from an effect).
  const [refetches, setRefetches] = useState(0);

  // A failed request shows no snapshot (Find and the picker offer Retry), as
  // before, even when an earlier one had loaded.
  const index = indexLoad.status === 'success' ? indexLoad.data : null;
  const indexError = indexLoad.status === 'error';
  const indexPending = indexLoad.status === 'pending' || indexLoad.fetchStatus === 'fetching';
  const resolver = useMemo(() => (index ? buildLookup(index) : null), [index]);
  // Until an index has loaded, links resolve to nothing but none is labelled
  // missing. A snapshot at another revision than the note still resolves
  // links, but cannot say a target is missing.
  const current = !loaded || (index !== null && index.rev === loaded.rev);
  const lookup = useMemo(
    () => (!resolver ? UNAVAILABLE_LOOKUP : current ? resolver : { ...resolver, available: false }),
    [resolver, current],
  );
  const recent = useMemo(() => recentNotes(index, viewed), [index, viewed]);
  // Every tag in the index, for the editor's tag prompt.
  const tags = useMemo(
    () =>
      [...new Set(index?.nodes.flatMap((n) => n.tags) ?? [])].sort((a, b) => a.localeCompare(b)),
    [index],
  );
  const openNote = useCallback(
    (id: string, heading?: number) => {
      go(
        noteHref(id, heading),
        () =>
          void navigate({
            to: '/note/$id',
            params: { id },
            search: heading !== undefined && heading >= 0 ? { h: heading } : {},
            // Keep the entry's state, so opening the note already open adds no entry.
            state: (prev) => prev,
          }),
      );
    },
    [navigate],
  );
  const onNavigate = useCallback(
    (route: Route) => {
      go(`#/${route}`, () => void navigate({ to: `/${route}`, state: (prev) => prev }));
    },
    [navigate],
  );
  // A note opened from Find takes focus to its heading once loaded (used once).
  const [focusNote, setFocusNote] = useState<string | null>(null);
  const openFromFind = useCallback(
    (id: string, heading?: number) => {
      setFocusNote(id);
      openNote(id, heading);
    },
    [openNote],
  );
  const focused = useCallback(() => setFocusNote(null), []);
  // Find keeps its query, mode and chip while a note is open, so Back returns to the results.
  const [findState, setFindState] = useState<FindState>(FIND_START);
  // Retry starts over: no snapshot, Loading, then the answer.
  const retryIndex = useCallback(() => {
    void queryClient.resetQueries({ queryKey: queryKeys.index, exact: true });
  }, [queryClient]);
  const onLoaded = useCallback((note: NoteResponse) => {
    setViewed((v) => rememberViewed(note.id, v));
    setLoaded((l) => ({ rev: note.rev, n: (l?.n ?? 0) + 1 }));
  }, []);
  // Once both the note and the current index request have settled, in either
  // order: refetch a failed or older index. At most once per note load, so a
  // server that keeps disagreeing cannot cause a loop.
  // (State adjusted during render, so no effect runs a cascading update.)
  if (loaded && reconciled !== loaded.n && !indexPending) {
    setReconciled(loaded.n);
    if (indexError || index?.rev !== loaded.rev) setRefetches((n) => n + 1);
  }
  const { refetch } = indexLoad;
  useEffect(() => {
    // Joins a request already in flight rather than cancelling it.
    if (refetches > 0) void refetch({ cancelRefetch: false });
  }, [refetches, refetch]);

  const screens: Screens = {
    api,
    index,
    indexError,
    retryIndex,
    lookup,
    recent,
    tags,
    viewed,
    status,
    onStatus,
    openNote,
    openFromFind,
    focusNote,
    focused,
    onLoaded,
    findState,
    setFindState,
  };

  return (
    <ScreensContext.Provider value={screens}>
      {at.noteId !== null ? (
        <AppShell
          route={null}
          onNavigate={onNavigate}
          status={status}
          recent={recent}
          title={null}
          wide
          leading={
            <button
              type="button"
              onClick={goBack}
              className="-ml-3 flex min-h-11 cursor-pointer items-center gap-1 rounded-md border-0 bg-transparent pr-3 pl-2 type-ui text-accent hover:bg-sunken"
            >
              <Icon name="back" size={20} />
              Back
            </button>
          }
        >
          <Outlet />
        </AppShell>
      ) : (
        <AppShell route={at.route} onNavigate={onNavigate} status={status} recent={recent}>
          <Outlet />
        </AppShell>
      )}
    </ScreensContext.Provider>
  );
}

/** A top-level area's screen. */
export function AreaScreen({ route }: { route: Route }) {
  const s = useScreens();
  switch (route) {
    case 'today':
      return <TodayScreen now={new Date()} recent={s.recent} onOpen={s.openNote} />;
    case 'find':
      return (
        <FindScreen
          api={s.api}
          index={s.index}
          indexError={s.indexError}
          onRetryIndex={s.retryIndex}
          recent={s.recent}
          onOpen={s.openFromFind}
          initial={s.findState}
          onStateChange={s.setFindState}
        />
      );
    case 'new':
      return <NewScreen />;
    case 'more':
      return <MoreScreen status={s.status} />;
  }
}

/** A note's screen (`#/note/<id>`, optionally at heading `?h=<n>`). */
export function NoteRouteScreen({ id, heading }: { id: string; heading?: number }) {
  const s = useScreens();
  return (
    <NoteScreen
      key={id}
      id={id}
      {...(heading !== undefined ? { heading } : {})}
      api={s.api}
      lookup={s.lookup}
      onOpen={s.openNote}
      onLoaded={s.onLoaded}
      focusOnOpen={s.focusNote === id}
      tags={s.tags}
      onStatus={s.onStatus}
      index={s.index}
      indexError={s.indexError}
      onRetryIndex={s.retryIndex}
      viewed={s.viewed}
      onFocused={s.focused}
    />
  );
}
