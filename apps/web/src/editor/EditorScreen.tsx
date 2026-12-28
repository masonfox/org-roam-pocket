import { outlineOf, parseOrgDocument } from '@org-roam-pocket/org';
import {
  Compartment,
  EditorSelection,
  EditorState,
  Transaction,
  type ChangeSet,
  type Text,
} from '@codemirror/state';
import { EditorView } from '@codemirror/view';
import {
  useCallback,
  useEffect,
  useId,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
  type ReactNode,
} from 'react';
import type { IndexSnapshot, NoteResponse, NotesApi } from '../api/client';
import { Button } from '../components/Button';
import type { Viewed } from '../read/recent';
import { relativeTime } from '../search/relative-time';
import type { StatusUpdate, SyncStatus } from '../sync/status';
import { Outline } from '../read/Sections';
import type { Draft } from './drafts';
import { REMOTE } from './id-lock';
import { EditorToolbar, editorBarPadding } from './EditorToolbar';
import type { CreateNoteHandler } from './create-note';
import { createEditorState } from './setup';
import { LINK_IN_ID_LINE, useEditorToolbar } from './useEditorToolbar';
import { useSaveFlow } from './useSaveFlow';

export { LINK_IN_ID_LINE };

export const CONFLICT_PLACEHOLDER =
  'This note changed elsewhere while you were editing. Your text is kept on this device. Open the conflict to choose which version to keep.';

/** The conflict view's address for a save flow's conflict (batch 10). */
export function conflictHref(noteId: string, conflictId: string | null): string {
  const routeId = conflictId && !conflictId.startsWith('local:') ? conflictId : `note:${noteId}`;
  return `#/conflict/${encodeURIComponent(routeId)}`;
}

const NO_VIEWED: readonly Viewed[] = [];

const editableExt = (on: boolean) => [EditorState.readOnly.of(!on), EditorView.editable.of(on)];

/** Renders the header with the editor's exit (a component, so `exit` stays an event handler). */
function HeaderSlot({
  render,
  exit,
}: {
  render: (exit: () => void, done: ReactNode) => ReactNode;
  exit: () => void;
}) {
  const done = (
    <Button variant="primary" onClick={exit}>
      Done
    </Button>
  );
  return <>{render(exit, done)}</>;
}

export interface EditorScreenProps {
  note: NoteResponse;
  api: NotesApi;
  /** Existing tags (index snapshot), suggested by the `:#:` prompt. */
  tags: readonly string[];
  /** A draft found when the note was opened: shown with Save and Discard. */
  restored?: Draft | null;
  /**
   * The note as a GET last served it (rev and text), which Discard goes back
   * to; null while it is not known (`note` then carries the editor's own text
   * from the last exit), and Discard is not offered. Defaults to `note`.
   */
  verified?: Pick<NoteResponse, 'rev' | 'text'> | null;
  /**
   * The note header above the editor: `exit` is what its Read/Edit toggle
   * calls for Read, `done` the Done button to place beside the toggle.
   */
  header: (exit: () => void, done: ReactNode) => ReactNode;
  /** The Linked from section (wide layout only). */
  backlinks: ReactNode;
  /**
   * Leaving the editor for Read (Done or the toggle) with the editor text.
   * `saved` settles once the save started on the way out has finished.
   */
  onExit: (text: string, saved: Promise<void>) => void;
  onStatus?: (status: StatusUpdate, message: string | null) => void;
  /** The index snapshot (link picker search); null while it loads. */
  index?: IndexSnapshot | null;
  /** The snapshot request failed (and none is loaded): the picker offers Retry. */
  indexError?: boolean;
  onRetryIndex?: () => void;
  /** Notes opened on this device, newest first (the picker's recent rows). */
  viewed?: readonly Viewed[];
  /** Note creation from the picker (batch 8); defaults to the batch 7 stub. */
  createNote?: CreateNoteHandler;
  /** Device-local now (yesterday's journal day); injectable for tests. */
  now?: () => Date;
  /** Just created (batch 8): put the cursor at the end of the body and focus the text. */
  cursorAtEnd?: boolean;
  /**
   * tasks.md 3.2: false while a host keeps this mounted hidden during its
   * own code wait. Defaults to true (every other caller mounts visibly).
   * Focus from `cursorAtEnd` is deferred until this becomes true, since a
   * hidden ancestor cannot take focus.
   */
  visible?: boolean;
}

/**
 * Edit mode (tasks 6.1 to 6.6): the raw org text in CodeMirror with the org
 * mode, ID lock, accessory bar (on-screen keyboard) or inline toolbar (wide),
 * drafts and the save flow. Loaded lazily, so the read view does not carry
 * CodeMirror.
 */
export default function EditorScreen({
  note,
  api,
  tags,
  restored = null,
  verified = note,
  header,
  backlinks,
  onExit,
  onStatus,
  index = null,
  indexError = false,
  onRetryIndex,
  viewed = NO_VIEWED,
  createNote,
  now = () => new Date(),
  cursorAtEnd = false,
  visible = true,
}: EditorScreenProps) {
  const host = useRef<HTMLDivElement>(null);
  const editable = useRef(new Compartment());
  const view = useRef<EditorView | null>(null);
  // A conflict draft gets the conflict placeholder only: no Save or Discard
  // (it stays read-only until the conflict view, batch 10).
  const [banner, setBanner] = useState<Draft | null>(
    restored && restored.conflictId === undefined ? restored : null,
  );
  const [liveText, setLiveText] = useState(restored?.text ?? note.text);

  // The editor's last document, kept past teardown: a save started on the way
  // out (unmount) finishes later and must keep (and send) this text, never the
  // text the editor opened with.
  const lastDoc = useRef<Text | string>(restored?.text ?? note.text);
  const getText = useCallback(
    () => view.current?.state.doc.toString() ?? lastDoc.current.toString(),
    [],
  );
  const applyRemote = useCallback((changes: ChangeSet, text: string) => {
    const v = view.current;
    if (!v) {
      // The editor is gone: the fold still becomes the text a draft keeps.
      lastDoc.current = text;
      return;
    }
    v.dispatch({
      changes,
      annotations: [REMOTE.of(true), Transaction.addToHistory.of(false)],
    });
  }, []);
  const flowStatus = useCallback(
    (status: SyncStatus, message: string | null) => {
      // Any save of this flow (a background leave too) sends the restored
      // draft: it is no longer offered, and Discard could revert it (V7).
      if (status.kind === 'saving') setBanner(null);
      onStatus?.(status, message);
    },
    [onStatus],
  );
  const flow = useSaveFlow({
    api,
    note: { id: note.id, file: note.file, rev: note.rev, text: note.text },
    getText,
    applyRemote,
    onStatus: flowStatus,
  });
  const flowRef = useRef(flow);
  useLayoutEffect(() => {
    flowRef.current = flow;
  });

  // The toolbar (action handler, link picker, tag prompt, bar or inline).
  const isReadOnly = useCallback(() => flowRef.current.current().readOnly, []);
  const toolbar = useEditorToolbar({
    view,
    isReadOnly,
    readOnly: flow.readOnly,
    conflict: flow.status.kind === 'conflict',
    noteId: note.id,
    file: note.file,
    tags,
    index,
    indexError,
    ...(onRetryIndex ? { onRetryIndex } : {}),
    viewed,
    ...(createNote ? { createNote } : {}),
    now,
  });
  const { openLink, mapTrigger, trackFocus } = toolbar;

  // The status as this editor opens; later changes are reported by the save
  // flow itself, also once the editor is gone (a save started by Back, C21).
  // An editor with nothing of its own to report (Saved) writes nothing, so
  // whatever else the shell shows stays (open items 21 and 24): a Conflict
  // or Not synced from another write is still true, a queued count is still
  // queued, another writer's Saving (a save started by Back, C21) ends with
  // that save's own result, and a running create keeps its claim.
  useEffect(() => {
    const now = flowRef.current.current();
    if (now.status.kind !== 'saved') onStatus?.(now.status, now.message);
  }, [onStatus]);

  // The restored draft is decided by the note screen (against the server's
  // text); the controller takes it as is.
  useEffect(() => {
    if (restored) flowRef.current.adoptDraft(restored);
    // Once per mount.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  // Mount CodeMirror once per note.
  useEffect(() => {
    if (!host.current) return;
    let outline: ReturnType<typeof setTimeout> | undefined;
    const v = new EditorView({
      parent: host.current,
      state: createEditorState(restored?.text ?? note.text, {
        onLink: (q, at) => openLink(q, at),
        onSave: () => {
          // A save trigger: the restored draft is being sent, no longer offered.
          setBanner(null);
          void flowRef.current.saveNow();
        },
        extra: editable.current.of(editableExt(!flowRef.current.readOnly)),
      }),
      dispatchTransactions(trs, ed) {
        ed.update(trs);
        if (!trs.some((t) => t.docChanged)) return;
        // Server text folded in while the picker is open moves the typed `[[`.
        mapTrigger(trs);
        lastDoc.current = ed.state.doc;
        // Server text folded in is not the user's edit: no draft, no idle timer.
        if (trs.some((t) => t.docChanged && !t.annotation(REMOTE))) {
          flowRef.current.onChange();
          setBanner(null);
        }
        clearTimeout(outline);
        outline = setTimeout(() => setLiveText(ed.state.doc.toString()), 300);
      },
    });
    view.current = v;
    const untrackFocus = trackFocus(v);
    if (cursorAtEnd) {
      // A new note (note-creation "Open after create"): the cursor in the
      // body. Focus is deferred below while a host keeps this hidden
      // (tasks.md 3.2: a hidden ancestor cannot take focus).
      v.dispatch({ selection: EditorSelection.cursor(v.state.doc.length), scrollIntoView: true });
      if (visible) v.focus();
    }
    return () => {
      clearTimeout(outline);
      untrackFocus();
      lastDoc.current = v.state.doc;
      view.current = null;
      v.destroy();
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [note.id]);

  // tasks.md 3.2: once a host that kept this hidden reveals it, give the new
  // note's cursor its deferred focus (the dispatch above already ran).
  useEffect(() => {
    if (!visible || !cursorAtEnd) return;
    const v = view.current;
    if (v && !v.hasFocus) v.focus();
  }, [visible, cursorAtEnd]);

  // After a conflict the editor refuses typing until the conflict view (batch 10).
  useEffect(() => {
    const v = view.current;
    if (!v) return;
    v.dispatch({ effects: editable.current.reconfigure(editableExt(!flow.readOnly)) });
  }, [flow.readOnly]);

  // Done and the toggle: save now; back to Read once saved (or kept as a
  // draft when it could not be sent), but stay on a conflict so it is seen.
  const exit = useCallback(() => {
    const flow = flowRef.current;
    setBanner(null);
    if (flow.current().status.kind === 'conflict') {
      onExit(getText(), Promise.resolve());
      return;
    }
    void flow.saveNow().then(() => {
      if (flow.current().status.kind !== 'conflict') onExit(getText(), Promise.resolve());
    });
  }, [getText, onExit]);

  const doc = useMemo(() => parseOrgDocument(liveText), [liveText]);
  const outline = outlineOf(doc);
  const jump = (anchor: string) => {
    const v = view.current;
    // A heading block's `from` is its 0-based line in the text.
    const h = outline.find((o) => o.anchor === anchor) as { from?: number } | undefined;
    if (!v || h?.from === undefined) return;
    const pos = v.state.doc.line(Math.min(h.from + 1, v.state.doc.lines)).from;
    v.dispatch({ selection: EditorSelection.cursor(pos), scrollIntoView: true });
    v.focus();
  };

  const conflict = flow.status.kind === 'conflict';
  const conflictId = useId();
  const screenRef = useRef<HTMLDivElement>(null);
  const conflictRegion = useRef<HTMLDivElement>(null);
  /** Whether the shown conflict already took focus (once per conflict). */
  const conflictSeen = useRef(false);
  /** The first conflict is the restored conflict draft's, not one that just happened. */
  const restoredConflict = useRef(restored?.conflictId !== undefined);
  // A conflict turns the editor read-only: focus its explanation and Back to
  // Read, once, and bring them into view (the status indicator already
  // announces "Conflict"; this region is not live). Runs after the sheets'
  // cleanup has closed them and handed focus back. Focus elsewhere on the page
  // (outside this screen) is left alone, and a conflict draft restored on
  // mount takes focus only when nothing has it (entering Edit keeps the toggle).
  useEffect(() => {
    if (!conflict) {
      conflictSeen.current = false;
      return;
    }
    if (conflictSeen.current) return;
    conflictSeen.current = true;
    const quiet = restoredConflict.current;
    restoredConflict.current = false;
    const region = conflictRegion.current;
    if (!region) return;
    const active = document.activeElement;
    const lost = !active || active === document.body || !active.isConnected;
    const inside = !lost && !quiet && screenRef.current?.contains(active) === true;
    if (!lost && !inside) return;
    region.focus({ preventScroll: true });
    region.scrollIntoView?.({ block: 'nearest' });
  }, [conflict]);

  return (
    <div
      ref={screenRef}
      data-note={note.type}
      data-editor-screen
      className="rail:grid rail:grid-cols-[minmax(0,1fr)_19rem] rail:items-start rail:gap-12"
    >
      <article className="min-w-0">
        <HeaderSlot render={header} exit={exit} />
        {flow.status.kind === 'not-synced' && flow.message && (
          <p role="status" className="type-ui m-0 mb-2 text-muted">
            {flow.message}
          </p>
        )}
        {/* Save and Discard never apply to a read-only (conflicted) flow: its
            draft stays until the conflict view (batch 10). */}
        {banner && !flow.readOnly && !conflict && (
          <div
            role="region"
            aria-label="Unsaved changes"
            className="mb-3 flex flex-wrap items-center gap-2 rounded-md border border-solid border-border bg-sunken px-3 py-2"
          >
            <p className="type-ui m-0 mr-auto text-ink">
              Unsaved changes from {relativeTime(new Date(banner.updatedAt), new Date())}
            </p>
            <Button
              onClick={() => {
                setBanner(null);
                void flowRef.current.saveNow();
              }}
            >
              Save
            </Button>
            {/* Discard goes back to the verified server note only: while that is
                not known (refresh pending or failed) it is not offered. */}
            {verified && (
              <Button
                variant="quiet"
                onClick={() => {
                  setBanner(null);
                  // The live state: a save may have just ended in a conflict.
                  const live = flowRef.current.current();
                  if (live.readOnly || live.conflictId !== null) return;
                  // Refused while a save is in flight: its text may be pushed.
                  if (!flowRef.current.discardDraft(verified)) return;
                  const v = view.current;
                  if (v) {
                    v.dispatch({
                      changes: { from: 0, to: v.state.doc.length, insert: verified.text },
                      annotations: [REMOTE.of(true), Transaction.addToHistory.of(false)],
                    });
                  }
                }}
              >
                Discard
              </Button>
            )}
          </div>
        )}
        {conflict && (
          <div
            ref={conflictRegion}
            role="region"
            tabIndex={-1}
            aria-labelledby={`${conflictId}-message`}
            aria-describedby={`${conflictId}-back`}
            className="flex flex-col items-center gap-3 rounded-lg bg-sunken px-6 py-8 text-center"
          >
            <p id={`${conflictId}-message`} className="type-body m-0 text-ink">
              {CONFLICT_PLACEHOLDER}
            </p>
            <div className="mt-1 flex flex-wrap justify-center gap-2">
              <a
                href={conflictHref(note.id, flow.conflictId)}
                className="inline-flex min-h-11 items-center rounded-md bg-accent px-4 type-ui text-on-accent no-underline"
              >
                Open the conflict
              </a>
              <Button
                id={`${conflictId}-back`}
                onClick={() => onExit(getText(), Promise.resolve())}
              >
                Back to Read
              </Button>
            </div>
          </div>
        )}
        <EditorToolbar toolbar={toolbar}>
          <div
            ref={host}
            data-editor
            // The text on the raised surface (C32): edge to edge below 1024px
            // under a hairline, a bordered card at 1024px and above.
            className="mr-[calc(-1*max(var(--space-5),env(safe-area-inset-right)))] ml-[calc(-1*max(var(--space-5),env(safe-area-inset-left)))] min-h-[50vh] border-0 border-t border-solid border-border bg-raised pr-[max(var(--space-5),env(safe-area-inset-right))] pl-[max(var(--space-5),env(safe-area-inset-left))] lg:mx-0 lg:rounded-lg lg:border lg:px-6"
            // Room to scroll the last line above the bar and the keyboard.
            style={editorBarPadding(toolbar)}
          />
        </EditorToolbar>
      </article>
      <aside
        aria-label="About this note"
        className="mt-10 hidden lg:block rail:sticky rail:top-8 rail:mt-0 rail:max-h-[calc(100dvh-4rem)] rail:overflow-y-auto rail:in-data-sidebar-collapsed:top-20 rail:in-data-sidebar-collapsed:max-h-[calc(100dvh-7rem)]"
      >
        {outline.length > 0 && <Outline headings={outline} onJump={jump} />}
        {backlinks}
      </aside>
    </div>
  );
}
