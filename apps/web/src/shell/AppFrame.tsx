import { useQuery, useQueryClient } from '@tanstack/react-query';
import { Outlet, useNavigate, useRouteContext, useRouterState } from '@tanstack/react-router';
import {
  createContext,
  Suspense,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useRef,
  useState,
  type RefObject,
} from 'react';
import type { TemplateKind } from '@org-roam-pocket/org';
import type { IndexSnapshot, NoteResponse, NotesApi } from '../api/client';
import type { Created } from '../create/useCreateNote';
import { indexQuery, queryKeys } from '../api/queries';
import {
  buildLookup,
  noteHref,
  UNAVAILABLE_LOOKUP,
  type NoteLookup,
  type NoteSummary,
} from '../read/lookup';
import { NoteScreen } from '../read/NoteScreen';
import {
  deletedMessage,
  restoredMessage,
  undoDelete,
  type DeletedNote,
} from '../read/useDeleteNote';
import { readViewed, recentNotes, rememberViewed, type Viewed } from '../read/recent';
import { FIND_START, FindScreen, type FindState } from '../search/FindScreen';
import { focusFindField } from './find-field';
import { lazyWithRetry } from '../loading/lazyWithRetry';
import { shortcutTarget, shortcutViewport } from './quick-search';
import type { StatusUpdate, SyncStatus } from '../sync/status';
import { statusOwner, type ClaimStatus } from '../sync/status-owner';
import { Toast } from '../components/Toast';
import {
  defaultStorage,
  deleteDraft,
  deleteDraftIf,
  restoreSetAside,
  unhideDraft,
} from '../editor/drafts';
import { ConflictScreen, type KeptTheirs } from '../sync/ConflictScreen';
import { conflictRouteId } from '../sync/model';
import { NotSyncedScreen } from '../sync/NotSyncedScreen';
import { PUSH_FAILED, syncKeys, useSync, withPushToast, type SyncState } from '../sync/useSync';
import { AppShell } from './AppShell';
import { moveFocus } from './move-focus';
import { listenForShortcuts } from './shortcuts';
import { toggleSidebar } from './sidebar-prefs';
import type { ShellBack } from './chrome';
import { goBack, hasInAppBack, previousEntry, rememberEntry } from './history';
import {
  noteHeading,
  parseLocation,
  SCREEN_TITLES,
  routerPath,
  settingsSection,
  wideSection,
  type AppLocation,
  type NoteSearch,
  type Route,
  type SettingsSection,
  type WideSection,
} from './nav';
import { useWide } from './wide';
import { SettingsScreen, type SettingsView } from './screens/SettingsScreen';
import { NewScreen, NewTitleScreen } from './screens/NewScreen';
import { systemClock, today, type Clock } from '../journal/clock';
import {
  newDraftGen,
  NO_TODAY_DRAFTS,
  TodayScreen,
  type TodayDraftsState,
} from '../journal/TodayScreen';
import { JournalQueue, queueReport, type FlushOutcome, type QueueState } from '../offline/queue';
import { useQueueFlush, useQueueState } from '../offline/useQueue';
import { QueueScreen } from '../offline/QueueScreen';
import type { OfflineCache } from '../offline/cache';
import type { PreviewMemory } from '../api/preview-memory';
import { applyUpdate, holdReload, useUpdateReady } from '../sw/register';
import { anyWriteOut } from '../editor/pending-saves';
import { useOnline } from '../api/useOnline';
import { refreshSidebarTitle, saveSidebarTitle, type SaveTitleResult } from './sidebar-title';
import type { ToastRequest } from '../tasks/completion';
import { TasksFrame } from '../tasks/TasksFrame';

/**
 * The quick search box (search spec, "Quick search"): its own chunk, loaded the
 * first time it opens (the service worker precaches it, so it opens offline too).
 */
const QuickSearch = lazyWithRetry<import('./QuickSearch').QuickSearchProps>(
  () => import('./QuickSearch').then((m) => ({ default: m.QuickSearch })),
  { message: 'Could not load search.' },
);

declare module '@tanstack/history' {
  interface HistoryState {
    /** Set on a Settings sub-screen opened from its row, so its back link can go Back. */
    orpFromSettings?: boolean;
  }
}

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
  onStatus: (s: StatusUpdate) => void;
  /** A passing claim on the status (a create's Saving), see sync/status-owner. */
  claimStatus: ClaimStatus;
  openNote: (id: string, heading?: number) => void;
  openFromFind: (id: string, heading?: number) => void;
  focusNote: string | null;
  focused: () => void;
  onLoaded: (note: NoteResponse) => void;
  findState: FindState;
  setFindState: (s: FindState) => void;
  /** Find's "Create note “q”": New with the query as title. */
  createFrom: (title: string) => void;
  /** New: a template chosen, on to its title step. */
  chooseTemplate: (kind: TemplateKind, title: string) => void;
  /** Back from the title step to the cards. */
  backToTemplates: (title: string) => void;
  /**
   * A note was just created: open it in Edit with the cursor in the body.
   * `replace` (from the New title step) replaces the title step's entry.
   */
  openCreated: (note: Created, replace: boolean) => void;
  /** The note to open in Edit once loaded (used once). */
  createdNote: string | null;
  createdOpened: () => void;
  /** "Open as note": the note the next note screen opens in Edit (used once). */
  openAsNote: (id: string) => void;
  editNote: string | null;
  editNoteTaken: () => void;
  /** The device clock (task 9.3). */
  clock: Clock;
  /** Shows a journal day; null is Today (batch 9). */
  openDay: (date: string | null) => void;
  /**
   * The New tab's journal shortcut: Today with the new-topic field open.
   * `prefill` (batch 11, "Add to today's journal instead"): text put in the
   * field when it is empty, else added at its end.
   */
  addToToday: (prefill?: string) => void;
  /** A note was deleted (delete-note): go back, drop its device copies, toast with Undo. */
  noteDeleted: (deleted: DeletedNote) => void;
  /** Today opens its new-topic field once (set by addToToday). */
  todayAdd: boolean;
  todayAddOpened: () => void;
  /** Today's composers, kept here so stepping between days (another route) keeps them. */
  todayDrafts: TodayDraftsState;
  /** The shell's sync state (batch 10). */
  sync: SyncState;
  /** Opens the conflict view or the Not synced detail for a status. */
  openStatus: (status: SyncStatus) => void;
  /** Keep <other side>: the note, then a 4-second Undo. */
  keepTheirs: (k: KeptTheirs) => void;
  /** Opens a conflict by route id (replacing the current entry). */
  openConflict: (routeId: string) => void;
  /** The writers' own status (the conflict view resets it after a resolution). */
  setActivity: (s: StatusUpdate) => void;
  /** The device's journal queue (batch 11), its state, and a flush (new entries, Retry). */
  queue: JournalQueue;
  queueState: QueueState;
  flushQueue: (from?: 'add') => Promise<FlushOutcome>;
  /** Retry everything owed: pull and push, then the queue. */
  retryAll: () => Promise<void>;
  /** The device's read caches (batch 11), for Settings. */
  cache: OfflineCache | null;
  /** `navigator.onLine`, kept current (Tasks' completion disables offline). */
  online: boolean;
  /** What Settings shows: the one page (1024px and above), the phone root or a sub-screen. */
  settingsView: SettingsView;
  /** The section of the one page the address names, or null. */
  settingsTarget: WideSection | null;
  /** The Settings view last shown, for focus on drill-in and Back; null once Settings is left. */
  settingsShown: RefObject<SettingsView | null>;
  openSettingsSection: (section: SettingsSection) => void;
  /** Saves the sidebar title to the server (the device's copy only when the app is not live). */
  saveSidebarTitle: (raw: string) => Promise<SaveTitleResult>;
  /** The shell's one toast host (batch 10), reused by Tasks' completion (tasks.md 5.2). */
  showToast: (t: ToastRequest) => void;
  /** The session's note and day previews (loading-continuity); undefined outside `createApp`. */
  previewMemory?: PreviewMemory<NoteResponse> | undefined;
}

const ScreensContext = createContext<Screens | null>(null);

function useScreens(): Screens {
  const screens = useContext(ScreensContext);
  if (!screens) throw new Error('screens rendered outside AppFrame');
  return screens;
}

/** The location the router last resolved, read as the hand-written hash routing read it. */
/** Reload into a new version waits while Today holds text not added yet (review round 1, PB). */
export const RELOAD_HELD_TEXT =
  'Reload waits: Today has text that is not added yet. Add it or clear it, then reload.';
/** Reload waits while a save or another write is out. */
export const RELOAD_HELD_WRITE = 'Reload waits for a save to finish. Try again in a moment.';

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
  const detail = useRouterState({ select: (s) => s.matches.at(-1)?.staticData.detail ?? null });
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
    if (detail !== null) return { route: null, noteId: null, detail };
    if (noteId !== null) {
      return heading !== undefined ? { route: null, noteId, heading } : { route: null, noteId };
    }
    if (area !== null) return { route: area, noteId: null };
    return legacy;
  }, [area, noteId, heading, legacy, detail]);
}

/** What an entry showed, recorded for the next screen's Back label (C25). */
interface Shown {
  at: AppLocation;
  /** A journal day other than today (`#/today/<date>`). */
  day: boolean;
}

/** The name of the screen Back returns to: an area, a journal day, a note's title or a detail. */
export function backLabel(prev: unknown, lookup: NoteLookup, inAppBack: boolean): string {
  // Back from the entry the app opened on goes to Today.
  if (!inAppBack) return SCREEN_TITLES.today;
  if (!prev || typeof prev !== 'object' || !('at' in prev)) return 'Back';
  const { at, day } = prev as Shown;
  if (at.noteId !== null) return lookup.byId(at.noteId)?.title || 'Note';
  if (at.detail === 'conflict') return 'Conflict';
  if (at.detail === 'not-synced') return 'Not synced';
  if (at.detail === 'queue') return 'Queued';
  if (at.route === 'today' && day) return 'Journal';
  return at.route ? SCREEN_TITLES[at.route] : 'Back';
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
  const {
    api: baseApi,
    clock = systemClock,
    live = false,
    queue: givenQueue,
    cache = null,
    previewMemory,
  } = useRouteContext({ from: '__root__' });
  // One queue per app (createApp makes it; a router made without one gets its own).
  const [queue] = useState(() => givenQueue ?? new JournalQueue(clock));
  const queryClient = useQueryClient();
  const navigate = useNavigate();
  const online = useOnline();
  const at = useAppLocation();
  // Settings: one page on wide screens; a root and sub-screens below (settings-reorg).
  const wideScreen = useWide();
  const sectionName = useRouterState({
    select: (s) => (s.matches.at(-1)?.params as { section?: string } | undefined)?.section,
  });
  const settingsView: SettingsView = wideScreen ? 'page' : (settingsSection(sectionName) ?? 'root');
  const settingsTarget = wideSection(sectionName);
  const settingsShown = useRef<SettingsView | null>(null);
  useEffect(() => {
    if (at.route !== 'settings') settingsShown.current = null;
  }, [at.route]);
  const openSettingsSection = useCallback(
    (to: SettingsSection) =>
      void navigate({
        to: '/settings/$section',
        params: { section: to },
        state: (prev) => ({ ...prev, orpFromSettings: true }),
      }),
    [navigate],
  );
  // A sub-screen's "‹ Settings": Back when its row opened it (the root is the
  // entry before); reached by its address, the root replaces it.
  const settingsBack = useMemo<ShellBack>(
    () => ({
      label: SCREEN_TITLES.settings,
      onBack: () => {
        if ((window.history.state as { orpFromSettings?: boolean } | null)?.orpFromSettings) {
          goBack();
        } else void navigate({ to: '/settings', replace: true, state: (prev) => prev });
      },
    }),
    [navigate],
  );
  const settingsSub = at.route === 'settings' && settingsView !== 'page' && settingsView !== 'root';
  // A journal day other than today (`/today/<date>`), for Back's name.
  const day = useRouterState({
    select: (s) => (s.resolvedLocation ?? s.location).pathname.startsWith('/today/'),
  });
  // What this entry shows, so the next screen's Back can name it (C25).
  useEffect(() => {
    rememberEntry({ at, day } satisfies Shown);
  }, [at, day]);
  // What the writers report (the editor's save flow, a create, a journal write).
  const [activity, setActivityState] = useState<SyncStatus>({ kind: 'saved' });
  // The one owner of that value: writers set it, a create claims it.
  const [owner] = useState(() => statusOwner(setActivityState, { kind: 'saved' }));
  const onStatus = owner.set;
  const claimStatus = owner.claim;

  // The shell's toast (batch 10): a failed push with Retry, Keep … with Undo.
  // `retry`: the action is Retry (the shell's Sync now), set at render.
  const [toast, setToast] = useState<{
    message: string;
    action?: { label: string; onAction: () => void };
    retry?: true;
    onDone?: () => void;
  } | null>(null);
  const showToast = useCallback((t: NonNullable<typeof toast>) => {
    setToast((prev) => {
      // A toast replaced before its time still finishes (a pending discard runs).
      prev?.onDone?.();
      return t;
    });
  }, []);
  const onPushFailed = useCallback(() => {
    showToast({ message: PUSH_FAILED, retry: true });
  }, [showToast]);
  // Every save goes through this api: a 202 (committed, push failed) shows the
  // error toast (sync-and-conflict "Error toast with retry"). Live sync only.
  const api = useMemo<NotesApi>(
    () => (live ? withPushToast(baseApi, onPushFailed) : baseApi),
    [baseApi, live, onPushFailed],
  );
  // A confirmed push with no save still owed (round 1, JD): a Not synced
  // left by a save flow no longer on screen is Saved again.
  const onPushConfirmed = useCallback(
    (owed: boolean) => {
      if (!owed) owner.set((s) => (s.kind === 'not-synced' ? { kind: 'saved' } : s));
    },
    [owner],
  );
  // The offline queue (batch 11): replayed on open, online and foreground.
  const queueState = useQueueState(queue);
  const flushQueue = useQueueFlush(queue, baseApi);
  // design decision 9 (task 4.2, offline-queue "Recover a refused entry"):
  // a toast once a refusal first appears. Simplified from "when the
  // composer has closed" (design 5): this frame has no reliable signal of
  // whether Today's composer instance that captured the entry is still
  // open, so the toast always fires once per newly refused id; the card's
  // own inline reason is unaffected either way.
  const seenRefused = useRef<Set<string>>(new Set());
  useEffect(() => {
    for (const e of queueState.entries) {
      if (!e.refused || seenRefused.current.has(e.id)) continue;
      seenRefused.current.add(e.id);
      showToast({ message: `Not added: ${e.refused.message}` });
    }
  }, [queueState.entries, showToast]);
  // design decision 9 (task 4.3, offline-queue "Waiting entries read as
  // sending when online"): the real per-state helper, not a hand count of
  // `.failure` alone — a refused entry is Not synced too, and the online
  // "Saving" reading must never flash "N queued" in the gap between two
  // sends (see `queueReport`'s own doc).
  const queueReportValue = useMemo(
    () => queueReport(queueState.entries, online),
    [queueState, online],
  );
  const sync = useSync({
    api: baseApi,
    live,
    activity,
    onPushFailed,
    onPushConfirmed,
    queue: queueReportValue,
  });
  const { syncNow } = sync;
  const retryAll = useCallback(async () => {
    await syncNow();
    await flushQueue();
  }, [syncNow, flushQueue]);
  const status = sync.status;
  // The sidebar title is the server's, shared by every device (app-shell
  // "Sidebar title setting"): read on open, back online and foreground (the
  // server's value wins; the device's copy served the first paint). A
  // non-live app (tests, stories) has no server to ask and keeps the copy.
  const saveTitle = useCallback(
    (raw: string) => saveSidebarTitle(live ? baseApi : {}, raw),
    [baseApi, live],
  );
  useEffect(() => {
    if (!live || !online) return;
    const ctl = new AbortController();
    void refreshSidebarTitle(baseApi, ctl.signal);
    const onVisible = () => {
      if (document.visibilityState === 'visible') void refreshSidebarTitle(baseApi);
    };
    document.addEventListener('visibilitychange', onVisible);
    return () => {
      ctl.abort();
      document.removeEventListener('visibilitychange', onVisible);
    };
  }, [baseApi, live, online]);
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
  const createFrom = useCallback(
    (title: string) => void navigate({ to: '/new', search: { title }, state: (prev) => prev }),
    [navigate],
  );
  const chooseTemplate = useCallback(
    (kind: TemplateKind, title: string) =>
      void navigate({
        to: '/new/$kind',
        params: { kind },
        search: title ? { title } : {},
        state: (prev) => prev,
      }),
    [navigate],
  );
  const backToTemplates = useCallback(
    (title: string) => {
      // The cards are the entry before (the usual way here): go back to it.
      // Opened directly on a title step: replace it with the cards.
      if (hasInAppBack()) goBack();
      else
        void navigate({
          to: '/new',
          search: title ? { title } : {},
          replace: true,
          state: (prev) => prev,
        });
    },
    [navigate],
  );
  // A note just created opens in Edit once loaded (used once).
  const [createdNote, setCreatedNote] = useState<string | null>(null);
  const openCreated = useCallback(
    (note: Created, replace: boolean) => {
      setCreatedNote(note.id);
      void navigate({
        to: '/note/$id',
        params: { id: note.id },
        search: {},
        replace,
        // Keep the entry's state (its in-app depth) when replacing.
        state: (prev) => prev,
      });
    },
    [navigate],
  );
  const createdOpened = useCallback(() => setCreatedNote(null), []);
  // The journal's "Open as note" asks for Edit; its link does the navigation.
  const [editNote, setEditNote] = useState<string | null>(null);
  const openAsNote = useCallback((id: string) => setEditNote(id), []);
  const editNoteTaken = useCallback(() => setEditNote(null), []);
  // Day stepping and the date picker replace the entry: Back leaves the
  // journal rather than walking back through every day looked at.
  const openDay = useCallback(
    (date: string | null) =>
      void (date === null
        ? navigate({ to: '/today', replace: true, state: (prev) => prev })
        : navigate({ to: '/today/$date', params: { date }, replace: true, state: (prev) => prev })),
    [navigate],
  );
  const [todayAdd, setTodayAdd] = useState(false);
  const todayDrafts = useState(NO_TODAY_DRAFTS);
  const setTodayDrafts = todayDrafts[1];
  // A new version's Reload never drops what this tab holds (review round 1, PB).
  const shownDrafts = todayDrafts[0];
  const heldDrafts = useRef(shownDrafts);
  useEffect(() => {
    heldDrafts.current = shownDrafts;
  }, [shownDrafts]);
  useEffect(
    () =>
      holdReload(() => {
        const d = heldDrafts.current;
        const text =
          d.topic.text.trim() !== '' ||
          Object.values(d.unders).some((u) => u.text.trim() !== '') ||
          Object.keys(d.sections ?? {}).length > 0;
        if (text) return RELOAD_HELD_TEXT;
        return anyWriteOut() ? RELOAD_HELD_WRITE : null;
      }),
    [],
  );
  const addToToday = useCallback(
    (prefill?: string) => {
      if (prefill) {
        // Batch 11, "Add to today's journal instead": the note's link in the
        // field. Never over a send in flight; text already there is kept.
        setTodayDrafts((d) => {
          const t = d.topic;
          if (t.sending !== null || t.text.includes(prefill)) return d;
          const text = t.text === '' ? `${prefill} ` : `${t.text.replace(/\s+$/u, '')} ${prefill} `;
          return {
            ...d,
            topic: {
              ...t,
              text,
              // The day is captured now (D12), as when typing starts.
              day: t.day ?? today(clock),
              gen: t.text === '' ? newDraftGen() : t.gen,
            },
          };
        });
      }
      setTodayAdd(true);
      void navigate({ to: '/today', state: (prev) => prev });
    },
    [navigate, setTodayDrafts, clock],
  );
  const todayAddOpened = useCallback(() => setTodayAdd(false), []);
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

  const openConflict = useCallback(
    (routeId: string) =>
      void navigate({
        to: '/conflict/$id',
        params: { id: routeId },
        replace: true,
        state: (prev) => prev,
      }),
    [navigate],
  );
  // The status opens what it names: the first conflict (this device's first),
  // or the Not synced detail.
  const openStatus = useCallback(
    (s: SyncStatus) => {
      if (s.kind === 'conflict') {
        const first = sync.device.conflicts[0];
        const routeId = first ? conflictRouteId(first) : sync.serverConflicts[0];
        if (routeId) {
          void navigate({ to: '/conflict/$id', params: { id: routeId }, state: (prev) => prev });
          return;
        }
      }
      if (s.kind === 'queued') {
        void navigate({ to: '/queue', state: (prev) => prev });
        return;
      }
      void navigate({ to: '/not-synced', state: (prev) => prev });
    },
    [navigate, sync.device.conflicts, sync.serverConflicts],
  );
  const { hideConflict, rescan } = sync;
  const keepTheirs = useCallback(
    (k: KeptTheirs) => {
      if (k.recordId) hideConflict(k.recordId, true);
      rescan();
      if (activity.kind === 'conflict') owner.set({ kind: 'saved' });
      void navigate({
        to: '/note/$id',
        params: { id: k.noteId },
        search: {},
        replace: true,
        state: (prev) => prev,
      });
      let settled = false;
      showToast({
        message: `Kept ${k.label}.`,
        action: {
          label: 'Undo',
          onAction: () => {
            if (settled) return;
            settled = true;
            // The exact draft shown again (mine, byte for byte: set aside,
            // round 2 MA), and the view again; never over a newer draft
            // written meanwhile, which stays beside it (round 1, JA).
            if (k.draft) {
              unhideDraft(k.noteId);
              restoreSetAside(defaultStorage(), k.draft);
            }
            if (k.recordId) hideConflict(k.recordId, false);
            rescan();
            setToast(null);
            void navigate({
              to: '/conflict/$id',
              params: { id: k.routeId },
              replace: true,
              state: (prev) => prev,
            });
          },
        },
        onDone: () => {
          if (settled) return;
          settled = true;
          // The window has passed: the hidden draft goes now, only if it is
          // still exactly the one kept (round 1, JA and JG).
          const dropDraft = () => {
            if (!k.draft) return;
            deleteDraftIf(defaultStorage(), k.draft);
            unhideDraft(k.noteId);
            rescan();
          };
          if (!k.recordId || !baseApi.discardConflict) {
            dropDraft();
            return;
          }
          const id = k.recordId;
          void baseApi.discardConflict(id, { path: k.path, theirsRev: k.theirsRev }).then((res) => {
            if (!res.ok) {
              // Refused (blocked, writes disabled, offline): the record and the
              // draft stay, and the conflict shows again (round 1, JE).
              if (k.draft) {
                unhideDraft(k.noteId);
                restoreSetAside(defaultStorage(), k.draft);
              }
              hideConflict(id, false);
              rescan();
              showToast({ message: res.message });
              return;
            }
            dropDraft();
            void queryClient
              .invalidateQueries({ queryKey: syncKeys.conflicts })
              .then(() => hideConflict(id, false));
          });
        },
      });
    },
    [activity.kind, baseApi, hideConflict, navigate, owner, queryClient, rescan, showToast],
  );

  // Delete note: the screen is gone with the note, so the shell (which lives on)
  // goes back, drops the device's copies of it and holds the toast and its Undo.
  const noteDeleted = useCallback(
    (d: DeletedNote) => {
      // Its draft and its cached text, so nothing of it is offered or searched again.
      deleteDraft(defaultStorage(), d.id);
      unhideDraft(d.id);
      void cache?.forgetNote(d.id, d.path);
      rescan();
      if (hasInAppBack()) goBack();
      else void navigate({ to: '/', replace: true, state: (prev) => prev });
      let settled = false;
      showToast({
        message: deletedMessage(d.title),
        action: {
          label: 'Undo',
          onAction: () => {
            if (settled) return;
            settled = true;
            setToast(null);
            void undoDelete(api, d).then((res) => {
              // The note is back (or nothing was): the index reads it again.
              void queryClient.invalidateQueries({ queryKey: queryKeys.index, exact: true });
              if (res.kind === 'resolved') showToast({ message: restoredMessage(d.title) });
              else if (res.kind === 'offline') showToast({ message: 'Undo needs a connection.' });
              else showToast({ message: res.message });
            });
          },
        },
        onDone: () => {
          settled = true;
        },
      });
    },
    [api, cache, navigate, queryClient, rescan, showToast],
  );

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
    claimStatus,
    openNote,
    openFromFind,
    focusNote,
    focused,
    onLoaded,
    findState,
    setFindState,
    createFrom,
    chooseTemplate,
    backToTemplates,
    openCreated,
    createdNote,
    createdOpened,
    openAsNote,
    editNote,
    editNoteTaken,
    clock,
    openDay,
    addToToday,
    noteDeleted,
    todayAdd,
    todayDrafts,
    todayAddOpened,
    sync,
    openStatus,
    keepTheirs,
    openConflict,
    setActivity: owner.set,
    queue,
    queueState,
    flushQueue,
    retryAll,
    cache,
    online,
    saveSidebarTitle: saveTitle,
    settingsView,
    settingsTarget,
    settingsShown,
    openSettingsSection,
    showToast,
    previewMemory,
  };
  const toastNode = toast ? (
    <Toast
      key={toast.message}
      message={toast.message}
      {...(toast.retry
        ? {
            action: {
              label: 'Retry',
              onAction: () => {
                // Closed at once; a push failing again shows a new toast.
                setToast((t) => (t === toast ? null : t));
                void retryAll();
              },
            },
          }
        : toast.action
          ? { action: toast.action }
          : {})}
      onDismiss={() => {
        toast.onDone?.();
        setToast((t) => (t === toast ? null : t));
      }}
    />
  ) : null;
  const updateReady = useUpdateReady();
  const [updateHeld, setUpdateHeld] = useState<string | null>(null);
  const blocked = sync.details?.blocked ? (
    <p
      role="note"
      data-banner="blocked"
      className="type-ui m-0 mb-4 rounded-md bg-sunken px-4 py-3 text-ink"
    >
      The server needs attention, so saving is paused. You can still read your notes.
    </p>
  ) : null;
  // A new deploy's worker is waiting (batch 11): Reload takes it.
  const update = updateReady ? (
    <div
      role="note"
      data-banner="update"
      className="type-ui m-0 mb-4 flex flex-wrap items-center justify-between gap-2 rounded-md bg-sunken px-4 py-2 text-ink"
    >
      <span>A new version of the app is ready.</span>
      <button
        type="button"
        onClick={() => setUpdateHeld(applyUpdate())}
        className="type-ui min-h-11 cursor-pointer border-0 bg-transparent px-2 text-accent"
      >
        Reload
      </button>
      {updateHeld && (
        <p role="alert" className="type-ui m-0 w-full text-status-error">
          {updateHeld}
        </p>
      )}
    </div>
  ) : null;
  const banner =
    blocked || update ? (
      <>
        {update}
        {blocked}
      </>
    ) : null;
  // Read on every render: the entry's depth moves with Back and Forward.
  const backName = backLabel(previousEntry(), lookup, hasInAppBack());
  const back = useMemo<ShellBack>(() => ({ label: backName, onBack: goBack }), [backName]);
  // The quick search (1024px and above) and its shortcuts (search spec, "Quick
  // search"; app-shell spec, "Search shortcut").
  const [quickOpen, setQuickOpen] = useState(false);
  const openQuickSearch = useCallback(() => setQuickOpen(true), []);
  const closeQuickSearch = useCallback(() => setQuickOpen(false), []);
  const quickFullText = useCallback(
    (query: string) =>
      void navigate({ to: '/find', search: { q: query, mode: 'text' }, state: (prev) => prev }),
    [navigate],
  );
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      const target = shortcutTarget(e, shortcutViewport());
      if (target === null) return;
      e.preventDefault();
      if (target === 'overlay') setQuickOpen(true);
      // 768 to 1023px: Find, its field focused (on Find already, focus it; else Find opens focused).
      else if (!focusFindField()) onNavigate('find');
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [onNavigate]);
  // The configurable shortcuts (app-shell spec, "Sidebar shortcut" and "Navigation
  // shortcuts"). Today and New note do what their sidebar links do.
  useEffect(
    () =>
      listenForShortcuts((id) => {
        if (id === 'sidebar') return toggleSidebar();
        const here = routerPath(window.location.hash);
        if (here === `/${id}` || (id === 'today' && here === '/')) return;
        // The screen goes: focus moves to the content, not to the page's body.
        moveFocus(document.getElementById('main'), { preventScroll: true });
        onNavigate(id);
      }),
    [onNavigate],
  );
  const shellExtras = {
    onOpenStatus: openStatus,
    onOpenSearch: openQuickSearch,
    ...(banner ? { banner } : {}),
    ...(toastNode ? { toast: toastNode } : {}),
  };

  return (
    <ScreensContext.Provider value={screens}>
      {at.noteId !== null || at.detail ? (
        <AppShell
          route={null}
          onNavigate={onNavigate}
          status={status}
          recent={recent}
          title={null}
          wide={at.noteId !== null}
          // A note draws its own back-link row (C25); a detail screen takes the shell's.
          ownRow={at.noteId !== null}
          // A note has no top bar on wide screens (C37); a detail screen keeps its Back.
          topBar={at.noteId === null}
          back={back}
          {...shellExtras}
        >
          <Outlet />
        </AppShell>
      ) : (
        <AppShell
          route={at.route}
          onNavigate={onNavigate}
          status={status}
          recent={recent}
          // Today, Tasks and a Settings sub-screen draw their own header row.
          ownRow={at.route === 'today' || at.route === 'tasks' || settingsSub}
          {...(settingsSub ? { back: settingsBack } : {})}
          {...shellExtras}
        >
          <Outlet />
        </AppShell>
      )}
      {quickOpen && (
        <Suspense fallback={null}>
          <QuickSearch
            onClose={closeQuickSearch}
            index={index}
            recent={recent}
            onOpenNote={openNote}
            onFullText={quickFullText}
            onCreate={createFrom}
          />
        </Suspense>
      )}
    </ScreensContext.Provider>
  );
}

/** Find, on the query, mode and chip the app kept. */
function FindArea() {
  const s = useScreens();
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
      onCreate={s.createFrom}
    />
  );
}

/**
 * Find at `#/find` or `#/find?q=<query>[&mode=text]` (search spec, "Quick
 * search"). A query in the address starts Find on it: it is taken into the
 * state the app keeps for Find and dropped from the address (the entry is
 * replaced), so Back and reload do not bring a stale query back over what was
 * typed since.
 */
export function FindRouteScreen({ q, mode }: { q: string | undefined; mode: 'text' | undefined }) {
  const { setFindState } = useScreens();
  const navigate = useNavigate();
  useEffect(() => {
    if (q === undefined) return;
    setFindState({ query: q, mode: mode ?? 'titles', filter: 'All' });
    void navigate({ to: '/find', search: {}, replace: true, state: (prev) => prev });
  }, [q, mode, setFindState, navigate]);
  // Find mounts once the query is in its state, so it starts on it.
  return q === undefined ? <FindArea /> : null;
}

/** A top-level area's screen. */
export function AreaScreen({ route }: { route: Route }) {
  const s = useScreens();
  switch (route) {
    case 'today':
      return <TodayArea date={null} />;
    case 'find':
      return <FindArea />;
    case 'new':
      // The router serves New through NewArea; one entry point either way.
      return <NewArea title="" />;
    case 'tasks':
      return (
        <TasksFrame
          api={s.api}
          clock={s.clock}
          onOpenTask={(noteId: string, ordinal: number) => s.openNote(noteId, ordinal)}
          online={s.online}
          readOnly={Boolean(s.sync.details?.blocked)}
          readOnlyMessage={s.sync.details?.blocked?.message ?? null}
          queueEntries={s.queueState.entries}
          showToast={s.showToast}
          openConflict={s.openConflict}
          onStatus={s.onStatus}
        />
      );
    case 'settings':
      return (
        <SettingsScreen
          status={s.status}
          details={s.sync.details}
          checking={s.sync.checking}
          failed={s.sync.failed}
          onSyncNow={async () => {
            const res = await s.sync.syncNow();
            await s.flushQueue();
            return res;
          }}
          syncing={s.sync.syncing}
          onOpenStatus={s.openStatus}
          queue={s.queue}
          queueState={s.queueState}
          cache={s.cache}
          online={s.online}
          onSaveSidebarTitle={s.saveSidebarTitle}
          view={s.settingsView}
          target={s.settingsTarget}
          shownRef={s.settingsShown}
          onOpenSection={s.openSettingsSection}
        />
      );
  }
}

/** Today, or a journal day (`#/today/<date>`). */
export function TodayArea({ date }: { date: string | null }) {
  const s = useScreens();
  return (
    <TodayScreen
      api={s.api}
      date={date}
      clock={s.clock}
      index={s.index}
      indexError={s.indexError}
      onRetryIndex={s.retryIndex}
      lookup={s.lookup}
      viewed={s.viewed}
      claimStatus={s.claimStatus}
      onOpen={s.openNote}
      onOpenAsNote={s.openAsNote}
      onDay={s.openDay}
      drafts={s.todayDrafts}
      addOnOpen={s.todayAdd}
      onAddOpened={s.todayAddOpened}
      onStatus={s.onStatus}
      showToast={s.showToast}
      queue={s.queue}
      queueState={s.queueState}
      previewMemory={s.previewMemory}
      // A failed head waits for Retry or a lifecycle trigger (review round 1, PH).
      onQueued={() => {
        if (!s.queue.snapshot().entries[0]?.failure) void s.flushQueue('add');
      }}
    />
  );
}

/** New (`#/new?title=`): the cards; the title travels on to the title step. */
export function NewArea({ title }: { title: string }) {
  const s = useScreens();
  return (
    <NewScreen
      onChoose={(kind) => s.chooseTemplate(kind, title)}
      onJournal={() => s.addToToday()}
    />
  );
}

/** New, title step (`#/new/<template>?title=`). */
export function NewTitleArea({ kind, title }: { kind: TemplateKind; title: string }) {
  const s = useScreens();
  return (
    <NewTitleScreen
      api={s.api}
      kind={kind}
      title={title}
      claimStatus={s.claimStatus}
      onCreated={(note) => s.openCreated(note, true)}
      onOpenExisting={(id) => s.openNote(id)}
      onBack={() => s.backToTemplates(title)}
    />
  );
}

/** The conflict view (`#/conflict/<id>`, batch 10). */
export function ConflictRouteScreen({ id }: { id: string }) {
  const s = useScreens();
  const navigate = useNavigate();
  return (
    <ConflictScreen
      api={s.api}
      id={id}
      now={s.clock}
      onResolved={(noteId) => {
        // No note to open (Accept deletion, round 1 JC): Home, in place of the view.
        if (noteId) s.openNote(noteId);
        else void navigate({ to: '/', replace: true });
      }}
      onConflictAgain={s.openConflict}
      onKeepTheirs={s.keepTheirs}
      onSettled={() => {
        s.setActivity({ kind: 'saved' });
        s.sync.rescan();
      }}
    />
  );
}

/** The Not synced detail (`#/not-synced`, batch 10). */
export function NotSyncedRouteScreen() {
  const s = useScreens();
  const titleOf = ({ file, noteId }: { file?: string; noteId?: string }) => {
    const node = s.index?.nodes.find(
      (n) => n.level === 0 && ((file && n.file === file) || (noteId && n.id === noteId)),
    );
    return node?.title || file || noteId || '';
  };
  return (
    <NotSyncedScreen
      details={s.sync.details}
      checking={s.sync.checking}
      failed={s.sync.failed}
      deviceDrafts={s.sync.device.notSynced}
      titleOf={titleOf}
      onRetry={async () => {
        const res = await s.sync.syncNow();
        await s.flushQueue();
        return res;
      }}
      syncing={s.sync.syncing}
      onOpenNote={s.openNote}
      queueFailed={s.queueState.entries.filter((e) => e.failure)}
      onOpenQueue={() => s.openStatus({ kind: 'queued', count: s.queueState.entries.length })}
    />
  );
}

/** The queued journal text on this device (`#/queue`, batch 11). */
export function QueueRouteScreen() {
  const s = useScreens();
  return (
    <QueueScreen
      state={s.queueState}
      queue={s.queue}
      online={s.online}
      onRetry={s.retryAll}
      onOpenDay={(date) => s.openDay(date)}
      onQueued={() => void s.flushQueue('add')}
    />
  );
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
      showToast={s.showToast}
      claimStatus={s.claimStatus}
      index={s.index}
      indexError={s.indexError}
      onRetryIndex={s.retryIndex}
      viewed={s.viewed}
      onFocused={s.focused}
      openInEdit={s.createdNote === id}
      onOpenedInEdit={s.createdOpened}
      editOnOpen={s.editNote === id}
      onEditOnOpenTaken={s.editNoteTaken}
      onCreated={(note) => s.openCreated(note, false)}
      pullHead={s.sync.details?.head ?? null}
      onAddToToday={(link) => s.addToToday(link)}
      onDeleted={s.noteDeleted}
      previewMemory={s.previewMemory}
    />
  );
}
