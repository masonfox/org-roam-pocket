import {
  mocEntries,
  outlineOf,
  parseOrgDocument,
  type Block,
  type ListItem,
} from '@org-roam-pocket/org';
import {
  lazy,
  Suspense,
  useCallback,
  useEffect,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
  type ReactNode,
} from 'react';
import type { IndexSnapshot, NoteResponse, NotesApi } from '../api/client';
import { ApiError } from '../api/client';
import { useOnline } from '../api/useOnline';
import { Button } from '../components/Button';
import { EmptyState } from '../components/EmptyState';
import { ReadEditToggle, type NoteMode } from '../components/ReadEditToggle';
import { Toast } from '../components/Toast';
import type { CreateNoteHandler } from '../editor/create-note';
import { classifyDraft, defaultStorage, readDraft, type Draft } from '../editor/drafts';
import type { SyncStatus } from '../sync/status';
import type { NoteLookup } from './lookup';
import type { Viewed } from './recent';
import { MissingLinkSheet } from './MissingLinkSheet';
import { NoteHeader, parentOf } from './NoteHeader';
import { OrgBlock, OrgBlocks, OrgProvider } from './OrgView';
import { Backlinks, MocEntries, Outline } from './Sections';

/** CodeMirror and the editor load only when Edit is first chosen (decision record, bundle). */
const EditorScreen = lazy(() => import('../editor/EditorScreen'));

export const NOTE_NOT_FOUND = 'This note could not be found. It may be deleted or not synced yet.';

type Load =
  | { state: 'loading' }
  | { state: 'error'; notFound: boolean }
  | { state: 'ready'; note: NoteResponse };

interface NoteScreenProps {
  id: string;
  api: NotesApi;
  lookup: NoteLookup;
  onOpen: (id: string) => void;
  /** Called once the note has loaded (recent notes). */
  onLoaded?: (note: NoteResponse) => void;
  /**
   * Scroll to the file's heading with this 0-based ordinal once loaded
   * (`#/note/<id>?h=<n>`, a full-text snippet). Counts every heading of the
   * file in order, as the outline does.
   */
  heading?: number;
  /**
   * Opened from Find: once loaded, move focus to the heading scrolled to (or
   * the note itself when there is none), so keyboard and screen-reader focus
   * follows the view. Read when the screen mounts; `onFocused` reports it used.
   */
  focusOnOpen?: boolean;
  onFocused?: () => void;
  /** Existing tags (index snapshot), suggested by the editor's tag prompt. */
  tags?: readonly string[];
  /** The editor's save status (Saving, Saved, Not synced, Conflict). */
  onStatus?: (status: SyncStatus, message: string | null) => void;
  /** The index snapshot, searched by the editor's link picker (batch 7). */
  index?: IndexSnapshot | null;
  /** The snapshot request failed (and none is loaded): the link picker offers Retry. */
  indexError?: boolean;
  onRetryIndex?: () => void;
  /** Notes opened on this device, newest first (the link picker's recent rows). */
  viewed?: readonly Viewed[];
  /** Note creation from the link picker (batch 8; a stub until then). */
  createNote?: CreateNoteHandler;
}

const NO_TAGS: readonly string[] = [];

/**
 * The read view (tasks 4.1 to 4.4): header, rendered body, MOC entries,
 * backlinks, and on wide screens an outline column. Opens in Read mode, or in
 * Edit when this device holds an unsaved draft of the note. Read never changes
 * or sends back the note text; Edit (batch 6, lazy-loaded) saves through the
 * save flow.
 */
export function NoteScreen({
  id,
  api,
  lookup,
  onOpen,
  onLoaded,
  heading,
  focusOnOpen = false,
  onFocused,
  tags = NO_TAGS,
  onStatus,
  index = null,
  indexError = false,
  onRetryIndex,
  viewed,
  createNote,
}: NoteScreenProps) {
  const [load, setLoad] = useState<Load>({ state: 'loading' });
  const [attempt, setAttempt] = useState(0);
  const [mode, setMode] = useState<NoteMode>('read');
  const [missingTitle, setMissingTitle] = useState<string | null>(null);
  const [toast, setToast] = useState<string | null>(null);
  const [restored, setRestored] = useState<Draft | null>(null);
  /** The editor is mounted (set while rendering; see `editing` below). */
  const [editorOpen, setEditorOpen] = useState(false);
  const alive = useRef(true);
  useEffect(() => {
    alive.current = true;
    return () => {
      alive.current = false;
    };
  }, []);
  /**
   * The verified note: rev and text as a GET served them, kept apart from the
   * optimistic Read text (the editor's, shown after Done). Null while the
   * refresh after leaving the editor is pending or after it failed.
   */
  const [serverNote, setServerNote] = useState<NoteResponse | null>(null);
  const online = useOnline();
  const focusPending = useRef(focusOnOpen);
  const article = useRef<HTMLElement>(null);
  /**
   * A Read/Edit switch the user made (toggle, Done, Back to Read): once the new
   * mode's toggle is in place, the selected radio gets focus back if the
   * switch dropped it (the focused control was in the replaced subtree). The
   * Edit toggle mounts with the lazy editor, after the fallback.
   */
  const focusToggle = useRef(false);
  const toggleHost = useRef<HTMLDivElement | null>(null);
  const restoreToggleFocus = useCallback(() => {
    const host = toggleHost.current;
    if (!focusToggle.current || !host) return;
    focusToggle.current = false;
    const active = document.activeElement;
    if (active && active !== document.body && active.isConnected) return;
    host.querySelector<HTMLInputElement>('input[type="radio"]:checked')?.focus();
  }, []);
  const toggleRef = useCallback(
    (el: HTMLDivElement | null) => {
      toggleHost.current = el;
      restoreToggleFocus();
    },
    [restoreToggleFocus],
  );
  useLayoutEffect(restoreToggleFocus);

  useEffect(() => {
    // The screen is keyed by note id, so it starts in the loading state; Retry resets it.
    const ctl = new AbortController();
    api.getNote(id, ctl.signal).then(
      (note) => {
        if (ctl.signal.aborted) return;
        setServerNote(note);
        setLoad({ state: 'ready', note });
        // A draft of this note on this device opens in Edit, offered for saving.
        const storage = defaultStorage();
        const draft = storage ? classifyDraft(storage, note) : { kind: 'none' as const };
        if (draft.kind === 'restore') {
          setRestored(draft.draft);
          setMode('edit');
        }
        onLoaded?.(note);
      },
      (err: unknown) => {
        if (ctl.signal.aborted) return;
        setLoad({ state: 'error', notFound: err instanceof ApiError && err.status === 404 });
      },
    );
    return () => ctl.abort();
    // onLoaded is a notification only; reloading when it changes is not wanted.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [api, id, attempt]);

  const note = load.state === 'ready' ? load.note : null;

  // Back to Read with the editor's text; once the save on the way out settles,
  // reload the note quietly so Read and a later Edit start from the server's rev.
  const exitEditor = useCallback(
    (text: string, saved: Promise<void>) => {
      focusToggle.current = true;
      setRestored(null);
      setMode('read');
      setServerNote(null);
      setLoad((l) => (l.state === 'ready' ? { state: 'ready', note: { ...l.note, text } } : l));
      void saved
        .then(() => api.getNote(id))
        .then(
          (fresh) => {
            if (!alive.current) return;
            setServerNote(fresh);
            setLoad({ state: 'ready', note: fresh });
          },
          () => undefined,
        );
    },
    [api, id],
  );
  const doc = useMemo(() => (note ? parseOrgDocument(note.text) : null), [note]);

  // Every entry into Edit (not only the first load) offers the stored draft:
  // classified against the server's text, or, while that is unknown, restored
  // as stored (a conflict draft then reopens read-only, a refused one with Save).
  const changeMode = (next: NoteMode) => {
    if (next === 'edit' && note) {
      const storage = defaultStorage();
      const server = serverNote;
      if (!storage) setRestored(null);
      else if (server) {
        const found = classifyDraft(storage, server);
        setRestored(found.kind === 'restore' ? found.draft : null);
      } else setRestored(readDraft(storage, note.id));
    }
    focusToggle.current = true;
    setMode(next);
  };

  // `?h=<n>` opens the file at its nth heading; otherwise a heading node opens
  // its file scrolled to that heading.
  useEffect(() => {
    if (!note || !doc) return;
    let anchor: string | undefined;
    if (heading !== undefined) anchor = outlineOf(doc)[heading]?.anchor;
    else if (note.level > 0) {
      const h = doc.blocks.find((b) => b.t === 'heading' && b.id === note.id);
      if (h && h.t === 'heading') anchor = h.anchor;
    }
    const target = anchor === undefined ? null : document.getElementById(anchor);
    target?.scrollIntoView();
    if (!focusPending.current) return;
    focusPending.current = false;
    // The heading, or the note when there is none; the scroll above stays put.
    // A control the user focused while the note loaded (the shell's Back) keeps it.
    const active = document.activeElement;
    const moved = active !== null && active !== document.body;
    const el = moved ? null : (target ?? article.current);
    if (el) {
      if (!el.hasAttribute('tabindex')) el.setAttribute('tabindex', '-1');
      el.focus({ preventScroll: true });
    }
    onFocused?.();
  }, [note, doc, heading, onFocused]);

  if (load.state === 'loading') {
    return (
      <p role="status" className="type-ui text-muted">
        Loading note…
      </p>
    );
  }
  if (load.state === 'error' || !note || !doc) {
    return (
      <EmptyState
        message={
          load.state === 'error' && load.notFound ? NOTE_NOT_FOUND : 'Could not load this note.'
        }
        detail={online ? 'Check the connection and try again.' : 'You are offline.'}
        action={
          <Button
            onClick={() => {
              setLoad({ state: 'loading' });
              setAttempt((n) => n + 1);
            }}
          >
            Retry
          </Button>
        }
      />
    );
  }

  const fileNode = note.level === 0 ? note : (lookup.fileNode(note.file) ?? note);
  const title = (note.level === 0 && doc.title) || fileNode.title || doc.title;
  const outline = outlineOf(doc);
  const replace = new Map<Block, ReactNode>();
  // A map without a Notes heading shows its empty state after the body.
  let mocEmpty: ReactNode = null;
  if (fileNode.type === 'moc') {
    const moc = mocEntries(doc);
    if (moc.heading && moc.heading.t === 'heading') {
      replace.set(
        moc.heading,
        <MocEntries
          entries={moc.entries}
          lookup={lookup}
          anchor={moc.heading.anchor}
          onOpen={onOpen}
        />,
      );
      // Entry items move into the rows above. A list made only of entries is
      // dropped; a mixed list stays in place with just its other items (an
      // ordered list renumbers them), and an entry's nested content stays
      // where the entry was, so nothing else in the body is lost.
      for (const { list, entryItems } of moc.lists) {
        if (
          entryItems.length === list.items.length &&
          !list.items.some((it) => it.children.length > 0)
        ) {
          replace.set(list, null);
          continue;
        }
        const entries = new Set(entryItems);
        const parts: ReactNode[] = [];
        let rest: ListItem[] = [];
        let shown = 0;
        const flush = () => {
          if (rest.length > 0) {
            parts.push(
              <OrgBlock key={parts.length} b={{ ...list, items: rest }} start={shown + 1} />,
            );
            shown += rest.length;
          }
          rest = [];
        };
        list.items.forEach((it, n) => {
          if (!entries.has(n)) rest.push(it);
          else if (it.children.length > 0) {
            flush();
            parts.push(<OrgBlocks key={parts.length} blocks={it.children} />);
          }
        });
        flush();
        replace.set(list, parts.length > 0 ? <>{parts}</> : null);
      }
    } else {
      mocEmpty = <MocEntries entries={[]} lookup={lookup} anchor={null} onOpen={onOpen} />;
    }
  }
  const jump = (anchor: string) => document.getElementById(anchor)?.scrollIntoView();
  const header = (actions: ReactNode) => (
    <NoteHeader
      type={fileNode.type}
      title={title}
      aliases={fileNode.aliases}
      created={doc.created}
      parent={parentOf(doc.parent, lookup)}
      backlinkCount={note.backlinks.length}
      fileTags={doc.fileTags}
      actions={actions}
    />
  );
  // Entering Edit needs a connection (offline edits arrive with the queue,
  // batch 11), except to look at a draft this device already holds. Once the
  // editor is open it stays open through connectivity changes, so its text,
  // focus, status and retry-on-online survive a dropped connection.
  const editing = mode === 'edit' && (editorOpen || online || restored !== null);
  if (editing !== editorOpen) setEditorOpen(editing);

  return (
    <OrgProvider
      lookup={lookup}
      actions={{ onMissingRoam: setMissingTitle, onMissingId: () => setToast(NOTE_NOT_FOUND) }}
    >
      {editing ? (
        <Suspense
          fallback={
            <p role="status" className="type-ui text-muted">
              Loading editor…
            </p>
          }
        >
          <EditorScreen
            note={note}
            api={api}
            tags={tags}
            restored={restored}
            verified={serverNote}
            header={(exit, done) =>
              header(
                <div ref={toggleRef} className="flex items-center gap-2">
                  <ReadEditToggle
                    mode="edit"
                    onChange={(m) => (m === 'read' ? exit() : undefined)}
                  />
                  {done}
                </div>,
              )
            }
            backlinks={<Backlinks rows={note.backlinks} onOpen={onOpen} />}
            onExit={exitEditor}
            {...(onStatus ? { onStatus } : {})}
            index={index}
            indexError={indexError}
            {...(onRetryIndex ? { onRetryIndex } : {})}
            {...(viewed ? { viewed } : {})}
            {...(createNote ? { createNote } : {})}
          />
        </Suspense>
      ) : (
        <div
          data-note={note.type}
          className="lg:grid lg:grid-cols-[minmax(0,1fr)_15rem] lg:items-start lg:gap-10"
        >
          <article ref={article} className="min-w-0">
            {header(
              <div ref={toggleRef}>
                <ReadEditToggle mode={mode} onChange={changeMode} />
              </div>,
            )}
            {mode === 'read' ? (
              <div data-note-body className="type-body text-ink">
                <OrgBlocks blocks={doc.blocks} replace={replace} />
                {mocEmpty}
              </div>
            ) : (
              <EmptyState
                message="Editing needs a connection"
                detail="Adding to today's journal instead arrives in a later build."
                action={<Button onClick={() => changeMode('read')}>Back to Read</Button>}
              />
            )}
          </article>
          <aside
            aria-label="About this note"
            className="mt-10 lg:sticky lg:top-24 lg:mt-0 lg:max-h-[calc(100dvh-8rem)] lg:overflow-y-auto"
          >
            {outline.length > 0 && (
              <div className="hidden lg:block">
                <Outline headings={outline} onJump={jump} />
              </div>
            )}
            <Backlinks rows={note.backlinks} onOpen={onOpen} />
          </aside>
        </div>
      )}
      <MissingLinkSheet
        title={missingTitle}
        online={online}
        onClose={() => setMissingTitle(null)}
      />
      {toast && <Toast message={toast} onDismiss={() => setToast(null)} />}
    </OrgProvider>
  );
}
