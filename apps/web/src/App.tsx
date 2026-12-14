import { useCallback, useEffect, useMemo, useState } from 'react';
import { httpApi, type IndexSnapshot, type NoteResponse, type NotesApi } from './api/client';
import { Icon } from './components/icons';
import { buildLookup, EMPTY_LOOKUP, noteHref } from './read/lookup';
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
  const [viewed, setViewed] = useState(readViewed);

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
  }, [api]);

  const index = indexLoad.state === 'ready' ? indexLoad.index : null;
  const lookup = useMemo(() => (index ? buildLookup(index) : EMPTY_LOOKUP), [index]);
  const recent = useMemo(() => recentNotes(index, viewed), [index, viewed]);
  const openNote = useCallback((id: string) => {
    window.location.hash = noteHref(id);
  }, []);
  const onLoaded = useCallback((note: NoteResponse) => {
    setViewed((v) => rememberViewed(note.id, v));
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
        {indexLoad.state === 'loading' ? (
          <p role="status" className="type-ui text-muted">
            Loading note…
          </p>
        ) : (
          <NoteScreen
            key={noteId}
            id={noteId}
            api={api}
            lookup={lookup}
            onOpen={openNote}
            onLoaded={onLoaded}
          />
        )}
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
