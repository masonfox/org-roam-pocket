import { useEffect, useId, useMemo, useRef, useState } from 'react';
import type { NoteType } from '@org-roam-pocket/org';
import type { MoveResult, NotesApi } from '../api/client';
import { Button } from '../components/Button';
import { Icon } from '../components/icons';
import { SearchField } from '../components/SearchField';
import { Sheet } from '../components/Sheet';
import {
  choices,
  fileIn,
  filterFolders,
  folderLabel,
  folderOf,
  leafOf,
  parentLabel,
  ROOT_FOLDER,
  typeIn,
  typeName,
} from './folders';

export const MOVE_FOLDERS_FAILED = 'Could not load the folders.';
export const MOVE_NEEDS_CONNECTION = 'Moving needs a connection.';
export const MOVE_NO_MATCH = 'No folder matches.';
export const MOVE_PICK_ANOTHER = 'Pick another folder.';
export const MOVE_LIST_REFRESHED = 'The list has been refreshed.';

/** What the sheet needs to know about the note it moves. */
export interface MovingNote {
  title: string;
  /** The file's path relative to the notes root. */
  file: string;
  tags: readonly string[];
  type: NoteType;
}

interface MoveSheetProps {
  open: boolean;
  note: MovingNote | null;
  api: NotesApi;
  onClose: () => void;
  /**
   * Sends the move into `folder` (the screen's write: status claim, one write
   * at a time). Null when nothing was sent. A moved or unchanged answer closes
   * the sheet from outside; anything else is shown here.
   */
  submit: (folder: string) => Promise<MoveResult | null>;
}

/**
 * "Move to…" (move-note, design variant B): a searchable list of folders, each
 * with its name large and its parent path under it; picking only selects, the
 * primary button names the destination. The server stays the authority on
 * every refusal and its words are shown as they come.
 */
export function MoveSheet({ open, note, api, onClose, submit }: MoveSheetProps) {
  return (
    <Sheet open={open && note !== null} onClose={onClose} title="Move to…" adaptive ownScroll>
      {open && note && <MoveBody note={note} api={api} onClose={onClose} submit={submit} />}
    </Sheet>
  );
}

type Listing =
  { state: 'loading' } | { state: 'error' } | { state: 'ready'; folders: readonly string[] };

function MoveBody({
  note,
  api,
  onClose,
  submit,
}: {
  note: MovingNote;
  api: NotesApi;
  onClose: () => void;
  submit: MoveSheetProps['submit'];
}) {
  const [listing, setListing] = useState<Listing>({ state: 'loading' });
  const [query, setQuery] = useState('');
  const [selected, setSelected] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [attempt, setAttempt] = useState(0);
  const alive = useRef(true);
  const listId = useId();
  const current = folderOf(note.file);

  useEffect(() => {
    alive.current = true;
    return () => {
      alive.current = false;
    };
  }, []);

  // The folder list: on open, on Retry, and after the server says a folder is gone.
  useEffect(() => {
    const ctl = new AbortController();
    const load = api.listFolders;
    if (!load) {
      // eslint-disable-next-line react-hooks/set-state-in-effect -- the API cannot list folders: show the error, not a spinner
      setListing({ state: 'error' });
      return;
    }
    load.call(api, ctl.signal).then(
      (res) => setListing({ state: 'ready', folders: choices(res.folders) }),
      () => {
        if (!ctl.signal.aborted) setListing({ state: 'error' });
      },
    );
    return () => ctl.abort();
  }, [api, attempt]);

  const shown = useMemo(
    () => (listing.state === 'ready' ? filterFolders(listing.folders, query) : []),
    [listing, query],
  );

  const retypes = selected !== null && typeIn(note.file, selected, note.tags) !== note.type;
  const top = selected === null ? '' : selected.split('/')[0];

  const send = async () => {
    if (selected === null || busy) return;
    setBusy(true);
    setError(null);
    const res = await submit(selected);
    if (!alive.current) return;
    setBusy(false);
    if (!res || res.kind === 'moved' || res.kind === 'unchanged') return;
    if (res.kind === 'offline') setError(MOVE_NEEDS_CONNECTION);
    else if (res.kind === 'uncertain') setError(res.message);
    else if (res.code === 'folder-not-found') {
      setError(`${res.message} ${MOVE_LIST_REFRESHED}`);
      setSelected(null);
      setAttempt((n) => n + 1);
    } else if (res.code === 'exists') setError(`${res.message} ${MOVE_PICK_ANOTHER}`);
    else setError(res.message);
  };

  const label = busy
    ? 'Moving…'
    : selected === null
      ? 'Choose a folder'
      : `Move to ${leafOf(selected)}`;

  return (
    <div className="flex min-h-0 flex-1 flex-col gap-3">
      <p data-move-subtitle className="type-ui m-0 text-muted">
        {note.title} · now in <b className="font-semibold text-ink">{folderLabel(current)}</b>
      </p>
      {/* Present from the first paint, so the sheet's opening focus lands on it while the list loads. */}
      {listing.state !== 'error' && (
        <SearchField
          value={query}
          onChange={setQuery}
          label="Search folders"
          placeholder="Search folders"
          sheetFocus
        />
      )}
      <div className="min-h-0 flex-1 overflow-y-auto">
        {listing.state === 'loading' && (
          <p role="status" className="type-ui m-0 py-3 text-muted">
            Loading folders…
          </p>
        )}
        {listing.state === 'error' && (
          <div className="py-3">
            <p role="alert" className="type-ui m-0 mb-2 text-ink">
              {MOVE_FOLDERS_FAILED}
            </p>
            <Button
              variant="secondary"
              data-autofocus
              onClick={() => {
                setListing({ state: 'loading' });
                setAttempt((n) => n + 1);
              }}
            >
              Retry
            </Button>
          </div>
        )}
        {listing.state === 'ready' &&
          (shown.length === 0 ? (
            <p role="status" className="type-ui m-0 py-3 text-muted">
              {MOVE_NO_MATCH}
            </p>
          ) : (
            <ul id={listId} aria-label="Folders" className="m-0 list-none p-0">
              {shown.map((folder) => {
                const isCurrent = folder === current;
                const isSelected = folder === selected;
                const parent = parentLabel(folder);
                return (
                  <li key={folder === ROOT_FOLDER ? '\0root' : folder}>
                    <button
                      type="button"
                      data-folder={folder}
                      aria-pressed={isSelected}
                      aria-disabled={isCurrent || busy ? true : undefined}
                      onClick={() => {
                        if (isCurrent || busy) return;
                        setSelected(folder);
                        setError(null);
                      }}
                      className={`flex min-h-13 w-full cursor-pointer items-center gap-3 rounded-md border border-solid bg-transparent px-2 py-2 text-left hover:bg-sunken focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-accent ${
                        isSelected ? 'border-accent bg-sunken' : 'border-transparent'
                      } ${isCurrent ? 'cursor-default text-muted' : 'text-ink'}`}
                    >
                      <Icon name="folder" size={20} className="shrink-0 text-muted" />
                      <span className="flex min-w-0 flex-1 flex-col">
                        <span className="type-ui font-semibold break-words">{leafOf(folder)}</span>
                        {/* Real spaces between the parts: the row's accessible name reads "q4 archive/2026". */}{' '}
                        {parent && (
                          <span
                            title={parent}
                            className="type-ui truncate text-muted"
                            style={{ direction: 'rtl', textAlign: 'left' }}
                          >
                            <bdi>{parent}</bdi>
                          </span>
                        )}
                      </span>
                      {isCurrent && (
                        <>
                          {' '}
                          <span className="type-label shrink-0 text-muted uppercase">Current</span>
                        </>
                      )}
                    </button>
                  </li>
                );
              })}
            </ul>
          ))}
      </div>
      <div className="flex shrink-0 flex-col gap-2">
        {retypes && selected !== null && (
          <p
            data-move-type-warning
            role="note"
            className="type-ui m-0 rounded-md border-0 border-l-4 border-solid border-status-queued bg-sunken px-3 py-2 text-ink"
          >
            Moving into <b>{top === '' ? 'the notes root' : top}</b> makes this a{' '}
            <b>{typeName(typeIn(note.file, selected, note.tags))}</b> in Pocket (its type follows
            the top-level folder). The file itself does not change.
          </p>
        )}
        {error && (
          <p
            data-move-error
            role="alert"
            className="type-ui m-0 rounded-md border-0 border-l-4 border-solid border-status-error bg-sunken px-3 py-2 text-ink"
          >
            {error}
          </p>
        )}
        {selected !== null && (
          <p className="type-ui m-0 text-muted break-all">
            To <b className="font-semibold text-ink">{fileIn(note.file, selected)}</b>
          </p>
        )}
        <Button
          variant="primary"
          size="large"
          block
          disabled={selected === null || busy}
          onClick={() => void send()}
        >
          {label}
        </Button>
        {/* While a move is out Cancel waits too: the move cannot be called back, only undone. */}
        <Button variant="secondary" size="large" block disabled={busy} onClick={onClose}>
          Cancel
        </Button>
      </div>
    </div>
  );
}
