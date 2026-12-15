import { useCallback, useEffect, useMemo, useState } from 'react';
import { httpApi, type IndexSnapshot, type NoteResponse, type NotesApi } from './api/client';
import { Icon } from './components/icons';
import { buildLookup, noteHref, UNAVAILABLE_LOOKUP } from './read/lookup';
import { NoteScreen } from './read/NoteScreen';
import { readViewed, recentNotes, rememberViewed } from './read/recent';
import { FIND_START, FindScreen, type FindState } from './search/FindScreen';
import { AppShell } from './shell/AppShell';
import { MoreScreen } from './shell/screens/MoreScreen';
import { NewScreen } from './shell/screens/NewScreen';
import { TodayScreen } from './shell/screens/TodayScreen';
import { goBack, useHashRoute } from './shell/useHashRoute';
import type { SyncStatus } from './sync/status';

const DEFAULT_API = httpApi();

/** `attempt`: the request this result settled (an older one while a refetch is pending). */
type IndexLoad =
  | { state: 'loading' }
  | { state: 'ready'; index: IndexSnapshot; attempt: number }
  | { state: 'error'; attempt: number };

export function App({ api = DEFAULT_API }: { api?: NotesApi }) {
  const [location, navigate] = useHashRoute();
  // Driven by the editor's save flow (batch 6) until the sync state machine lands (batch 10).
  const [status, setStatus] = useState<SyncStatus>({ kind: 'saved' });
  const onStatus = useCallback((s: SyncStatus) => setStatus(s), []);
  const [indexLoad, setIndexLoad] = useState<IndexLoad>({ state: 'loading' });
  // Bumped to refetch the index (a note newer than the snapshot, or a failed load).
  const [indexAttempt, setIndexAttempt] = useState(0);
  const [viewed, setViewed] = useState(readViewed);
  // The latest note load (`n` counts loads) and the last load reconciled with the index.
  const [loaded, setLoaded] = useState<{ rev: string; n: number } | null>(null);
  const [reconciled, setReconciled] = useState(0);

  // Fetched alongside the note, not before it: a refetch keeps the previous
  // snapshot in place until the new one arrives.
  useEffect(() => {
    const ctl = new AbortController();
    api.getIndex(ctl.signal).then(
      (index) => {
        if (!ctl.signal.aborted) setIndexLoad({ state: 'ready', index, attempt: indexAttempt });
      },
      () => {
        if (!ctl.signal.aborted) setIndexLoad({ state: 'error', attempt: indexAttempt });
      },
    );
    return () => ctl.abort();
  }, [api, indexAttempt]);

  const index = indexLoad.state === 'ready' ? indexLoad.index : null;
  const indexPending = indexLoad.state === 'loading' || indexLoad.attempt !== indexAttempt;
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
  const openNote = useCallback((id: string, heading?: number) => {
    window.location.hash = noteHref(id, heading);
  }, []);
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
  const retryIndex = useCallback(() => {
    setIndexLoad({ state: 'loading' });
    setIndexAttempt((n) => n + 1);
  }, []);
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
    if (indexLoad.state === 'error' || index?.rev !== loaded.rev) setIndexAttempt((n) => n + 1);
  }

  const { route, noteId, heading } = location;
  if (noteId !== null) {
    return (
      <AppShell
        route={null}
        onNavigate={navigate}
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
        <NoteScreen
          key={noteId}
          id={noteId}
          {...(heading !== undefined ? { heading } : {})}
          api={api}
          lookup={lookup}
          onOpen={openNote}
          onLoaded={onLoaded}
          focusOnOpen={focusNote === noteId}
          tags={tags}
          onStatus={onStatus}
          index={index}
          indexError={indexLoad.state === 'error'}
          onRetryIndex={retryIndex}
          viewed={viewed}
          onFocused={focused}
        />
      </AppShell>
    );
  }
  return (
    <AppShell route={route} onNavigate={navigate} status={status} recent={recent}>
      {route === 'today' && <TodayScreen now={new Date()} recent={recent} onOpen={openNote} />}
      {route === 'find' && (
        <FindScreen
          api={api}
          index={index}
          indexError={indexLoad.state === 'error'}
          onRetryIndex={retryIndex}
          recent={recent}
          onOpen={openFromFind}
          initial={findState}
          onStateChange={setFindState}
        />
      )}
      {route === 'new' && <NewScreen />}
      {route === 'more' && <MoreScreen status={status} />}
    </AppShell>
  );
}
