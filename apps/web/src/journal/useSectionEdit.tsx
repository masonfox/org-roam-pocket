/**
 * The section field's host (extracted from TodayScreen, no behavior change):
 * which heading's section is open for editing, a stored draft of the note that
 * opens again, closing the field (and what reaches the Query cache), and the
 * guards that hold day navigation while the field holds text this device could
 * not keep. Reusable by any screen that renders a note with `SectionHooks`.
 *
 * The screen owns what depends on the note it shows (`loaded`, the day, the
 * online state), so those are given to `restore` and `open` rather than to the
 * hook: the open field decides which day is shown, and the shown day decides
 * the note.
 */
import {
  editedSection,
  dayOutline,
  sectionText,
  type Section,
  type TopicTarget,
} from '@org-roam-pocket/org';
import { useQueryClient } from '@tanstack/react-query';
import { useEffect, useLayoutEffect, useRef, useState } from 'react';
import type { NotesApi } from '../api/client';
import { queryKeys } from '../api/queries';
import {
  classifyDraft,
  defaultStorage,
  onDraftsChanged,
  onlyAwaitedPush,
  readDraft,
  type Draft,
} from '../editor/drafts';
import { isSaving } from '../editor/pending-saves';
import { lazyWithRetry } from '../loading/lazyWithRetry';
import type { StatusUpdate } from '../sync/status';
import type { SectionClose, SectionEditorProps } from './SectionEditor';

/** Updated by the open field on every render (tasks.md 3.2): the one mount calls it. */
const sectionReadyRef: { current: () => void } = { current: () => undefined };
const sectionFailedRef: { current: () => void } = { current: () => undefined };
/** The section field: CodeMirror and the save flow load with the first pencil tap. */
const SectionEditor = lazyWithRetry<SectionEditorProps>(() => import('./SectionEditor'), {
  message: 'Could not load the editor.',
  fallback: null,
  onReady: () => sectionReadyRef.current(),
  onError: () => sectionFailedRef.current(),
});

/** A note as the screen has loaded it (the query's data). */
export type LoadedNote = Awaited<ReturnType<NotesApi['getNote']>>;

/** A heading's section open for editing. */
export interface Editing {
  /** This opening of the field: a late close of an earlier one never closes it. */
  session: number;
  /**
   * `section`: the heading's own text is the field. `under`: the field is empty
   * and what is typed is added as a subtopic after the heading's subtree
   * (`appendUnderTopic`), its whole text then saved through the same flow.
   */
  kind: 'section' | 'under';
  /** The heading as named in the text the field started from. */
  target: { ordinal: number; line: string };
  name: string;
  /** The note as it was when the field opened: what the screen shows while it is open (`pinned`). */
  note: LoadedNote;
  range: { from: number; end: number };
  initial: string;
  restored: Draft | null;
  /** `restored` came from the shell's memory, not from storage (HC). */
  unkept: boolean;
}

/** A stored draft of the shown note that the pencils and pluses wait for. */
export type DraftNotice =
  { kind: 'elsewhere' } | { kind: 'conflict' } | { kind: 'unsaved'; name: string; offline?: true };

/** A new section-field session number (unique for the page's life). */
let sessionCount = 0;
const newSession = () => ++sessionCount;

export interface UseSectionEditOptions {
  api: NotesApi;
  online: boolean;
  /** The shell's sync status, told by the section field's save flow. */
  onStatus?: ((status: StatusUpdate, message: string | null) => void) | undefined;
  /** Drafts the shell holds because this device's storage could not (by note id). */
  unkeptDrafts: Readonly<Record<string, Draft>> | undefined;
  /** The shell's copy of a section field's draft that storage could not keep (HC). */
  keep: (id: string, draft: Draft | null) => void;
  /** Runs when a field opens (one composer or section at a time: an empty composer closes). */
  beforeOpen?: () => void;
  /** What the field's toolbar needs: the index (link picker, tags) and recent notes. */
  toolbar?: Pick<
    SectionEditorProps,
    'index' | 'indexError' | 'onRetryIndex' | 'viewed' | 'claimStatus'
  >;
}

export function useSectionEdit(opts: UseSectionEditOptions) {
  const { api, online, onStatus, unkeptDrafts, keep, beforeOpen, toolbar } = opts;
  const queryClient = useQueryClient();
  const [editing, setEditing] = useState<Editing | null>(null);
  // tasks.md 3.2: the field's own code wait. "A section's own text" stays
  // the one shown below (the fallback on the next page) until this fires.
  // Reset during render (not in an effect), only when the field closes (the
  // chunk is cached after its first load, so reopening another section's
  // field skips the wait without this resetting it needlessly).
  const [codeReady, setCodeReady] = useState(false);
  const [codeFailed, setCodeFailed] = useState(false);
  const [closedFor, setClosedFor] = useState(true);
  if (!editing !== closedFor) {
    setClosedFor(!editing);
    if (!editing) {
      if (codeReady) setCodeReady(false);
      if (codeFailed) setCodeFailed(false);
    }
  }
  const sectionAlive = useRef(true);
  useEffect(() => {
    sectionAlive.current = true;
    return () => {
      sectionAlive.current = false;
    };
  }, []);
  useLayoutEffect(() => {
    sectionReadyRef.current = () => {
      if (sectionAlive.current) setCodeReady(true);
    };
    sectionFailedRef.current = () => {
      if (sectionAlive.current) setCodeFailed(true);
    };
  });
  /** The section field holds text this device could not keep, or its save is out (HC). */
  const [held, setHeld] = useState(false);
  /** The draft the controls wait for, and the note it is of. */
  const [waiting, setWaiting] = useState<{ id: string; notice: DraftNotice } | null>(null);
  const notice = waiting?.notice ?? null;
  // It ends when that draft leaves storage (a confirmed push, a discard in
  // another tab). A draft storage could not keep was never there.
  useEffect(() => {
    if (!waiting) return;
    const look = () => {
      const storage = defaultStorage();
      if (!storage || unkeptDrafts?.[waiting.id]) return;
      if (readDraft(storage, waiting.id) === null) setWaiting(null);
    };
    look();
    return onDraftsChanged(look);
  }, [waiting, unkeptDrafts]);
  // The day's draft is looked at once per loaded note.
  const [checkedFor, setCheckedFor] = useState<string | null>(null);
  // The check ran on the device's copy: it runs again on the server's day (round 2, QA).
  const [checkedCache, setCheckedCache] = useState(false);
  const openSession = useRef<number | null>(null);
  /** The note the screen shows now, for a save that settles after it changed. */
  const shownNote = useRef<string | null>(null);
  useLayoutEffect(() => {
    openSession.current = editing?.session ?? null;
    shownNote.current = checkedFor;
  });

  /**
   * Another note or day: the open section closes (its draft stays on this
   * device, unsent) and the next one's draft is looked at afresh. Called while
   * rendering, as the screen changes what it shows.
   */
  const reset = () => {
    setEditing(null);
    setWaiting(null);
    setCheckedFor(null);
  };

  /**
   * The note the screen renders: while a field is open on it, the text the
   * field opened on. Where the field sits comes from that text (the sections'
   * keys are offsets, and a heading is found by its line), so a reload of the
   * note under an open field (a pull, the reload after a conflict, the queue's
   * replay) would mount it again with its first text, and the next keystroke
   * would replace the typed text in the draft. The reload is shown once the
   * field closes; the save flow merges server changes by itself.
   */
  const pinned = <N extends LoadedNote>(shown: N | undefined): N | LoadedNote | undefined =>
    editing && shown && editing.note.id === shown.id ? editing.note : shown;

  /**
   * Each note's draft, once loaded: a draft of it on this device (the editor's
   * or a section's, one key per note) opens again, as the editor reopens one.
   * A draft that changes one section opens in that section's field; any other
   * is left to the note view, and the pencils wait. Called while rendering.
   */
  const restore = (loaded: LoadedNote | undefined, saving: boolean) => {
    // Back online with the server's note: a draft that waited offline opens (PE).
    if (
      notice?.kind === 'unsaved' &&
      notice.offline &&
      online &&
      loaded &&
      !loaded.fromCache &&
      checkedFor !== null
    ) {
      setWaiting(null);
      setCheckedFor(null);
    }
    if (loaded && (checkedFor !== loaded.id || (checkedCache && !loaded.fromCache)) && !saving) {
      setCheckedFor(loaded.id);
      setCheckedCache(loaded.fromCache !== undefined);
      const storage = defaultStorage();
      // A draft the shell holds because storage could not is newer than storage's (HC).
      const unkept = unkeptDrafts?.[loaded.id] ?? null;
      const found = unkept
        ? ({ kind: 'restore', draft: unkept } as const)
        : storage
          ? classifyDraft(storage, loaded)
          : ({ kind: 'none' } as const);
      if (found.kind === 'restore') {
        const d = found.draft;
        const es = d.conflictId === undefined ? editedSection(d.baseText, d.text) : null;
        const name = es
          ? (dayOutline(d.baseText).names[es.section.ordinal] ?? es.section.line)
          : '';
        // Offline, or the note from the device: the draft waits, shown, not
        // editable (review round 1, PE); it opens once the server's is back.
        if (es && (!online || loaded.fromCache)) {
          setWaiting({ id: loaded.id, notice: { kind: 'unsaved', name, offline: true } });
        } else if (es) {
          setEditing({
            session: newSession(),
            kind: 'section',
            target: { ordinal: es.section.ordinal, line: es.section.line },
            name,
            note: loaded,
            range: { from: es.section.from, end: es.section.end },
            initial: es.field,
            restored: d,
            unkept: unkept !== null,
          });
        } else {
          const kind = d.conflictId === undefined ? 'elsewhere' : 'conflict';
          setWaiting({ id: loaded.id, notice: { kind } });
        }
      }
    }
  };

  /**
   * A move or delete of `name` in note `id` did not land. If this device now
   * holds a draft with the change, say so: the pencils and pluses wait, so no
   * field replaces it. A 202 whose commit was read back shows on the screen
   * and its draft only awaits the push, so nothing waits for that one (one
   * not read back does wait: the screen may still show the old text). Another
   * note looks at its own draft when it loads.
   */
  const noteKept = (id: string, name: string) => {
    if (shownNote.current !== id) return;
    const d = readDraft(defaultStorage(), id);
    if (!d || onlyAwaitedPush(d)) return;
    setWaiting({
      id,
      notice: d.conflictId === undefined ? { kind: 'unsaved', name } : { kind: 'conflict' },
    });
  };

  /** Opens heading section `s` of `loaded` (the pencil). */
  const open = (loaded: LoadedNote | undefined, s: Section, name: string) => {
    // Never on the device's copy, never offline (PC, PE).
    if (!loaded || loaded.fromCache || !online || isSaving(loaded.id)) return;
    beforeOpen?.();
    setEditing({
      session: newSession(),
      kind: 'section',
      target: { ordinal: s.ordinal, line: s.line },
      name,
      note: loaded,
      range: { from: s.from, end: s.end },
      initial: sectionText(loaded.text, s),
      restored: null,
      unkept: false,
    });
  };

  /**
   * Opens an empty field that adds a subtopic under heading `h` of `loaded`
   * (the plus on a note's read view; same guards as the pencil).
   */
  const openUnder = (loaded: LoadedNote | undefined, h: TopicTarget, name: string) => {
    if (!loaded || loaded.fromCache || !online || isSaving(loaded.id)) return;
    beforeOpen?.();
    setEditing({
      session: newSession(),
      kind: 'under',
      target: { ordinal: h.ordinal, line: h.line },
      name,
      note: loaded,
      range: { from: 0, end: 0 },
      initial: '',
      restored: null,
      unkept: false,
    });
  };

  /**
   * The field of `from` closed. Only that session's field closes (a late
   * Save of another note's field leaves the open one alone), and only a saved
   * text reaches the Query cache: a kept draft (Not synced, Conflict) stays
   * on this device, and every pencil and plus of the note waits for it.
   */
  const close = (from: Editing, how: SectionClose) => {
    const id = from.note.id;
    const current = openSession.current === from.session;
    if (current) {
      setEditing(null);
      // With the field, not in its unmount effect: the notice's "Open in Edit"
      // is on screen before that runs, and would still be refused.
      setHeld(false);
    }
    if (how.kind === 'kept') {
      if (current) {
        setWaiting({
          id,
          notice: how.conflict ? { kind: 'conflict' } : { kind: 'unsaved', name: from.name },
        });
      }
      return;
    }
    if (how.kind === 'saved') {
      // The saved text at once, then the saved rev from the server (D14 rule 4).
      queryClient.setQueryData(queryKeys.note(id), (n: LoadedNote | undefined) =>
        n ? { ...n, text: how.text } : n,
      );
      void queryClient.invalidateQueries({ queryKey: queryKeys.index, exact: true });
    }
    // Discarded: the server's text again (a restored draft may have been shown).
    void queryClient.invalidateQueries({ queryKey: queryKeys.note(id), exact: true });
  };

  /**
   * Navigation (to another day, out of the screen) waits while the section
   * field holds text this device could not keep, or its save is out (round 3,
   * HC): the field and its warning are brought into view instead.
   */
  const showHeld = () =>
    document.querySelector('[data-section-editor]')?.scrollIntoView?.({ block: 'nearest' });
  /** `go` unless the field holds text: then the field is shown instead. */
  const guarded =
    <A extends unknown[]>(go: (...args: A) => void) =>
    (...args: A) =>
      held ? showHeld() : go(...args);

  /**
   * The field for section `s` (null: wherever the open section is not in this
   * text). An add-under field never shows in place of a section: `underEditor`.
   */
  const editor = (s: Section | null) => {
    if (editing?.kind === 'under' && s) return null;
    return field(s);
  };
  /** The add-under field, at the end of heading `h`'s subtree (null for any other heading). */
  const underEditor = (h: TopicTarget) => (editing?.kind === 'under' ? field(h) : null);
  const field = (s: TopicTarget | null) => {
    if (!editing) return null;
    if (s && !(s.ordinal === editing.target.ordinal && s.line === editing.target.line)) return null;
    const session = editing;
    // tasks.md 3.2: both kept until the code is ready (never unmounted so
    // nothing remounts when it is): the field's own mount, hidden, and its
    // own starting text underneath (the only "read" version the field has
    // here; the heading's live Read text is a separate row elsewhere, so this
    // is what visibly stays in the field's own place).
    const revealEditor = codeReady || codeFailed;
    return (
      <>
        <div hidden={!revealEditor}>
          <SectionEditor
            key={editing.session}
            api={api}
            note={editing.note}
            range={editing.range}
            under={editing.kind === 'under'}
            target={editing.target}
            initial={editing.initial}
            restored={editing.restored}
            unkept={editing.unkept}
            name={editing.name}
            onStatus={onStatus}
            onClose={(how) => close(session, how)}
            onHeld={setHeld}
            onFallback={(d) => keep(session.note.id, d)}
            {...toolbar}
            visible={revealEditor}
          />
        </div>
        {!revealEditor && (
          <div className="flex flex-col gap-1">
            <p className="type-body m-0 whitespace-pre-wrap text-ink">{editing.initial}</p>
            <p role="status" className="type-ui m-0 text-muted">
              Opening editor…
            </p>
          </div>
        )}
      </>
    );
  };

  return {
    editing,
    held,
    notice,
    reset,
    pinned,
    restore,
    noteKept,
    open,
    openUnder,
    close,
    showHeld,
    guarded,
    editor,
    underEditor,
  };
}
