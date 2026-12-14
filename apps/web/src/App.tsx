import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { httpApi, type IndexSnapshot, type NoteResponse, type NotesApi } from './api/client';
import { Icon } from './components/icons';
import { buildLookup, noteHref, UNAVAILABLE_LOOKUP } from './read/lookup';
import { NoteScreen } from './read/NoteScreen';
import { readViewed, recentNotes, rememberViewed } from './read/recent';
import { AppShell } from './shell/AppShell';
import { FindScreen } from './shell/screens/FindScreen';
import { MoreScreen } from './shell/screens/MoreScreen';
import { NewScreen } from './shell/screens/NewScreen';
import { TodayScreen } from './shell/screens/TodayScreen';
import { goBack, useHashRoute } from './shell/useHashRoute';
import type { SyncStatus } from './sync/status';

const DEFAULT_API = httpApi();

type IndexLoad =
  { state: 'loading' } | { state: 'ready'; index: IndexSnapshot } | { state: 'error' };

export function App({ api = DEFAULT_API }: { api?: NotesApi }) {
  const [location, navigate] = useHashRoute();
  // Static until the sync state machine lands (batch 10).
  const [status] = useState<SyncStatus>({ kind: 'saved' });
  const [indexLoad, setIndexLoad] = useState<IndexLoad>({ state: 'loading' });
  // Bumped to refetch the index (a note newer than the snapshot, or a failed load).
  const [indexAttempt, setIndexAttempt] = useState(0);
  const [viewed, setViewed] = useState(readViewed);
  const indexLoadRef = useRef(indexLoad);
  useEffect(() => {
    indexLoadRef.current = indexLoad;
  }, [indexLoad]);

  // Fetched alongside the note, not before it: a refetch keeps the previous
  // snapshot in place until the new one arrives.
  useEffect(() => {
    const ctl = new AbortController();
    api.getIndex(ctl.signal).then(
      (index) => {
        if (!ctl.signal.aborted) setIndexLoad({ state: 'ready', index });
      },
      () => {
        if (!ctl.signal.aborted) setIndexLoad({ state: 'error' });
      },
    );
    return () => ctl.abort();
  }, [api, indexAttempt]);

  const index = indexLoad.state === 'ready' ? indexLoad.index : null;
  // Until an index has loaded, links resolve to nothing but none is labelled missing.
  const lookup = useMemo(() => (index ? buildLookup(index) : UNAVAILABLE_LOOKUP), [index]);
  const recent = useMemo(() => recentNotes(index, viewed), [index, viewed]);
  const openNote = useCallback((id: string) => {
    window.location.hash = noteHref(id);
  }, []);
  const onLoaded = useCallback((note: NoteResponse) => {
    setViewed((v) => rememberViewed(note.id, v));
    // At most one index refetch per note load, so a server that keeps
    // disagreeing cannot cause a loop.
    const cur = indexLoadRef.current;
    if (cur.state === 'error' || (cur.state === 'ready' && cur.index.rev !== note.rev)) {
      setIndexAttempt((n) => n + 1);
    }
  }, []);

  const { route, noteId } = location;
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
          api={api}
          lookup={lookup}
          onOpen={openNote}
          onLoaded={onLoaded}
        />
      </AppShell>
    );
  }
  return (
    <AppShell route={route} onNavigate={navigate} status={status} recent={recent}>
      {route === 'today' && <TodayScreen now={new Date()} recent={recent} onOpen={openNote} />}
      {route === 'find' && <FindScreen recent={recent} onOpen={openNote} />}
      {route === 'new' && <NewScreen />}
      {route === 'more' && <MoreScreen status={status} />}
    </AppShell>
  );
}
