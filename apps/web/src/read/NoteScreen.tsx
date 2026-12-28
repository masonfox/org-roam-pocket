import {
  dayOutline,
  headingHasOwnId,
  linkIdOf,
  MOC_TAG,
  mocEntries,
  orgIdLink,
  outlineOf,
  parseOrgDocument,
  roamLinkSites,
  type Block,
  type DayOutline,
  type Inline,
  type ListItem,
  type Section,
} from '@org-roam-pocket/org';
import {
  type HTMLAttributes,
  useCallback,
  useContext,
  useEffect,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
  type KeyboardEvent,
  type MutableRefObject,
  type ReactNode,
  type Ref,
} from 'react';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import type { IndexSnapshot, NoteResponse, NotesApi } from '../api/client';
import { ApiError } from '../api/client';
import { noteQuery, queryKeys } from '../api/queries';
import { useOnline } from '../api/useOnline';
import { Button } from '../components/Button';
import { DeleteSubtreeConfirm } from '../components/DeleteSubtreeConfirm';
import { EmptyState } from '../components/EmptyState';
import { RowAction, RowActions } from '../components/IconButton';
import { MoveBar } from '../components/MoveBar';
import { OverflowMenu } from '../components/OverflowMenu';
import { SectionActionsMenu } from '../components/SectionActionsMenu';
import { SectionMoveControls } from '../components/SectionMoveControls';
import { ReadEditToggle, type NoteMode } from '../components/ReadEditToggle';
import { Toast } from '../components/Toast';
import type { Created } from '../create/useCreateNote';
import { useCreateFromPicker } from '../create/useCreateFromPicker';
import type { CreateNoteHandler } from '../editor/create-note';
import type { EditorScreenProps } from '../editor/EditorScreen';
import { lazyWithRetry } from '../loading/lazyWithRetry';
import { FocusSentinel, claimFocusSentinel } from '../loading/focusSentinel';
import {
  classifyDraft,
  defaultStorage,
  draftWaits,
  onDraftsChanged,
  onlyAwaitedPush,
  readDraft,
  type Draft,
} from '../editor/drafts';
import { isSaving, NOTE_STILL_SAVING, useNoteSaving } from '../editor/pending-saves';
import { useSectionEdit, type DraftNotice } from '../journal/useSectionEdit';
import {
  useSectionActions,
  sectionActionsKeyDown,
  movePreview,
  movingPosition,
  OFFLINE_REASON,
} from '../journal/useSectionActions';
import type { ToastRequest } from '../tasks/completion';
import { deviceDrafts } from '../sync/model';
import type { StatusUpdate } from '../sync/status';
import type { ClaimStatus } from '../sync/status-owner';
import type { NoteLookup } from './lookup';
import type { Viewed } from './recent';
import { Placeholder, WaitStatus } from '../loading/Placeholder';
import { useWait } from '../loading/useWait';
import { MissingLinkSheet, type MissingRoamLink } from './MissingLinkSheet';
import { NoteHeader, parentOf } from './NoteHeader';
import { OrgBlock, OrgBlocks, OrgProvider, type SectionHooks } from './OrgView';
import { AddToMapAction, Backlinks, MocEntries, Outline, RailParent } from './Sections';
import { useMocLinking } from '../moc/useMocLinking';
import { deletedMessage, useDeleteNote, type DeletedNote } from './useDeleteNote';
import { moveWaitReason, useMoveNote } from '../move/useMoveNote';
import { NotCachedError } from '../offline/cache';
import { ScreenRow, ShellBackLink, ShellChromeContext, ShellStatus } from '../shell/chrome';
import { relativeTime } from '../search/relative-time';
import { noteViewKey, type PreviewMemory, type PreviewScroll } from '../api/preview-memory';
import { useLiveScroll, useRestoreScroll } from './scroll-restore';
import {
  CHECKING_FOR_CHANGES,
  CHECK_FAILED,
  noPreviewReason,
  type ListableDraftStorage,
  type NotePreview,
} from './preview-rules';

/** Updated by the open screen on every render (tasks.md 3.2): the one editor mount calls it. */
const editorReadyRef: { current: () => void } = { current: () => undefined };
/** Same, for a failed import (tasks.md 3.2 "failed code"): un-hides the mount's own Retry UI. */
const editorFailedRef: { current: () => void } = { current: () => undefined };
/** CodeMirror and the editor load only when Edit is first chosen (decision record, bundle). */
const EditorScreenRetry = lazyWithRetry<EditorScreenProps>(() => import('../editor/EditorScreen'), {
  message: 'Could not load the editor.',
  fallback: null,
  onReady: () => editorReadyRef.current(),
  onError: () => editorFailedRef.current(),
});

export const NOTE_NOT_FOUND = 'This note could not be found. It may be deleted or not synced yet.';
/**
 * The note was just created (201) but the server is restarting to take it
 * (503 restarting, or no answer meanwhile): review round 7, open item 28;
 * worded by Mason's batch 8 decision on Q92 (2026-12-16), shown with Retry.
 */
export const NOTE_CREATED_RECONNECTING = 'Note created. Reconnecting to the server…';
/** Any other read while the server restarts (Q92). */
export const SERVER_RESTARTING = 'The server is restarting. Try again in a moment.';
/** Offline, and this note is not on the device (offline-queue "Not yet cached"). */
export const NOT_CACHED = 'This note is not available offline.';
export const NOT_CACHED_DETAIL =
  'It was added after this device last synced, so it is not on this device yet. It opens once you are online.';
/** Offline (offline-queue "Edit disabled offline"). */
export const EDIT_OFFLINE = 'Editing needs a connection';
export const ADD_INSTEAD = "Add to today's journal instead";
/** Offline, a draft on this device waits, shown but not editable (review round 1, PE). */
export const DRAFT_WAITS_OFFLINE =
  'This note has unsaved changes on this device. They open for editing when you are online.';

// CHECKING_FOR_CHANGES, CHECK_FAILED: imported above from preview-rules.ts
// (shared with TodayScreen) and re-exported here for this module's own tests.
export { CHECKING_FOR_CHANGES, CHECK_FAILED };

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
  onStatus?: (status: StatusUpdate, message: string | null) => void;
  /** The shell's status, claimed by a create (picker, missing link) for its Saving. */
  claimStatus?: ClaimStatus;
  /** The index snapshot, searched by the editor's link picker (batch 7). */
  index?: IndexSnapshot | null;
  /** The snapshot request failed (and none is loaded): the link picker offers Retry. */
  indexError?: boolean;
  onRetryIndex?: () => void;
  /** Notes opened on this device, newest first (the link picker's recent rows). */
  viewed?: readonly Viewed[];
  /**
   * Note creation from the link picker; by default the template choice opens
   * in a sheet over the editor (batch 8). Injectable for tests.
   */
  createNote?: CreateNoteHandler;
  /** Just created (batch 8): open in Edit with the cursor in the body, once. */
  openInEdit?: boolean;
  onOpenedInEdit?: () => void;
  /**
   * The journal's "Open as note": open in Edit with the cursor at the end,
   * once, when there is a server copy to edit and no save of it is out.
   */
  editOnOpen?: boolean;
  onEditOnOpenTaken?: () => void;
  /** A note was created from the missing-link sheet: open it. */
  onCreated?: (note: Created) => void;
  /**
   * The server's HEAD after the last pull (batch 10): in Read, a newer one
   * than the note's reloads it (sync-and-conflict "Emacs edit appears").
   */
  pullHead?: string | null;
  /**
   * "Add to today's journal instead" (batch 11): Today's field opens with
   * the note's link, `[[id:<ID>][<title>]]`.
   */
  onAddToToday?: (link: string) => void;
  /**
   * The note was deleted (delete-note): the owner goes back, drops the
   * device's copies of it and shows "Deleted <title>" with Undo. Without one
   * the screen only says so.
   */
  onDeleted?: (deleted: DeletedNote) => void;
  /** The shell's one toast host, reused for the delete/undo toast (section-actions). */
  showToast?: (t: ToastRequest) => void;
  /**
   * The session's note previews (loading-continuity, design.md decision 1):
   * offered the server's answer on arrival, left with on unmount. Undefined
   * outside `createApp` (direct tests): no preview is ever shown then.
   */
  previewMemory?: PreviewMemory<NoteResponse> | undefined;
}

/**
 * Offline, the section controls wait: v1 has no offline queue for notes (only
 * the journal queues), so an edit or an add under a heading needs a connection.
 */
export const SECTION_OFFLINE =
  'Editing, adding under, moving or deleting a heading needs a connection. Nothing you type here is queued while you are offline.';

/** A draft of this note waits on this device, so the section controls wait. */
export const SECTION_NOTICE: Record<DraftNotice['kind'], string> = {
  elsewhere: 'This note has unsaved changes on this device.',
  conflict: 'This note has a conflicting change kept on this device.',
  unsaved: 'Your change is kept on this device but is not saved yet.',
};

/** Another view of the same file (a heading node's, or the file's) keeps a draft. */
export const OTHER_VIEW_NOTICE = {
  elsewhere: 'Another view of this note has unsaved changes on this device.',
  conflict: 'Another view of this note has a conflicting change kept on this device.',
};

interface OtherDraft {
  /** The note ID of the view that keeps it. */
  id: string;
  kind: keyof typeof OTHER_VIEW_NOTICE;
  /** Only its push is owed: that view has nothing to open. */
  pushOnly: boolean;
}

/** The draft of `note`'s file kept under another note ID, a conflict first. */
function otherViewDraft(note: { id: string; file: string; text: string }): OtherDraft | null {
  const others = deviceDrafts(defaultStorage() as Storage | null).filter(
    (d) => d.noteId !== note.id && d.file === note.file && draftWaits(d, note.text),
  );
  const d = others.find((o) => o.conflictId !== undefined) ?? others[0];
  if (!d) return null;
  return {
    id: d.noteId,
    kind: d.conflictId === undefined ? 'elsewhere' : 'conflict',
    pushOnly: onlyAwaitedPush(d),
  };
}

/** Said when a notice goes away with the focus in it and nothing of the note waits. */
export const WAIT_OVER = 'The change kept on this device is no longer waiting.';

/** A part of a wait notice. Removed with the focus in it, it says so, so the
 * screen can give the focus a new place.
 */
function HoldsFocus({
  as: Tag,
  left,
  ...props
}: {
  as: 'p' | 'span';
  left: MutableRefObject<boolean>;
} & HTMLAttributes<HTMLElement>) {
  const ref = useRef<HTMLElement>(null);
  useLayoutEffect(() => {
    const node = ref.current;
    // Runs before the node leaves the document, while it still has the focus.
    return () => {
      if (node?.contains(document.activeElement)) left.current = true;
    };
  }, [left]);
  return <Tag ref={ref as Ref<HTMLParagraphElement>} {...props} />;
}

const NO_TAGS: readonly string[] = [];
const NO_VIEWED: readonly Viewed[] = [];

/**
 * Guards the Read/Edit toggle across the tasks.md 3.2 swap (Read's copy of
 * the control to the editor's own, once its code is ready, and back):
 * focus in it at the moment it unmounts is handed to `pending`, so the
 * incoming copy's mount (via `toggleRef`/`restoreToggleFocus`) can claim it.
 */
function ToggleFocusGuard({
  pending,
  children,
}: {
  pending: MutableRefObject<boolean>;
  children: ReactNode;
}) {
  const ref = useRef<HTMLDivElement>(null);
  useLayoutEffect(() => () => {
    if (ref.current && document.activeElement && ref.current.contains(document.activeElement)) {
      pending.current = true;
    }
  });
  return (
    <div ref={ref} className="contents">
      {children}
    </div>
  );
}

type PendingControl = 'back' | 'status';
const PENDING_CONTROL: Record<PendingControl, string> = {
  back: '[data-back-link]',
  status: 'button[data-status]',
};

function isFocusLost(): boolean {
  const active = document.activeElement;
  return active === null || active === document.body;
}

/**
 * The phone row that stands in for the note's header row while the note loads
 * or fails to. Swapping rows unmounts the focused control, so the row records
 * which one had focus as it goes; a row that replaces it (loading and the
 * error state draw their own) gives that control focus again.
 */
function PendingRow({ focusedRef }: { focusedRef: MutableRefObject<PendingControl | null> }) {
  const row = useRef<HTMLDivElement>(null);
  useLayoutEffect(() => {
    const node = row.current;
    const kept = focusedRef.current;
    if (node && kept && isFocusLost()) {
      const el = node.querySelector<HTMLElement>(PENDING_CONTROL[kept]);
      if (el) {
        focusedRef.current = null;
        el.focus();
      }
    }
    return () => {
      const active = document.activeElement;
      if (!node || !active || !node.contains(active)) return;
      if (active.closest(PENDING_CONTROL.back)) focusedRef.current = 'back';
      else if (active.closest(PENDING_CONTROL.status)) focusedRef.current = 'status';
    };
  }, [focusedRef]);
  return (
    <div ref={row} className="contents">
      <ScreenRow className="mb-2 lg:hidden">
        <ShellBackLink />
        <ShellStatus />
      </ScreenRow>
    </div>
  );
}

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
  onOpen: openNote,
  onLoaded,
  heading,
  focusOnOpen = false,
  onFocused,
  tags = NO_TAGS,
  onStatus,
  claimStatus,
  index = null,
  indexError = false,
  onRetryIndex,
  viewed,
  createNote,
  openInEdit = false,
  onOpenedInEdit,
  editOnOpen = false,
  onEditOnOpenTaken,
  onCreated,
  pullHead = null,
  onAddToToday,
  onDeleted,
  showToast,
  previewMemory,
}: NoteScreenProps) {
  const queryClient = useQueryClient();
  // "Open as note" edits a fresh read, never the copy the day screen loaded.
  const [readAgain] = useState(editOnOpen);
  const noteLoad = useQuery({
    ...noteQuery(api, id),
    ...(readAgain ? { refetchOnMount: 'always' as const } : {}),
  });
  // Session preview (design.md decisions 1, 2 and 4; session-preview spec):
  // looked up once, before the first render, so a note with any reason to
  // skip its preview never flashes one. `id` is this screen's React key
  // (`NoteRouteScreen`), so a fresh mount is exactly a fresh note or a
  // return to this one.
  const previewKey = noteViewKey(id);
  const [previewBlocked] = useState(
    () =>
      noPreviewReason({
        noteId: id,
        file: lookup.byId(id)?.file ?? null,
        storage: defaultStorage() as ListableDraftStorage | null,
        saving: isSaving(id),
        openInEdit,
        editOnOpen,
      }) !== null,
  );
  const [sessionPreview, setSessionPreview] = useState<{
    note: NotePreview;
    scroll: PreviewScroll | null;
  } | null>(() => (previewMemory && !previewBlocked ? previewMemory.take(previewKey) : null));
  // The generation this screen's cold GET started under (design 3): the read is
  // offered to the memory only if no write's window overlapped it.
  const [previewStartGen] = useState(() => previewMemory?.currentGeneration() ?? 0);
  // tasks.md 7.1: continuous tracking (design 6), not a fresh read at
  // unmount; `leave` is the frozen last value, whatever runs after it.
  const liveScroll = useLiveScroll();
  useEffect(
    () => () => previewMemory?.leave(previewKey, liveScroll.current),
    // Left once, on unmount; `liveScroll` is a stable ref identity.
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [],
  );
  const [mode, setMode] = useState<NoteMode>('read');
  const [missing, setMissing] = useState<(MissingRoamLink & { text: string }) | null>(null);
  // Read once, when the screen mounts: a note just created opens in Edit.
  const [justCreated] = useState(openInEdit);
  const [cursorAtEnd, setCursorAtEnd] = useState(false);
  // Read once too; dropped when the note first arrives, whatever it decides.
  const [editAsked, setEditAsked] = useState(editOnOpen);
  // Taken at mount, so a load that fails and is left never carries it over.
  useEffect(() => {
    if (editOnOpen) onEditOnOpenTaken?.();
    // A notification only, once per screen.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);
  const [toast, setToast] = useState<string | null>(null);
  const [restored, setRestored] = useState<Draft | null>(null);
  /** The editor is mounted (set while rendering; see `editing` below). */
  const [editorOpen, setEditorOpen] = useState(false);
  // tasks.md 3.2: the editor's code, separate from `editorOpen` (which only
  // tracks "stay mounted through a connectivity drop"). Read (and a section's
  // own field) stay in place until this becomes true; reset whenever Edit is
  // left, so the next entry waits for its own "ready" again. Reset during
  // render (not in an effect), mirroring `editorOpen` itself below.
  const [codeReady, setCodeReady] = useState(false);
  const [codeFailed, setCodeFailed] = useState(false);
  const [codeForOpen, setCodeForOpen] = useState(false);
  if (editorOpen !== codeForOpen) {
    setCodeForOpen(editorOpen);
    if (!editorOpen) {
      if (codeReady) setCodeReady(false);
      if (codeFailed) setCodeFailed(false);
    }
  }
  const alive = useRef(true);
  useEffect(() => {
    alive.current = true;
    return () => {
      alive.current = false;
    };
  }, []);
  // The one editor mount (kept across the loading wait) reports through this
  // module ref rather than a prop EditorScreen does not take (tasks.md 3.2).
  // Placed with the other unconditional hooks, above every early return.
  useLayoutEffect(() => {
    editorReadyRef.current = () => {
      if (alive.current) setCodeReady(true);
    };
    editorFailedRef.current = () => {
      if (alive.current) setCodeFailed(true);
    };
  });
  /**
   * The verified note: rev and text as a GET served them, kept apart from the
   * optimistic Read text (the editor's, shown after Done). Null while the
   * refresh after leaving the editor is pending or after it failed.
   */
  const [serverNote, setServerNote] = useState<NoteResponse | null>(null);
  const online = useOnline();
  const fromPicker = useCreateFromPicker({ api, online, claimStatus });
  // The pencils and pluses on headings (T2): one field open at a time, saved
  // through the section field's own save flow (a manual Save, drafts, conflicts).
  const [unkeptDrafts, setUnkeptDrafts] = useState<Readonly<Record<string, Draft>>>({});
  const section = useSectionEdit({
    api,
    online,
    onStatus,
    unkeptDrafts,
    toolbar: { index, indexError, onRetryIndex, viewed, claimStatus },
    keep: (noteId, draft) =>
      setUnkeptDrafts((d) => {
        if (draft === null && !(noteId in d)) return d;
        const rest = Object.fromEntries(Object.entries(d).filter(([k]) => k !== noteId));
        return draft === null ? rest : { ...rest, [noteId]: draft };
      }),
  });
  const actions = useSectionActions({
    api,
    online,
    showToast: showToast ?? (() => undefined),
    onStatus,
    // A heading moved or deleted: read the verified copy again, or move, delete
    // and link refuse it as still saving.
    onWritten: () => reload(),
  });
  // A field holding text this device could not keep holds in-note navigation too.
  const onOpen = section.guarded(openNote);
  // The control that opened the field takes focus back when the field closes
  // (it unmounts with the focus inside it).
  const opener = useRef<string | null>(null);
  const fieldOpen = section.editing !== null;
  useLayoutEffect(() => {
    if (fieldOpen || opener.current === null) return;
    const label = opener.current;
    opener.current = null;
    if (!isFocusLost()) return;
    for (const b of document.querySelectorAll<HTMLButtonElement>('[data-note-body] button')) {
      if (b.getAttribute('aria-label') === label && !b.disabled) {
        b.focus({ preventScroll: true });
        return;
      }
    }
  }, [fieldOpen]);
  // Another note: the open field closes (its draft stays on this device).
  const [sectionsOf, setSectionsOf] = useState(id);
  if (sectionsOf !== id) {
    setSectionsOf(id);
    section.reset();
    actions.cancelMove();
  }
  const focusPending = useRef(focusOnOpen);
  const article = useRef<HTMLElement>(null);
  // Which control of the pending phone row had focus when it went away.
  const pendingFocus = useRef<PendingControl | null>(null);
  /**
   * A Read/Edit switch the user made (toggle, Done, Back to Read): once the new
   * mode's toggle is in place, the selected radio gets focus back if the
   * switch dropped it (the focused control was in the replaced subtree). The
   * Edit toggle mounts with the lazy editor, after the fallback.
   */
  const focusToggle = useRef(false);
  // Two hosts, not one shared ref: while the editor's code loads, both
  // Read's copy of the control and the editor's own (mounted hidden, so its
  // code can finish loading, tasks.md 3.2) exist at once, and a single ref
  // would have the second overwrite the first's tracked node. `showEditorRef`
  // mirrors `showEditor` (computed after the early returns below) so this
  // effect, declared before them, always knows which host is the real one.
  const readToggleHost = useRef<HTMLDivElement | null>(null);
  const editorToggleHost = useRef<HTMLDivElement | null>(null);
  const showEditorRef = useRef(false);
  const restoreToggleFocus = useCallback(() => {
    const host = showEditorRef.current ? editorToggleHost.current : readToggleHost.current;
    if (!focusToggle.current || !host) return;
    const active = document.activeElement;
    // Already correct (this render did not actually swap the toggle's host,
    // e.g. the mode flipped while Read's copy of the control is still the
    // one mounted, tasks.md 3.2): leave the flag set for the real swap, once
    // the editor's own copy replaces it.
    if (active && host.contains(active)) return;
    focusToggle.current = false;
    if (active && active !== document.body && active.isConnected) return;
    host.querySelector<HTMLInputElement>('input[type="radio"]:checked')?.focus();
  }, []);
  useLayoutEffect(restoreToggleFocus);

  // Each load of the note (the first, or after Retry): a draft of this note
  // on this device opens in Edit, offered for saving. Handled while rendering,
  // so the screen never shows Read first; the shell hears of it before paint.
  const [arrived, setArrived] = useState<NoteResponse | null>(null);
  // The copy already there is skipped until a read succeeds (a failed one shows
  // the error, not the copy) or the copy is gone (none, or Retry dropped it).
  const [fresh, setFresh] = useState(!readAgain);
  if (
    !fresh &&
    (noteLoad.data === undefined || (noteLoad.isFetchedAfterMount && !noteLoad.isError))
  )
    setFresh(true);
  const fetched = fresh ? noteLoad.data : undefined;
  if (fetched && !arrived) {
    setArrived(fetched);
    // The device's copy is shown, never verified: no editing base (PC).
    setServerNote(fetched.fromCache ? null : fetched);
    // Only a server GET's answer may become a preview (design 2); a device
    // copy is never offered (`PreviewMemory.offer` also refuses it itself).
    if (!fetched.fromCache) previewMemory?.offer(previewKey, fetched, previewStartGen);
    const storage = defaultStorage();
    // A save of this note still out (another screen's field or editor): its
    // draft is that save's until it settles, so it does not open here (GC).
    const saving = isSaving(fetched.id);
    if (saving && storage && readDraft(storage, fetched.id)) setToast(NOTE_STILL_SAVING);
    const draft = storage && !saving ? classifyDraft(storage, fetched) : { kind: 'none' as const };
    if (draft.kind === 'restore') {
      setRestored(draft.draft);
      setMode('edit');
    } else if (justCreated && !cursorAtEnd) {
      setMode('edit');
      setCursorAtEnd(true);
    } else if (editAsked) {
      if (saving) setToast(NOTE_STILL_SAVING);
      else if (online && !fetched.fromCache) {
        setMode('edit');
        setCursorAtEnd(true);
      }
    }
    if (editAsked) setEditAsked(false);
  } else if (fetched && arrived?.fromCache && !fetched.fromCache) {
    // Back online: the server's note replaces the device's copy as the verified one (PC).
    setArrived(fetched);
    setServerNote(fetched);
    previewMemory?.offer(previewKey, fetched, previewStartGen);
    // A draft equal to the device's copy was kept unclassified (round 2, QA):
    // the server's text decides now, as on a first load.
    const storage = defaultStorage();
    if (storage && !restored && mode === 'read' && !isSaving(fetched.id)) {
      const draft = classifyDraft(storage, fetched);
      if (draft.kind === 'restore') {
        setRestored(draft.draft);
        setMode('edit');
      }
    }
  } else if (!fetched && arrived) setArrived(null);
  const reported = useRef<NoteResponse | null>(null);
  useLayoutEffect(() => {
    if (!arrived || reported.current === arrived) return;
    reported.current = arrived;
    onLoaded?.(arrived);
    if (justCreated) onOpenedInEdit?.();
    // onLoaded is a notification only, once per load.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [arrived]);

  // The server says the note does not exist (design 5 "404"): the preview is
  // dropped, never shown as a stand-in for a note that is really gone.
  useEffect(() => {
    if (!sessionPreview) return;
    const err = noteLoad.error;
    if (err instanceof ApiError && err.status === 404) {
      previewMemory?.drop(previewKey);
      // eslint-disable-next-line react-hooks/set-state-in-effect -- the memory is outside React; this is the one place the 404 is known
      setSessionPreview(null);
    }
  }, [noteLoad.error, sessionPreview, previewMemory, previewKey]);

  // The cached note, or the editor's text after Done until the reload lands
  // (a failed reload leaves it, as a failed refetch never replaces the note).
  // While a section field is open, the text it opened on stays (`pinned`).
  const note = arrived ? (section.pinned(fetched) ?? null) : null;
  // The note the screen shows: the verified copy once it has arrived, else
  // the session preview while the server is asked again (design 4). Only
  // `displayNote` reaches the renderers; every write path below (section
  // edit, move, delete, link, draft classification, `onLoaded`) keeps using
  // `note` (verified) alone, and `NotePreview` has no `rev` to build a save on.
  const displayNote = note ?? sessionPreview?.note ?? null;

  // A pull moved the server's HEAD (batch 10): Read follows it, once per
  // head, without user action. Edit is left alone (its save flow folds
  // upstream changes in on its next save).
  const followed = useRef<string | null>(null);
  const { refetch } = noteLoad;
  // Back online while the device's copy shows: read the server's (PE).
  const shownFromCache = note?.fromCache;
  useEffect(() => {
    if (online && shownFromCache) void refetch();
  }, [online, shownFromCache, refetch]);
  useEffect(() => {
    if (mode !== 'read' || !pullHead || !note || note.rev === pullHead) return;
    if (followed.current === pullHead) return;
    followed.current = pullHead;
    void refetch();
  }, [mode, pullHead, note, refetch]);

  /**
   * One generation for every quiet reload of this note (an editor exit, a
   * link, an Undo): a reload applies only if it is the latest one started,
   * so an older answer arriving last never replaces a newer one (round 1, KF).
   * Each is a GET of its own, sent once `after` settles (never joined with an
   * earlier request, which could predate the write), and replaces the cached
   * note and the verified one together while this screen is open.
   */
  const reloads = useRef(0);
  const reload = useCallback(
    (after: Promise<unknown> = Promise.resolve()) => {
      const gen = ++reloads.current;
      void after
        .then(() => api.getNote(id))
        .then(
          (fresh) => {
            if (!alive.current || gen !== reloads.current) return;
            setServerNote(fresh);
            queryClient.setQueryData(queryKeys.note(id), fresh);
          },
          () => undefined,
        );
    },
    [api, id, queryClient],
  );

  // Back to Read with the editor's text; once the save on the way out settles,
  // reload the note quietly so Read and a later Edit start from the server's rev.
  const exitEditor = useCallback(
    (text: string, saved: Promise<void>) => {
      // The editor's save can settle after this screen closed (and the note
      // was opened again): nothing of this screen may reach that one.
      if (!alive.current) return;
      focusToggle.current = true;
      setRestored(null);
      // Only a new note keeps the cursor at the end for a later Edit.
      if (!justCreated) setCursorAtEnd(false);
      setMode('read');
      setServerNote(null);
      queryClient.setQueryData(queryKeys.note(id), (n) => (n ? { ...n, text } : n));
      reload(saved);
    },
    [id, justCreated, queryClient, reload],
  );
  // A field's Save changes the note: read the server's copy again, or move,
  // delete and link go on refusing it as still saving. Not when the field kept
  // its draft (conflict, not synced): that waits on this device.
  const hadField = useRef(false);
  useEffect(() => {
    if (hadField.current && !section.editing && !section.notice && mode === 'read') reload();
    hadField.current = section.editing !== null;
  }, [section.editing, section.notice, mode, reload]);
  const doc = useMemo(
    () => (displayNote ? parseOrgDocument(displayNote.text) : null),
    [displayNote],
  );
  // tasks.md 7.1: restored once content (preview or verified) is in the DOM,
  // in a layout effect; a heading link or Find's own focus (`heading`,
  // `focusOnOpen`) always wins, so the stored position is simply withheld.
  useRestoreScroll(
    heading === undefined && !focusOnOpen ? (sessionPreview?.scroll ?? null) : null,
    Boolean(doc),
  );
  const sections = useMemo<DayOutline | null>(
    () => (displayNote ? dayOutline(displayNote.text) : null),
    [displayNote],
  );
  const noteSaving = useNoteSaving(note?.id ?? null);
  // Move mode shows the moved order: the same text Done will save.
  const preview = useMemo(
    () => (actions.move && actions.move.noteId === note?.id ? movePreview(actions.move) : null),
    [actions.move, note?.id],
  );
  const shownDoc = useMemo(() => (preview ? parseOrgDocument(preview.text) : doc), [preview, doc]);
  const shownSections = useMemo(
    () => (preview ? dayOutline(preview.text) : sections),
    [preview, sections],
  );
  // A draft of this note that the note's own editor holds (left with Back to
  // Read, or kept by a failed Done) outranks the section controls: they wait
  // for it and say so (T6). Looked at after the editor has unmounted, so its
  // last write is in storage; a section field's own kept text is the hook's notice.
  const [editorDraft, setEditorDraft] = useState<DraftNotice | null>(null);
  const draftNoteId = note?.id ?? null;
  const draftText = note?.text;
  const draftFromCache = note?.fromCache;
  const sectionFieldOpen = section.editing !== null;
  useEffect(() => {
    let next: DraftNotice | null = null;
    if (mode === 'read' && draftNoteId !== null && !sectionFieldOpen && !noteSaving) {
      const found = classifyDraft(defaultStorage(), {
        id: draftNoteId,
        text: draftText ?? '',
        fromCache: draftFromCache,
      });
      if (found.kind === 'restore') {
        next = { kind: found.draft.conflictId === undefined ? 'elsewhere' : 'conflict' };
      }
    }
    // eslint-disable-next-line react-hooks/set-state-in-effect -- storage is outside React; read once the editor has unmounted
    setEditorDraft((was) => (was?.kind === next?.kind ? was : next));
  }, [mode, draftNoteId, draftText, draftFromCache, sectionFieldOpen, noteSaving]);
  // The wait ends when that draft leaves storage while the screen is open.
  useEffect(() => {
    if (draftNoteId === null) return;
    return onDraftsChanged(() => {
      if (readDraft(defaultStorage(), draftNoteId) === null) setEditorDraft(null);
    });
  }, [draftNoteId]);
  // Drafts are kept by the view's note ID, and the note's actions change the
  // file: a draft another view of it keeps makes them wait too.
  const [otherDraft, setOtherDraft] = useState<OtherDraft | null>(null);
  const draftFile = note?.file;
  useEffect(() => {
    const look = () => {
      const next =
        draftNoteId !== null && draftFile !== undefined
          ? otherViewDraft({ id: draftNoteId, file: draftFile, text: draftText ?? '' })
          : null;
      setOtherDraft((was) =>
        was?.id === next?.id && was?.kind === next?.kind && was?.pushOnly === next?.pushOnly
          ? was
          : next,
      );
    };
    look();
    return onDraftsChanged(look);
  }, [mode, draftNoteId, draftFile, draftText]);

  // The note's own writes (link, move, delete) share one wait: while this device
  // holds unsettled text of the note (a section field open, a kept section or
  // editor draft, another view's draft, a save out, the device's copy) or the
  // note is in conflict. A delete would orphan that draft; the server refuses
  // the rest.
  //
  // A session preview is shown but no verified copy has arrived yet (design
  // 5, "Preview is read-only"): every note-writing control waits the same way,
  // saying so, until the check settles. `previewActive` covers both the
  // ordinary wait (`checking`) and a failed check that left the preview on
  // screen (`checkFailed`, design 5 "Any other failure").
  const previewActive = note === null && sessionPreview !== null;
  const checkFailed = previewActive && noteLoad.status === 'error';
  const checking = previewActive && !checkFailed;
  // Defect fix (loading-feedback spec "Timing of a wait"): a fast answer
  // must never show a dimmed control or "Checking for changes…" text.
  // Controls keep their normal look for the first 200 ms of the check
  // (design 4), even though they already refuse a tap the whole time
  // (`canOpen`/the `onClick` guards below, unaffected by this).
  const showChecking = useWait(previewActive, `${previewKey}:check`) !== 'quiet';
  const moveWait = checking
    ? CHECKING_FOR_CHANGES
    : checkFailed
      ? CHECK_FAILED
      : moveWaitReason({
          draft:
            otherDraft?.kind === 'conflict'
              ? 'conflict'
              : (editorDraft?.kind ?? otherDraft?.kind ?? null),
          sectionNotice: section.notice !== null,
          fieldOpen: sectionFieldOpen,
          saving: noteSaving,
          fromCache: !!note?.fromCache,
        });
  // The kept text's wait ended (its draft was pushed or discarded): read the
  // server's copy again, as the screen's own may be from before that save.
  // Another view's push changed the same file, so its draft counts too.
  const keptWait = section.notice !== null || editorDraft !== null || otherDraft !== null;
  const hadKeptWait = useRef(false);
  useEffect(() => {
    if (hadKeptWait.current && !keptWait && mode === 'read' && !sectionFieldOpen && !noteSaving)
      reload();
    hadKeptWait.current = keptWait;
  }, [keptWait, mode, sectionFieldOpen, noteSaving, reload]);
  // A wait notice (or its button) can go from a change in storage, not from
  // anything done here. If it had the focus, the focus goes to the notice that
  // took its place, else to the note's title; focus elsewhere is never taken.
  const noticeFocusLeft = useRef(false);
  const waitOver = useRef<HTMLParagraphElement>(null);
  useLayoutEffect(() => {
    const region = waitOver.current;
    if (region && keptWait) region.textContent = '';
    const left = noticeFocusLeft.current;
    noticeFocusLeft.current = false;
    if (!left || !isFocusLost()) return;
    const target = article.current?.querySelector<HTMLElement>(
      keptWait ? '[data-section-notice]' : '[data-note-header] h1',
    );
    if (!target) return;
    target.setAttribute('tabindex', '-1');
    target.focus({ preventScroll: true });
    if (region && moveWait === null) region.textContent = WAIT_OVER;
  });
  // Batch 12: link this note to a MOC, or a note to this map. Linking acts on
  // the file (a heading node's file); shown from `displayNote` (so the item
  // appears, waiting, during a session preview too), sent only from the
  // server's copy (`serverRev`, below, stays null until `note` is verified).
  const linkFile = displayNote
    ? displayNote.level === 0
      ? displayNote
      : (lookup.fileNode(displayNote.file) ?? null)
    : null;
  const mocLinking = useMocLinking({
    api,
    note: linkFile
      ? {
          id: linkFile.id,
          title: linkFile.title,
          isMap: linkFile.tags.includes(MOC_TAG) || linkFile.id === index?.root,
        }
      : null,
    screenId: id,
    parentId: doc ? (parentOf(doc.parent, lookup)?.id ?? null) : null,
    serverRev: note && serverNote && serverNote.text === note.text ? serverNote.rev : null,
    index,
    indexError,
    ...(onRetryIndex ? { onRetryIndex } : {}),
    viewed: viewed ?? NO_VIEWED,
    online,
    waitReason: moveWait,
    claimStatus,
    onOpen,
    reload,
  });
  // Move to… (move-note): the file note's menu item and sheet.
  const moving = useMoveNote({
    api,
    note: linkFile
      ? {
          id: linkFile.id,
          title: linkFile.title,
          file: linkFile.file,
          tags: linkFile.tags,
          type: linkFile.type,
        }
      : null,
    isRoot: linkFile !== null && linkFile.id === index?.root,
    online,
    serverRev: note && serverNote && serverNote.text === note.text ? serverNote.rev : null,
    waitReason: moveWait,
    claimStatus,
    reload,
  });
  // Linking and moving usually wait for the same reason: it is said once.
  const menuNotes = [...new Set([mocLinking.menuNote, moving.menuNote])].filter(
    (n): n is string => !!n,
  );
  const menuNote =
    menuNotes.length > 1
      ? menuNotes.map((n) => n.replace(/\.$/u, '')).join('. ') + '.'
      : (menuNotes[0] ?? null);

  // Delete note (delete-note): the last item of the same menu, for the file
  // (a heading node's file), from the server's copy only. The root note has none;
  // until the index says which note is the root, none either.
  const deleting = useDeleteNote({
    api,
    note: linkFile ? { id: linkFile.id, title: linkFile.title, file: linkFile.file } : null,
    isRoot: index === null || linkFile?.id === index.root,
    text: note?.text ?? '',
    serverRev: note && serverNote && serverNote.text === note.text ? serverNote.rev : null,
    linkCount: note?.level === 0 ? note.backlinks.length : null,
    online,
    waitReason: moveWait,
    claimStatus,
    onDeleted: (d) => (onDeleted ? onDeleted(d) : setToast(deletedMessage(d.title))),
    reload,
  });

  // Every entry into Edit (not only the first load) offers the stored draft:
  // classified against the server's text, or, while that is unknown, restored
  // as stored (a conflict draft then reopens read-only, a refused one with Save).
  const changeMode = (next: NoteMode) => {
    // A session preview is on screen but the check has not settled (design 5,
    // "Edit tapped too early"): nothing opens, and the control says why.
    if (next === 'edit' && (checking || checkFailed)) {
      setToast(checking ? CHECKING_FOR_CHANGES : CHECK_FAILED);
      return;
    }
    // A field holding text this device could not keep: shown, not closed (as Today holds a day).
    if (section.held) {
      section.showHeld();
      return;
    }
    // One owner per note while a save is out, from any screen (round 2, GC).
    if (next === 'edit' && note && isSaving(note.id)) {
      setToast(NOTE_STILL_SAVING);
      return;
    }
    if (next === 'edit' && note) {
      const storage = defaultStorage();
      const server = serverNote;
      if (!storage) setRestored(null);
      else if (server) {
        const found = classifyDraft(storage, server);
        setRestored(found.kind === 'restore' ? found.draft : null);
      } else setRestored(readDraft(storage, note.id));
    }
    // The open section field closes; what it holds stays as a draft on this device.
    if (next === 'edit') {
      section.reset();
      actions.cancelMove();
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
    // The pending row's Back or status had focus as it gave way to the note's
    // header row: its twin there takes focus (focus that is elsewhere stays).
    const kept = pendingFocus.current;
    pendingFocus.current = null;
    if (kept && isFocusLost()) {
      // preventScroll: focusing the header row must not undo the heading scroll above.
      document
        .querySelector<HTMLElement>(`[data-note-row] ${PENDING_CONTROL[kept]}`)
        ?.focus({ preventScroll: true });
    }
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

  // Below 1024px the note's header row carries Back and the status (C25), so
  // the shell draws no row of its own: until the header is there (loading, an
  // error) this row stands in for it. Outside the shell there is none.
  const inShell = useContext(ShellChromeContext) !== null;
  const phoneRow = inShell ? <PendingRow focusedRef={pendingFocus} /> : null;
  // The reset drops any old copy, so what arrives next is a new read; shared
  // by the cold error state below and the "Could not check for changes."
  // status beside the toggle (design 5, "Any other failure").
  // Claimed right before the check-failed Retry button unmounts (its
  // success removes it): otherwise focus falls to <body> (loading-feedback).
  const checkFailedSentinel = useRef<HTMLSpanElement>(null);
  const retry = () => {
    claimFocusSentinel(checkFailedSentinel);
    void queryClient.resetQueries({ queryKey: queryKeys.note(id), exact: true });
    setFresh(true);
  };
  // Cold load (tasks.md 3.1, design 9): one wait clock, under the real
  // header (`phoneRow`, unchanged across this swap so focus on Back or the
  // status survives it). Nothing before 200 ms, a note-shaped placeholder,
  // then "Loading note…" once at 2 s. A session preview takes this place
  // instead (design 4, "Preview on return"): the first frame shows the text.
  const coldLoading = !note && sessionPreview === null && noteLoad.status !== 'error';
  const wait = useWait(coldLoading, `note:${id}`);
  if (coldLoading) {
    return (
      <>
        {phoneRow}
        {wait !== 'quiet' && <Placeholder variant="note" />}
        <WaitStatus show={wait === 'status'} text="Loading note…" />
      </>
    );
  }
  if (!displayNote || !doc) {
    const err = noteLoad.error;
    const restarting = err instanceof ApiError && err.status === 503 && err.code === 'restarting';
    // Just created: anything but a 404 is the server restarting (or its
    // proxy meanwhile), never an editor on missing text.
    const reconnecting =
      justCreated && !(err instanceof ApiError && err.status >= 400 && err.status < 500);
    // Just created, the batch 8 sentence wins: the note exists, the server is coming back.
    if (err instanceof NotCachedError && !reconnecting) {
      return (
        <>
          {phoneRow}
          <EmptyState
            heading
            message={NOT_CACHED}
            detail={NOT_CACHED_DETAIL}
            action={<Button onClick={retry}>Retry</Button>}
          />
        </>
      );
    }
    return (
      <>
        {phoneRow}
        <EmptyState
          heading
          message={
            reconnecting
              ? NOTE_CREATED_RECONNECTING
              : restarting
                ? SERVER_RESTARTING
                : err instanceof ApiError && err.status === 404
                  ? NOTE_NOT_FOUND
                  : 'Could not load this note.'
          }
          {...(reconnecting || restarting
            ? {}
            : { detail: online ? 'Check the connection and try again.' : 'You are offline.' })}
          action={<Button onClick={retry}>Retry</Button>}
        />
      </>
    );
  }

  const fileNode =
    displayNote.level === 0 ? displayNote : (lookup.fileNode(displayNote.file) ?? displayNote);
  const title = (displayNote.level === 0 && doc.title) || fileNode.title || doc.title;
  const outline = outlineOf(shownDoc ?? doc);
  // Every heading's pencil and plus (T2). Never on the device's copy, never
  // offline, never while another field is open, a save is out or a draft of the
  // note waits on this device; the preamble and the file's ID drawer have none.
  // Never while only a session preview is shown either (`note` null): design
  // 5 "Preview is read-only", held until the verified copy has arrived.
  const canOpen =
    note !== null &&
    online &&
    !note.fromCache &&
    section.editing === null &&
    section.notice === null &&
    editorDraft === null &&
    !noteSaving;
  // Defect fix: when the only reason the controls wait is the check itself,
  // they keep their enabled look for 200 ms (`showChecking`); any other
  // reason (offline, a kept draft, a save out) dims them at once, as before.
  const visualDisabled = !canOpen && (!previewActive || showChecking);
  // Why the controls wait: the hook's notice (a section's kept text), else the editor's draft.
  const waitingNotice = section.notice ?? editorDraft;
  const byLine = new Map((shownSections?.heads ?? []).map((h) => [h.lineNo, h]));
  const moveReason = checking
    ? CHECKING_FOR_CHANGES
    : checkFailed
      ? CHECK_FAILED
      : !online
        ? OFFLINE_REASON
        : undefined;
  const move = note && actions.move?.noteId === note.id ? actions.move : null;
  const heads = shownSections?.heads ?? [];
  const movingIx = move ? move.current.ordinal : -1;
  const movingHead = heads[movingIx];
  // The moving heading's whole subtree (itself and every descendant,
  // Section actions "Move mode": the subtree is highlighted while it moves).
  const highlightEnd = (() => {
    if (!movingHead) return -1;
    for (let i = movingIx + 1; i < heads.length; i++) {
      if ((heads[i] as { level: number }).level <= movingHead.level) return i;
    }
    return heads.length;
  })();
  const inMovingSubtree = (ordinal: number) =>
    movingHead != null && ordinal >= movingHead.ordinal && ordinal < highlightEnd;
  /** The ghost actions on heading block `b` (null: not a heading of this text). */
  const controls = (b: { from: number }): ReactNode => {
    const h = byLine.get(b.from);
    if (!h || !shownSections || mode !== 'read' || !displayNote) return null;
    const name = shownSections.names[h.ordinal] ?? h.line;
    if (move) {
      if (movingHead && h.ordinal === movingHead.ordinal) {
        return (
          <SectionMoveControls
            name={name}
            pos={move.busy ? null : movingPosition(move)}
            focusDir={move.focusDir}
            steps={move.steps}
            onStep={(dir) => note && actions.step(note, move.current, name, dir)}
            onDone={() => void actions.doneMove()}
            onCancel={actions.userCancelMove}
          />
        );
      }
      return (
        <RowActions dimmed>
          <RowAction icon="edit" aria-label={`Edit “${name}”`} disabled />
          <RowAction icon="ellipsis" aria-label={`More actions for “${name}”`} disabled />
        </RowActions>
      );
    }
    const pos = actions.siblingsOf(displayNote.text, { ordinal: h.ordinal, line: h.line });
    const parentName = pos?.parent
      ? (shownSections.names[pos.parent.ordinal] ?? pos.parent.line.replace(/^\*+\s*/u, ''))
      : null;
    const moveWhy =
      moveReason ??
      (pos?.count === 1
        ? parentName
          ? `Only heading under “${parentName}”`
          : 'Only top-level heading'
        : undefined);
    let subtopicCount = 0;
    for (let i = h.ordinal + 1; i < heads.length; i++) {
      if ((heads[i] as { lineNo: number }).lineNo >= h.endLine) break;
      subtopicCount++;
    }
    return (
      <RowActions
        dimmed={visualDisabled}
        onKeyDown={(e: KeyboardEvent<HTMLSpanElement>) => {
          if (!canOpen) {
            if (checking || checkFailed) setToast(checking ? CHECKING_FOR_CHANGES : CHECK_FAILED);
            return;
          }
          sectionActionsKeyDown(e, {
            inMove: false,
            onStep: (dir) =>
              note && actions.step(note, { ordinal: h.ordinal, line: h.line }, name, dir),
            onDone: () => undefined,
            onCancel: () => undefined,
          });
        }}
      >
        <RowAction
          icon="edit"
          aria-label={`Edit “${name}”`}
          disabled={visualDisabled}
          onClick={() => {
            if (!note) {
              setToast(checking ? CHECKING_FOR_CHANGES : CHECK_FAILED);
              return;
            }
            opener.current = `Edit “${name}”`;
            section.open(note, shownSections.sections[h.ordinal] as Section, name);
          }}
        />
        <SectionActionsMenu
          name={name}
          subtopicCount={subtopicCount}
          ownNote={headingHasOwnId(displayNote.text, { ordinal: h.ordinal, line: h.line }) === true}
          disabled={visualDisabled}
          actions={[
            {
              kind: 'add',
              label: 'Add under',
              onSelect: () => {
                if (!note) {
                  setToast(checking ? CHECKING_FOR_CHANGES : CHECK_FAILED);
                  return;
                }
                opener.current = `More actions for “${name}”`;
                section.openUnder(note, h, name);
              },
              disabled: visualDisabled,
            },
            {
              kind: 'move',
              label: 'Move',
              onSelect: () =>
                note && actions.start(note, { ordinal: h.ordinal, line: h.line }, name),
              disabled: visualDisabled || !!moveWhy,
              ...(moveWhy ? { why: moveWhy } : {}),
            },
            {
              kind: 'delete',
              label: `Delete${subtopicCount > 0 ? ` with ${subtopicCount} subtopic${subtopicCount === 1 ? '' : 's'}` : ''}`,
              onSelect: () => {
                if (!note) return;
                void actions.requestDelete(note, { ordinal: h.ordinal, line: h.line }, name);
              },
              disabled: visualDisabled,
              ...(moveReason ? { why: moveReason } : {}),
              destructive: true,
            },
          ]}
        />
      </RowActions>
    );
  };
  const sectionHooks: SectionHooks | undefined = shownSections
    ? {
        sectionKey: (b) => {
          const h = byLine.get(b.from);
          return (h && preview?.keyOf(h.ordinal)) ?? `${b.from}`;
        },
        sectionData: (b) => {
          const h = byLine.get(b.from);
          if (!h) return {};
          const base = { 'data-section': h.ordinal };
          return move && inMovingSubtree(h.ordinal)
            ? { ...base, 'data-move-highlight': 'true' }
            : base;
        },
        headingEnd: controls,
        replaceOwn: (b) => {
          const h = byLine.get(b.from);
          return h ? section.editor(shownSections.sections[h.ordinal] as Section) : null;
        },
        sectionEnd: (b) => {
          const h = byLine.get(b.from);
          return h ? section.underEditor(h) : null;
        },
      }
    : undefined;
  // An open field whose heading is not in this text (the note changed under
  // it) keeps its text, after the body.
  const fieldPlaced =
    section.editing === null ||
    (sections?.heads.some(
      (h) =>
        h.ordinal === section.editing?.target.ordinal && h.line === section.editing.target.line,
    ) ??
      false);
  const replace = new Map<Block, ReactNode>();
  // A map without a Notes heading shows its empty state after the body.
  let mocEmpty: ReactNode = null;
  if (fileNode.type === 'moc') {
    const moc = mocEntries(shownDoc ?? doc);
    if (moc.heading && moc.heading.t === 'heading') {
      replace.set(
        moc.heading,
        <MocEntries
          entries={moc.entries}
          lookup={lookup}
          anchor={moc.heading.anchor}
          onOpen={onOpen}
          onAdd={mocLinking.addToMap}
          addWhy={mocLinking.addWhy}
          tools={controls(moc.heading)}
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
      mocEmpty = (
        <MocEntries
          entries={[]}
          lookup={lookup}
          anchor={null}
          onOpen={onOpen}
          onAdd={mocLinking.addToMap}
          addWhy={mocLinking.addWhy}
        />
      );
    }
  } else if (mocLinking.addToMap) {
    // A parent that is no map by type (the root note outside maps/, untagged)
    // still takes entries: the action alone, after the body (round 1, KG).
    mocEmpty = <AddToMapAction onAdd={mocLinking.addToMap} why={mocLinking.addWhy} />;
  }
  const jump = (anchor: string) => document.getElementById(anchor)?.scrollIntoView();
  // The tapped missing roam link, by its place among the links the body renders.
  const openMissing = (title: string, link: Extract<Inline, { t: 'link' }>) => {
    const ordinal = roamLinkSites(doc).findIndex((site) => site.link === link);
    if (ordinal < 0) return;
    // "Create from a missing link" rewrites the source note, so it waits too
    // (design 4): nothing opens while the check is pending or has failed.
    if (!note) {
      setToast(checking ? CHECKING_FOR_CHANGES : CHECK_FAILED);
      return;
    }
    setMissing({ title, raw: link.raw, ordinal, text: note.text });
  };
  // In Edit only the row and a muted title stay (C32): `editing`.
  const header = (actions: ReactNode, menu?: ReactNode, editing = false) => (
    <NoteHeader
      editing={editing}
      type={fileNode.type}
      title={title}
      aliases={fileNode.aliases}
      created={doc.created}
      parent={parentOf(doc.parent, lookup)}
      backlinkCount={displayNote.backlinks.length}
      fileTags={doc.fileTags}
      actions={actions}
      menu={menu}
    />
  );
  // Entering Edit needs a connection and the server's note (offline edits
  // arrive with the queue, batch 11); a draft this device holds waits, shown
  // but not editable (review round 1, PE). Once the editor is open it stays
  // open through connectivity changes, so its text, focus, status and
  // retry-on-online survive a dropped connection (it starts no write offline).
  // Never from a session preview alone (`note` null): design 5, held until verified.
  const editing = mode === 'edit' && note !== null && (editorOpen || (online && !note.fromCache));
  if (editing !== editorOpen) setEditorOpen(editing);
  const showEditor = editing && codeReady;
  // Read during render (not in an effect): this value is needed by
  // restoreToggleFocus's layout effect, declared earlier in this component
  // (so it always runs with the latest render's value, not one behind);
  // wrapping this in its own effect was tried and breaks hook consistency
  // across some of this component's conditional branches (regression-tested).
  // eslint-disable-next-line react-hooks/refs -- see comment above
  showEditorRef.current = showEditor;
  // Failed code (tasks.md 3.2): un-hide the mount so its own Retry UI shows,
  // instead of leaving it stuck behind `hidden` forever; Read steps aside
  // for it, same as it does once the editor is actually ready.
  const editorFailed = editing && codeFailed && !codeReady;
  const revealEditorArea = showEditor || editorFailed;

  return (
    <OrgProvider
      lookup={lookup}
      actions={{
        onMissingRoam: openMissing,
        // Offline, a link to a note this device has not got yet (batch 11).
        onMissingId: () => setToast(online ? NOTE_NOT_FOUND : `${NOT_CACHED} ${NOT_CACHED_DETAIL}`),
      }}
    >
      <div className="@container/note">
        {editing && note && (
          <div hidden={!revealEditorArea}>
            <EditorScreenRetry
              note={note}
              api={api}
              tags={tags}
              restored={restored}
              verified={serverNote}
              header={(exit, done) =>
                header(
                  <ToggleFocusGuard pending={focusToggle}>
                    <div ref={editorToggleHost} className="flex items-center gap-2">
                      <ReadEditToggle
                        mode="edit"
                        onChange={(m) => (m === 'read' ? exit() : undefined)}
                      />
                      {done}
                    </div>
                  </ToggleFocusGuard>,
                  undefined,
                  true,
                )
              }
              backlinks={<Backlinks rows={note.backlinks} onOpen={onOpen} />}
              onExit={exitEditor}
              {...(onStatus ? { onStatus } : {})}
              index={index}
              indexError={indexError}
              {...(onRetryIndex ? { onRetryIndex } : {})}
              {...(viewed ? { viewed } : {})}
              createNote={createNote ?? fromPicker.createNote}
              cursorAtEnd={cursorAtEnd}
              visible={showEditor}
            />
          </div>
        )}
        {!revealEditorArea && (
          <div
            data-note={displayNote.type}
            className="rail:grid rail:grid-cols-[minmax(0,1fr)_19rem] rail:items-start rail:gap-12"
          >
            <article ref={article} className="min-w-0">
              {header(
                <ToggleFocusGuard pending={focusToggle}>
                  <div ref={readToggleHost} className="flex flex-wrap items-center gap-2">
                    <ReadEditToggle mode={mode} onChange={changeMode} />
                    {/* tasks.md 3.2: Read stays mounted while the editor's code
                        loads; this is the "local" wait next to the control. */}
                    {editing && !codeReady && (
                      <span role="status" className="type-ui text-muted">
                        Opening editor…
                      </span>
                    )}
                    {/* Session preview (design 4 and 5): shown instead while
                        the server has not yet answered, or the check failed. */}
                    {checking && showChecking && (
                      <span role="status" className="type-ui text-muted" data-note-checking="true">
                        {CHECKING_FOR_CHANGES}
                      </span>
                    )}
                    <FocusSentinel ref={checkFailedSentinel} />
                    {checkFailed && showChecking && (
                      <span
                        role="status"
                        className="type-ui text-muted flex items-center gap-2"
                        data-note-check-failed="true"
                      >
                        {CHECK_FAILED}
                        <Button variant="quiet" onClick={retry}>
                          Retry
                        </Button>
                      </span>
                    )}
                  </div>
                </ToggleFocusGuard>,
                // The note's actions (C28), in Read only, as before.
                mode === 'read' ? (
                  <OverflowMenu
                    label="More actions"
                    items={[...mocLinking.menuItems, ...moving.menuItems, ...deleting.menuItems]}
                    note={menuNote}
                  />
                ) : undefined,
              )}
              {/* Outside the note body: its elements match Today’s. */}
              <p ref={waitOver} aria-live="polite" className="sr-only" />
              {displayNote.fromCache && (
                <p data-from-cache className="type-ui m-0 mb-4 text-muted">
                  From cache · saved on this device{' '}
                  {relativeTime(new Date(displayNote.fromCache), new Date())}
                </p>
              )}
              {mode === 'read' || editing ? (
                <div data-note-body className="org-body type-body max-w-[75ch] text-ink">
                  {sections && (
                    <p
                      data-section-offline
                      aria-live="polite"
                      className={`type-ui m-0 text-muted ${!online ? 'mb-3' : ''}`}
                    >
                      {online ? '' : SECTION_OFFLINE}
                    </p>
                  )}
                  {!waitingNotice && otherDraft && (
                    <HoldsFocus
                      key="other"
                      as="p"
                      left={noticeFocusLeft}
                      data-section-notice
                      role="status"
                      className="type-ui m-0 mb-3 text-muted"
                    >
                      {OTHER_VIEW_NOTICE[otherDraft.kind]}{' '}
                      {!otherDraft.pushOnly && (
                        <HoldsFocus as="span" left={noticeFocusLeft}>
                          <Button variant="quiet" onClick={() => onOpen(otherDraft.id)}>
                            Open it
                          </Button>
                        </HoldsFocus>
                      )}
                    </HoldsFocus>
                  )}
                  {waitingNotice && (
                    <HoldsFocus
                      key="own"
                      as="p"
                      left={noticeFocusLeft}
                      data-section-notice
                      role="status"
                      className="type-ui m-0 mb-3 text-muted"
                    >
                      {SECTION_NOTICE[waitingNotice.kind]}{' '}
                      <Button variant="quiet" onClick={() => changeMode('edit')}>
                        Open in Edit
                      </Button>
                    </HoldsFocus>
                  )}
                  <OrgBlocks
                    blocks={(shownDoc ?? doc).blocks}
                    replace={replace}
                    {...(sectionHooks ? { hooks: sectionHooks } : {})}
                  />
                  {!fieldPlaced && section.editor(null)}
                  {mocEmpty}
                </div>
              ) : (
                <EmptyState
                  message={EDIT_OFFLINE}
                  detail={
                    restored
                      ? DRAFT_WAITS_OFFLINE
                      : "New text for today's journal is queued on this device and added when you are online."
                  }
                  action={
                    <div className="flex flex-wrap gap-2">
                      {onAddToToday && (
                        <Button
                          variant="primary"
                          onClick={() =>
                            onAddToToday(
                              orgIdLink({ id: linkIdOf(displayNote), description: title }),
                            )
                          }
                        >
                          {ADD_INSTEAD}
                        </Button>
                      )}
                      <Button onClick={() => changeMode('read')}>Back to Read</Button>
                    </div>
                  }
                />
              )}
            </article>
            <aside
              aria-label="About this note"
              className="mt-10 rail:sticky rail:top-8 rail:mt-0 rail:max-h-[calc(100dvh-4rem)] rail:overflow-y-auto rail:in-data-sidebar-collapsed:top-20 rail:in-data-sidebar-collapsed:max-h-[calc(100dvh-7rem)]"
            >
              {/* Wide screens only (C37), as the outline: phones keep the header's "in <parent>". */}
              <div className="hidden lg:block">
                <RailParent parent={parentOf(doc.parent, lookup)} />
              </div>
              {outline.length > 0 && (
                <div className="hidden lg:block">
                  <Outline headings={outline} onJump={jump} />
                </div>
              )}
              <Backlinks rows={displayNote.backlinks} onOpen={onOpen} />
            </aside>
          </div>
        )}
      </div>
      <MissingLinkSheet
        link={missing}
        online={online}
        api={api}
        source={
          missing && serverNote && note && serverNote.text === missing.text
            ? { id: note.id, rev: serverNote.rev }
            : null
        }
        claimStatus={claimStatus}
        onCreated={(created) => {
          setMissing(null);
          onCreated?.(created);
        }}
        onOpen={(target) => {
          setMissing(null);
          onOpen(target);
        }}
        onClose={() => setMissing(null)}
      />
      {fromPicker.sheet}
      {mocLinking.overlay}
      {deleting.overlay}
      {moving.overlay}
      {toast && <Toast message={toast} onDismiss={() => setToast(null)} />}
      {move && (
        <MoveBar
          name={move.name}
          steps={move.steps}
          busy={move.busy}
          onCancel={actions.userCancelMove}
          onDone={() => void actions.doneMove()}
        />
      )}
      {actions.confirm && note && actions.confirm.noteId === note.id && (
        <DeleteSubtreeConfirm
          name={actions.confirm.name}
          ownNote={actions.confirm.ownNote}
          descendantNoteCount={actions.confirm.descendantNoteCount}
          subtopics={actions.confirm.subtopics}
          linking={actions.confirm.linking}
          fetchFailed={actions.confirm.fetchFailed}
          busy={actions.busyDelete}
          onCancel={actions.cancelDelete}
          onConfirm={() => void actions.confirmDelete()}
        />
      )}
    </OrgProvider>
  );
}
