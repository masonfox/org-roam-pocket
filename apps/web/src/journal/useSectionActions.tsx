/**
 * Section actions (`section-actions`): the `⋯` menu's Move and
 * Delete, shared by Today (`TodayScreen`'s `DayBody`) and the Note view
 * (`NoteScreen`). Add under keeps living in `useSectionEdit` (`openUnder`);
 * this hook only adds the three actions the write layer in `packages/org`
 * (`subtree.ts`) makes possible.
 *
 * A move or a delete is computed **once**, synchronously, from the text the
 * caller already has loaded (`NoteRef`): never re-read fresh text and apply
 * an ordinal/line target to bytes the user never saw (design.md decision 3).
 * Done and Delete then go through the same save flow every section edit uses
 * (`SaveController`, `useSaveFlow`'s engine), one-shot and `manual`: the
 * loaded revision is the `baseRev`, so the server's three-way merge decides —
 * a conflict keeps a local draft and commits nothing, and a network failure
 * is Not synced with its draft kept, exactly like a section save.
 *
 * Undo is the one exception (design.md "Notes for the UI pull request"): it
 * reads the note's *current* text and calls `undoDelete` against it, because
 * refusing "the file changed" must be decided against what the file holds
 * right now, not what Delete loaded.
 */
import { useQueryClient } from '@tanstack/react-query';
import { useCallback, useLayoutEffect, useRef, useState } from 'react';
import {
  dayOutline,
  deleteSubtree,
  headingHasOwnId,
  moveOrder,
  moveSubtree,
  siblingPosition,
  subtreeNodeIds,
  undoDelete,
  type SiblingPosition,
  type SubtreeDelete,
  type TopicTarget,
} from '@org-roam-pocket/org';
import type { BacklinkRowData, NotesApi, SaveResult } from '../api/client';
import { queryKeys } from '../api/queries';
import { currentDevice } from '../editor/device';
import { defaultStorage, deleteDraftIf, onlyAwaitedPush, readDraft } from '../editor/drafts';
import { beginSave } from '../editor/pending-saves';
import type { LoadedNote } from './useSectionEdit';
import type { StatusUpdate, SyncStatus } from '../sync/status';
import { PUSH_FAILED } from '../sync/useSync';
import type { ToastRequest } from '../tasks/completion';

/** Undo's toast when the file no longer holds the bytes the delete wrote. */
export const UNDO_DELETE_REFUSED = "Couldn't undo: this changed.";
/** Shown for a move Done or a Delete that hits a save conflict (same as a section save's). */
export const ACTION_CONFLICT = 'This changed elsewhere. Your change was not saved.';
/** Shown for a move Done or a Delete that could not reach the server (kept as a draft). */
export const ACTION_NOT_SYNCED = 'No connection. Your change is kept on this device.';
/** The reason Move and Delete give while offline (journal-today "Section actions offline"). */
export const OFFLINE_REASON = 'Offline';

/** The toast for a move/delete save that did not land, matching its actual `SyncStatus` kind. */
export function actionSaveFailedMessage(status: Pick<SyncStatus, 'kind'>): string {
  return status.kind === 'conflict' ? ACTION_CONFLICT : ACTION_NOT_SYNCED;
}

/** The note as the caller loaded it: everything a move or delete is computed against. */
export interface NoteRef {
  id: string;
  rev: string;
  text: string;
  /** The note's file, relative to the notes root (for the kept draft, if any). */
  file?: string;
}

/** One step of move mode, taken from the text loaded when the mode began. */
export interface MoveMode {
  noteId: string;
  /** The heading as named when move mode began (for the sheet/bar's wording). */
  name: string;
  /** The text move mode loaded (`NoteRef.text`): every step is computed against this, never re-read. */
  baseText: string;
  /** The revision move mode loaded: Done's `baseRev`, so the server merges or conflicts. */
  baseRev: string;
  file: string;
  /** The target move mode started from; net `steps` from here is what Done saves. */
  origin: TopicTarget;
  /** Net steps taken so far (positive: down). */
  steps: number;
  /** Where the heading sits now (computed from `baseText`), so the highlight and arrows track it. */
  current: TopicTarget;
  busy: boolean;
  /**
   * The arrow that takes focus: the last step's direction, down before any
   * step (`SectionMoveControls`).
   */
  focusDir: 1 | -1;
}

/** The note as move mode shows it: the moved text, and each section's starting place. */
export interface MovePreview {
  text: string;
  /** A stable key for the section at `ordinal` of `text`: its starting line. */
  keyOf: (ordinal: number) => string | undefined;
}

export function movePreview(
  move: Pick<MoveMode, 'baseText' | 'origin' | 'steps'>,
): MovePreview | null {
  const moved = moveSubtree(move.baseText, move.origin, move.steps);
  const order = moveOrder(move.baseText, move.origin, move.steps);
  if (!moved || !order) return null;
  const heads = dayOutline(move.baseText).heads;
  return {
    text: moved.text,
    keyOf: (ordinal) => {
      const from = order[ordinal];
      const head = from === undefined ? undefined : heads[from];
      return head && `${head.lineNo}`;
    },
  };
}

export interface DeleteConfirm {
  noteId: string;
  file: string;
  rev: string;
  /** The text Delete loaded: the confirmed delete is computed against this, never re-read. */
  text: string;
  target: TopicTarget;
  name: string;
  /** The heading itself (not a descendant) carries a `:ID:` ("its own note"). */
  ownNote: boolean;
  /** Descendant headings with a `:ID:` of their own, besides the heading itself. */
  descendantNoteCount: number;
  subtopics: number;
  /** Backlinks of every `:ID:` heading in the subtree, deduped by source note; null until fetched. */
  linking: BacklinkRowData[] | null;
  /** The backlinks fetch failed: never claim there are no links when this is true. */
  fetchFailed: boolean;
}

export interface UseSectionActionsOptions {
  api: NotesApi;
  online: boolean;
  showToast: (t: ToastRequest) => void;
  onStatus?: ((status: StatusUpdate, message: string | null) => void) | undefined;
  /** A move or delete of `name` did not land: its draft may now be on this device. */
  onKept?: ((noteId: string, name: string) => void) | undefined;
  /**
   * A move, delete or undo may have committed: a screen that keeps its own
   * verified copy of the note reads it again.
   */
  onWritten?: (() => void) | undefined;
}

function dedupeBacklinks(rows: BacklinkRowData[]): BacklinkRowData[] {
  const seen = new Set<string>();
  const out: BacklinkRowData[] = [];
  for (const r of rows) {
    if (seen.has(r.sourceId)) continue;
    seen.add(r.sourceId);
    out.push(r);
  }
  return out;
}

/**
 * After a successful delete (a11y-5): nothing in the DOM moves focus there
 * itself, so without this it falls back to `<body>` and a keyboard or
 * screen-reader user loses their place in the outline. Lands on the nearest
 * heading still shown, by its `data-section` ordinal (written by both
 * screens' own `sectionData` hook) — the previous one in document order, or
 * else the new first one — never claiming a control a toast's own Undo
 * button or anything else already took since the delete settled.
 */
function focusAfterDelete(ordinal: number): void {
  if (typeof document === 'undefined') return;
  const schedule = typeof setTimeout === 'function' ? setTimeout : queueMicrotask;
  schedule(() => {
    const active = document.activeElement;
    if (active && active !== document.body) return;
    const sections = [...document.querySelectorAll<HTMLElement>('[data-section]')]
      .map((el) => ({ el, ordinal: Number(el.getAttribute('data-section')) }))
      .filter((s): s is { el: HTMLElement; ordinal: number } => Number.isFinite(s.ordinal));
    if (sections.length === 0) return;
    const before = sections
      .filter((s) => s.ordinal < ordinal)
      .sort((a, b) => b.ordinal - a.ordinal)[0];
    const landing = before ?? [...sections].sort((a, b) => a.ordinal - b.ordinal)[0];
    landing?.el.querySelector<HTMLButtonElement>('[aria-label^="Edit "]')?.focus();
  }, 0);
}

interface SaveOutcome {
  status: SyncStatus;
  committed?: { rev: string; text: string };
}

/**
 * Runs `text` through the note's ordinary save flow, one-shot: the loaded
 * `rev` is the `baseRev`, so a stale save merges or conflicts server-side
 * exactly as a section save's would, a conflict or a network failure keeps a
 * local draft and commits nothing more, and a clean save leaves no draft
 * behind. Resolves with the flow's final status, and for a 202 that was read
 * back, the commit and its text (`committed`).
 */
async function saveThroughFlow(
  api: NotesApi,
  note: { id: string; file: string; rev: string; text: string },
  text: string,
  onStatus?: ((status: StatusUpdate, message: string | null) => void) | undefined,
): Promise<SaveOutcome> {
  // SaveController's module pulls in `@codemirror/merge` and `@codemirror/state`
  // (the remote-merge engine), which no other code path on this screen needs
  // until a move or delete actually saves — a dynamic import here keeps that
  // weight out of the entry chunk, in a chunk CodeMirror's own editor (lazy
  // already) shares.
  const { SaveController } = await import('../editor/useSaveFlow');
  // What the server merged in is part of the text from then on: without it a
  // draft (or a merged, saved result) would later undo the upstream edit.
  let current = text;
  // An earlier 202's draft only waits for the push: its commit is on the
  // server, so this save may replace it. The controller would otherwise keep
  // another writer's draft, and drop this change if it fails. Any other draft
  // stays.
  const storage = defaultStorage();
  const left = readDraft(storage, note.id);
  if (left && onlyAwaitedPush(left)) deleteDraftIf(storage, left);
  const controller = new SaveController({
    note,
    api,
    getText: () => current,
    applyRemote: (_changes, merged) => {
      current = merged;
    },
    manual: true,
    onStatus: (status, message) => onStatus?.(status, message),
  });
  try {
    await controller.saveNow();
    const { status } = controller.getState();
    const d = controller.snapshot();
    return d && onlyAwaitedPush(d)
      ? { status, committed: { rev: d.baseRev, text: d.baseText } }
      : { status };
  } finally {
    controller.dispose();
  }
}

export function useSectionActions(opts: UseSectionActionsOptions) {
  const { api, online, showToast, onStatus, onKept, onWritten } = opts;
  const queryClient = useQueryClient();
  const [move, setMove] = useState<MoveMode | null>(null);
  const [confirm, setConfirm] = useState<DeleteConfirm | null>(null);
  const [busyDelete, setBusyDelete] = useState(false);
  /** Guards a move mode session against a stale Done/Cancel firing after it ended. */
  const moveSession = useRef(0);
  /** A Done is being saved: a second Enter or tap before the re-render saves nothing. */
  const saving = useRef(false);
  /** The place of the heading whose pencil takes focus once move mode has ended. */
  const focusPlace = useRef<number | null>(null);
  // By place, not name: two headings can share one. Runs after each render
  // until that pencil is there and enabled, unless something else took focus.
  useLayoutEffect(() => {
    const place = focusPlace.current;
    if (place === null || move !== null) return;
    const active = document.activeElement;
    if (active && active !== document.body && active.isConnected) {
      focusPlace.current = null;
      return;
    }
    const pencil = document.querySelector<HTMLButtonElement>(
      `[data-section="${place}"] [aria-label^="Edit "]`,
    );
    if (!pencil || pencil.disabled) return;
    focusPlace.current = null;
    pencil.focus({ preventScroll: true });
  });

  /**
   * A 202's commit is the note now. Cached at once, so an action started
   * before the refetch lands is computed against it, not against the text
   * from before the commit.
   */
  const cacheCommitted = useCallback(
    (noteId: string, committed: SaveOutcome['committed']) => {
      if (!committed) return;
      queryClient.setQueryData(queryKeys.note(noteId), (n: LoadedNote | undefined) =>
        n ? { ...n, ...committed } : n,
      );
    },
    [queryClient],
  );

  /**
   * After a move or delete's own save settles (useSectionEdit's `close` does
   * the same for a section field): a successful save's text at once, so the
   * heading that moved or the one that was deleted does not keep showing
   * stale, then the note and the index's own query, so each's real, final
   * rev replaces what this optimistic set guessed at.
   */
  const syncNoteCache = useCallback(
    (noteId: string, saved: { kind: string }, text: string) => {
      if (saved.kind === 'saved') {
        queryClient.setQueryData(queryKeys.note(noteId), (n: LoadedNote | undefined) =>
          n ? { ...n, text } : n,
        );
        void queryClient.invalidateQueries({ queryKey: queryKeys.index, exact: true });
      }
      void queryClient.invalidateQueries({ queryKey: queryKeys.note(noteId), exact: true });
      // A 202 is committed too; a conflict commits nothing.
      if (saved.kind === 'saved' || saved.kind === 'not-synced') onWritten?.();
    },
    [queryClient, onWritten],
  );

  const siblingsOf = useCallback(
    (text: string, target: TopicTarget): SiblingPosition | null => siblingPosition(text, target),
    [],
  );

  /**
   * Enters move mode at `target` (`dir` 0: nothing moves yet), or takes one
   * step. Synchronous and pure over the text move mode loaded (`baseText`):
   * never fetches, so rapid taps cannot lose a step to a stale async read,
   * and a file with two identical heading lines is never confused (the target
   * is matched by ordinal within `baseText`, not re-found by line in fresh text).
   */
  const advance = useCallback(
    (note: NoteRef, target: TopicTarget, name: string, dir: -1 | 0 | 1) => {
      focusPlace.current = null;
      setMove((cur) => {
        const sameNote = cur !== null && cur.noteId === note.id;
        // A save is out: what it wrote is what the screen must keep showing.
        if (sameNote && cur.busy) return cur;
        const baseText = sameNote ? cur.baseText : note.text;
        const baseRev = sameNote ? cur.baseRev : note.rev;
        const file = sameNote ? cur.file : (note.file ?? '');
        const origin = sameNote ? cur.origin : target;
        const steps = (sameNote ? cur.steps : 0) + dir;
        const moved = moveSubtree(baseText, origin, steps);
        // Past the first or last sibling: refuse the step, keep the mode as it was.
        if (!moved) return cur;
        return {
          noteId: note.id,
          name,
          baseText,
          baseRev,
          file,
          origin,
          steps,
          current: moved.target,
          busy: false,
          focusDir: dir || 1,
        };
      });
    },
    [],
  );

  /** The menu's Move: move mode, with nothing moved. */
  const start = useCallback(
    (note: NoteRef, target: TopicTarget, name: string) => advance(note, target, name, 0),
    [advance],
  );

  /** One place up or down, entering move mode first if needed. */
  const step = useCallback(
    (note: NoteRef, target: TopicTarget, name: string, dir: 1 | -1) =>
      advance(note, target, name, dir),
    [advance],
  );

  /** Leaves move mode without writing (Cancel, or the screen moving on). */
  const cancelMove = useCallback(() => {
    moveSession.current += 1;
    setMove(null);
  }, []);

  /** Cancel by the bar or Escape: nothing once Done is saving; focus returns to the row. */
  const userCancelMove = useCallback(() => {
    if (!move || move.busy) return;
    cancelMove();
    focusPlace.current = move.origin.ordinal;
  }, [move, cancelMove]);

  /** Done: one save of the net steps, computed from the text move mode loaded. Nothing when net is zero. */
  const doneMove = useCallback(async () => {
    if (!move || move.busy || saving.current) return;
    if (move.steps === 0) {
      cancelMove();
      focusPlace.current = move.origin.ordinal;
      return;
    }
    const moved = moveSubtree(move.baseText, move.origin, move.steps);
    if (!moved) {
      // Refused (should not happen: every step already checked this against
      // the same `baseText`), but never apply a stale offset or target.
      showToast({ message: ACTION_CONFLICT });
      cancelMove();
      return;
    }
    const session = moveSession.current;
    saving.current = true;
    setMove((cur) => (cur ? { ...cur, busy: true } : cur));
    try {
      const { status, committed } = await saveThroughFlow(
        api,
        { id: move.noteId, file: move.file, rev: move.baseRev, text: move.baseText },
        moved.text,
        onStatus,
      );
      cacheCommitted(move.noteId, committed);
      if (status.kind !== 'saved') onKept?.(move.noteId, move.name);
      // The save happened whether or not move mode is still open.
      syncNoteCache(move.noteId, status, moved.text);
      // The query cache tells its readers a tick later: leaving move mode
      // before that would show the old order for a frame.
      await new Promise((resolve) => setTimeout(resolve, 0));
      if (moveSession.current !== session) return;
      // A 202 that was read back is the note now: the shell's push toast (with
      // Retry) already says what is left to do.
      if (status.kind !== 'saved' && !committed) {
        showToast({ message: actionSaveFailedMessage(status) });
      }
      cancelMove();
      // A 202 that was read back shows the new order too.
      const landed = status.kind === 'saved' || committed !== undefined;
      focusPlace.current = landed ? moved.target.ordinal : move.origin.ordinal;
    } finally {
      saving.current = false;
    }
  }, [api, move, onStatus, onKept, showToast, cancelMove, cacheCommitted, syncNoteCache]);

  const runDelete = useCallback(
    async (
      note: { id: string; file: string; rev: string; text: string },
      edit: SubtreeDelete,
      target: TopicTarget,
    ) => {
      setBusyDelete(true);
      try {
        const { status, committed } = await saveThroughFlow(api, note, edit.after, onStatus);
        cacheCommitted(note.id, committed);
        syncNoteCache(note.id, status, edit.after);
        const name = target.line.replace(/^\*+\s*/u, '');
        if (status.kind !== 'saved') onKept?.(note.id, name);
        // Committed: saved, or a 202 that was read back (only the push is left).
        if (status.kind !== 'saved' && !committed) {
          showToast({ message: actionSaveFailedMessage(status) });
          return;
        }
        const subtopics = edit.subtopics;
        const deleted =
          subtopics > 0
            ? `Deleted "${name}" and ${subtopics} subtopic${subtopics === 1 ? '' : 's'}`
            : `Deleted "${name}"`;
        focusAfterDelete(target.ordinal);
        let settled = false;
        showToast({
          // One toast slot: this one replaces the shell's push toast, so it says
          // both. Retry stays under Not synced.
          message: committed ? `${deleted}. ${PUSH_FAILED}` : deleted,
          action: {
            label: 'Undo',
            onAction: () => {
              if (settled) return;
              settled = true;
              void (async () => {
                // The exception: Undo is decided against the file's *current*
                // bytes, not what Delete loaded, so "this changed" is never
                // reported wrongly for an unrelated edit made since.
                const latest = await api.getNote(note.id).catch(() => null);
                const text = latest ? undoDelete(latest.text, edit) : null;
                if (!text || !latest) {
                  showToast({ message: UNDO_DELETE_REFUSED });
                  return;
                }
                const end = beginSave(note.id);
                let undoRes: SaveResult;
                try {
                  undoRes = await api.saveNote(note.id, {
                    text,
                    baseRev: latest.rev,
                    device: currentDevice(),
                  });
                } finally {
                  end();
                }
                syncNoteCache(note.id, undoRes, text);
                // A 202 is committed too; the shell's push toast says the rest.
                if (undoRes.kind !== 'saved' && undoRes.kind !== 'not-synced') {
                  showToast({ message: UNDO_DELETE_REFUSED });
                  return;
                }
                // The delete's draft only awaited its push: undone, it must not
                // be offered or sent again.
                const storage = defaultStorage();
                const left = readDraft(storage, note.id);
                if (left && onlyAwaitedPush(left) && left.committed === committed?.rev) {
                  deleteDraftIf(storage, left);
                }
              })();
            },
          },
        });
      } finally {
        setBusyDelete(false);
      }
    },
    [api, onStatus, onKept, showToast, cacheCommitted, syncNoteCache],
  );

  /**
   * Delete, straight away unless the subtree holds a node ID (then `confirm`
   * opens first). The target is resolved against `note.text` as loaded —
   * never re-read — so a confirmed delete acts on exactly what was shown.
   */
  const requestDelete = useCallback(
    async (note: NoteRef, target: TopicTarget, name: string) => {
      const edit = deleteSubtree(note.text, target);
      if (!edit) return;
      const file = note.file ?? '';
      const ids = subtreeNodeIds(note.text, target) ?? [];
      if (ids.length === 0) {
        await runDelete({ id: note.id, file, rev: note.rev, text: note.text }, edit, target);
        return;
      }
      const ownNote = headingHasOwnId(note.text, target) === true;
      setConfirm({
        noteId: note.id,
        file,
        rev: note.rev,
        text: note.text,
        target,
        name,
        ownNote,
        descendantNoteCount: ids.length - (ownNote ? 1 : 0),
        subtopics: edit.subtopics,
        linking: null,
        fetchFailed: false,
      });
      const rows: BacklinkRowData[] = [];
      let failed = false;
      for (const id of ids) {
        try {
          const n = await api.getNote(id);
          rows.push(...n.backlinks);
        } catch {
          failed = true;
        }
      }
      setConfirm((cur) =>
        cur && cur.noteId === note.id && cur.target.ordinal === target.ordinal
          ? { ...cur, linking: failed ? null : dedupeBacklinks(rows), fetchFailed: failed }
          : cur,
      );
    },
    [api, runDelete],
  );

  const confirmDelete = useCallback(async () => {
    if (!confirm) return;
    setConfirm(null);
    // Recomputed from the text the confirm dialog itself loaded (pure, same
    // result the dialog showed): never a fresh read of the file.
    const edit = deleteSubtree(confirm.text, confirm.target);
    if (!edit) {
      showToast({ message: ACTION_CONFLICT });
      return;
    }
    await runDelete(
      { id: confirm.noteId, file: confirm.file, rev: confirm.rev, text: confirm.text },
      edit,
      confirm.target,
    );
  }, [confirm, runDelete, showToast]);

  const cancelDelete = useCallback(() => setConfirm(null), []);

  return {
    move,
    confirm,
    busyDelete,
    online,
    siblingsOf,
    start,
    step,
    cancelMove,
    userCancelMove,
    doneMove,
    requestDelete,
    confirmDelete,
    cancelDelete,
  };
}

export type SectionActions = ReturnType<typeof useSectionActions>;

/**
 * Where a moving heading now sits among its siblings (Move mode's own
 * up/down enablement), computed from the fixed `origin` plus the net
 * `steps` taken so far — never by re-locating `current`'s post-move ordinal
 * in the pre-move `baseText` (`siblingsOf(move.baseText, move.current)`):
 * `moveSubtree` returns `target.ordinal` adjusted for the *moved* text, a
 * different ordinal numbering than `baseText`'s whenever a sibling passed
 * along the way holds its own descendant headings (its subtree is wider
 * than one heading, so the post-move ordinal runs ahead of the pre-move
 * one). `origin`, unlike `current`, always matches `baseText` exactly, so
 * locating it there is never wrong.
 */
export function movingPosition(
  move: Pick<MoveMode, 'baseText' | 'origin' | 'steps'>,
): { canMoveUp: boolean; canMoveDown: boolean } | null {
  const originPos = siblingPosition(move.baseText, move.origin);
  if (!originPos) return null;
  const index = originPos.index + move.steps;
  return { canMoveUp: index > 0, canMoveDown: index < originPos.count - 1 };
}

/** The subset of a keyboard event `sectionActionsKeyDown` reads and reacts to. */
export interface SectionActionsKeyEvent {
  key: string;
  altKey: boolean;
  shiftKey: boolean;
  metaKey: boolean;
  ctrlKey: boolean;
  preventDefault: () => void;
}

/**
 * Section actions by keyboard (journal-today "Section actions by keyboard"):
 * Alt+Up/Alt+Down with focus on a heading's pencil or `⋯` enters move mode
 * and steps the heading; in move mode the same keys keep stepping it, Enter
 * is Done and Escape is Cancel. Attached to the row's `RowActions` (not the
 * individual buttons) so one handler catches the keydown through either
 * rendering of the row — the pencil and `⋯`, or move mode's up and down
 * arrows — without caring which of its children has the focus.
 */
export function sectionActionsKeyDown(
  e: SectionActionsKeyEvent,
  opts: {
    /** This row is the one currently moving (arrows shown, not the pencil/⋯). */
    inMove: boolean;
    onStep: (dir: 1 | -1) => void;
    onDone: () => void;
    onCancel: () => void;
  },
): void {
  if (
    (e.key === 'ArrowUp' || e.key === 'ArrowDown') &&
    e.altKey &&
    !e.shiftKey &&
    !e.metaKey &&
    !e.ctrlKey
  ) {
    e.preventDefault();
    opts.onStep(e.key === 'ArrowDown' ? 1 : -1);
    return;
  }
  if (!opts.inMove) return;
  if (e.key === 'Enter') {
    e.preventDefault();
    opts.onDone();
  } else if (e.key === 'Escape') {
    e.preventDefault();
    opts.onCancel();
  }
}
