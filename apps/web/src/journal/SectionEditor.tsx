/**
 * Edit a heading in place on Today (Mason's decision, 2026-12-16;
 * journal-today "Edit a heading in place"). Not a write path of its own: the
 * field holds one heading's section (its line and its own text, children
 * excluded) as raw org text in the editor's own CodeMirror setup, and the
 * note's save flow (`useSaveFlow`: drafts under the note's draft key, Not
 * synced, Conflict) saves the whole note with that section spliced in, only on
 * Save (`manual`: no idle save and nothing sent on leaving, so Cancel discards
 * what was typed and a draft left behind waits on this device). Every byte outside the section is the text the
 * flow holds. A field whose draft this device could not keep (storage full or
 * failing) never closes on its own: it keeps the text with Save again and an
 * explicit Discard (round 2, GB). Loaded lazily, like the editor, so Today does not carry
 * CodeMirror until a pencil is tapped.
 */
import {
  appendUnderTopic,
  JOURNAL_PROBLEMS,
  relocateTopic,
  underProblem,
  type TopicTarget,
} from '@org-roam-pocket/org';
import { EditorView } from '@codemirror/view';
import { Compartment, EditorState, Prec, Transaction, type ChangeSet } from '@codemirror/state';
import {
  useCallback,
  useEffect,
  useId,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
  type CSSProperties,
} from 'react';
import type { IndexSnapshot, NotesApi } from '../api/client';
import { useOnline } from '../api/useOnline';
import { Button } from '../components/Button';
import { useCreateFromPicker } from '../create/useCreateFromPicker';
import { entryLevel, OFFLINE_ACTIONS } from '../editor/commands';
import type { Draft } from '../editor/drafts';
import { CONFLICT_PLACEHOLDER, conflictHref } from '../editor/EditorScreen';
import { EditorToolbar } from '../editor/EditorToolbar';
import { sectionHeading } from './section-decorations';
import { ACCESSORY_BAR_HEIGHT } from '../editor/keyboard';
import { useEditorToolbar } from '../editor/useEditorToolbar';
import { useWide } from '../shell/wide';
import {
  COMPACT,
  ExpandButton,
  FULL_FRAME,
  FullHeader,
  TIGHT_PRIMARY,
  TIGHT_QUIET,
  useFullScreen,
} from './full-screen';
import type { Viewed } from '../read/recent';
import { REMOTE } from '../editor/id-lock';
import { createEditorState } from '../editor/setup';
import { DRAFT_NOT_KEPT, useSaveFlow } from '../editor/useSaveFlow';
import type { StatusUpdate, SyncStatus } from '../sync/status';
import type { ClaimStatus } from '../sync/status-owner';

export interface SectionEditorProps {
  api: NotesApi;
  /** The note as the screen loaded it (rev and text together). */
  note: { id: string; file: string; rev: string; text: string };
  /**
   * The section's range in the text the flow starts from: `note.text`, or the
   * restored draft's `baseText`.
   */
  range: { from: number; end: number };
  /** The field's first text: the section as stored, or as the restored draft has it. */
  initial: string;
  /** A stored draft of this note that this field takes over (its base and its text). */
  restored: Draft | null;
  /** The heading's name, for the field's label. */
  name: string;
  /**
   * Add-under mode (a note's plus): the field starts empty, `range` is unused,
   * and what is typed is added as a subtopic after the end of the subtree of
   * the heading `target` names (`appendUnderTopic`). The text saved is the
   * flow's text with that insertion; a heading the server's text no longer
   * has leaves the field with its text and no Save.
   */
  under?: boolean;
  /** Add-under mode: the heading, as named in the text the field started from. */
  target?: TopicTarget;
  onStatus?: ((status: StatusUpdate, message: string | null) => void) | undefined;
  /** The field closes: see `SectionClose`. */
  onClose: (how: SectionClose) => void;
  /**
   * `restored` is only in the shell's memory (storage failed): kept again on
   * opening, so a failing storage shows Save again and Discard (round 3, HC).
   */
  unkept?: boolean;
  /**
   * True while the field holds text this device could not keep, or its save
   * is out: Today holds day navigation and leaving meanwhile (round 3, HC).
   */
  onHeld?: (held: boolean) => void;
  /**
   * The field's draft for the shell to hold when it goes away with text
   * storage could not keep (null: nothing to hold), round 3, HC.
   */
  onFallback?: (draft: Draft | null) => void;
  /** The index snapshot (the link picker's search, the tag prompt's tags); null while it loads. */
  index?: IndexSnapshot | null;
  indexError?: boolean;
  onRetryIndex?: (() => void) | undefined;
  /** Notes opened on this device, newest first (the picker's recent rows). */
  viewed?: readonly Viewed[] | undefined;
  /** The shell's status claim (one create at a time). */
  claimStatus?: ClaimStatus | undefined;
  /**
   * tasks.md 3.2: false while a host keeps this mounted hidden during its
   * own code wait. Defaults to true (every other caller mounts visibly).
   * Focus on mount is deferred until this becomes true, since a hidden
   * ancestor cannot take focus.
   */
  visible?: boolean;
}

const NO_TAGS: readonly string[] = [];

/**
 * How the field closed: `saved` with the note's whole text as the server took
 * it, `discarded` after Cancel (nothing was sent), or `kept`: the draft stays
 * on this device, unsent (Not synced) or in conflict, and nothing about it
 * belongs in the server's cached text.
 */
export type SectionClose =
  { kind: 'saved'; text: string } | { kind: 'discarded' } | { kind: 'kept'; conflict: boolean };

/** Save and Cancel: right-aligned, the primary action furthest right (DOM order = visual order). */
const ACTIONS_ROW = 'flex flex-wrap items-center justify-end gap-1';

const levelOf = (text: string) => /^\*+/.exec(text)?.[0].length ?? 1;
/** The level of the subtopic added under `target`. */
const levelUnder = (target: TopicTarget | undefined) => levelOf(target?.line ?? '') + 1;

const editableExt = (on: boolean) => [EditorState.readOnly.of(!on), EditorView.editable.of(on)];

export default function SectionEditor({
  api,
  note,
  range,
  initial,
  restored,
  name,
  under = false,
  target,
  onStatus,
  onClose,
  unkept = false,
  onHeld,
  onFallback,
  index = null,
  indexError = false,
  onRetryIndex,
  viewed,
  claimStatus,
  visible = true,
}: SectionEditorProps) {
  const host = useRef<HTMLDivElement>(null);
  const view = useRef<EditorView | null>(null);
  const editable = useRef(new Compartment());
  // The whole text around the field, and where the field sits in it. Server
  // changes folded in by the flow (`applyRemote`) move both.
  const full = useRef(restored?.baseText ?? note.text);
  const at = useRef(range);
  const lastField = useRef(initial);
  /** After Cancel: the flow holds the server's text again (a leave then sends nothing). */
  const discarded = useRef(false);
  const field = () => view.current?.state.doc.toString() ?? lastField.current;
  // Add-under mode: the heading in the text the flow holds (null once it is gone).
  const where = useRef<TopicTarget | null>(under && target ? target : null);
  // The heading's level as the field has it (typed stars, a restored draft): it
  // sets the heading's type and how far the stars and the rule hang.
  const [level, setLevel] = useState(() => levelOf(initial));
  const [gone, setGone] = useState(false);
  const [problem, setProblem] = useState(under ? 'empty-text' : null);
  const getText = useCallback(() => {
    if (discarded.current) return full.current;
    if (under) {
      const f = field();
      // Nothing valid typed, or no heading to go under: the text as it is.
      if (!where.current || underProblem(f, levelUnder(target)) !== null) return full.current;
      return appendUnderTopic(full.current, where.current, f) ?? full.current;
    }
    return full.current.slice(0, at.current.from) + field() + full.current.slice(at.current.end);
  }, [under, target]);
  const applySection = useCallback((changes: ChangeSet, text: string) => {
    const from = changes.mapPos(at.current.from, 1);
    const end = Math.max(from, changes.mapPos(at.current.from + field().length, -1));
    const next = text.slice(from, end);
    full.current = text;
    at.current = { from, end };
    const v = view.current;
    const now = field();
    lastField.current = next;
    if (!v || next === now) return;
    // The smallest replacement, so the cursor stays where it was.
    let p = 0;
    while (p < now.length && p < next.length && now[p] === next[p]) p++;
    let s = 0;
    while (s < now.length - p && s < next.length - p && now.at(-1 - s) === next.at(-1 - s)) s++;
    v.dispatch({
      changes: { from: p, to: now.length - s, insert: next.slice(p, next.length - s) },
      annotations: [REMOTE.of(true), Transaction.addToHistory.of(false)],
    });
  }, []);
  const applyRemote = useCallback(
    (changes: ChangeSet, text: string) => {
      if (under) {
        const moved = where.current ? relocateTopic(full.current, text, where.current) : null;
        full.current = text;
        where.current = moved;
        setGone(moved === null);
        return;
      }
      applySection(changes, text);
    },
    [under, applySection],
  );
  const flow = useSaveFlow({
    api,
    note,
    getText,
    applyRemote,
    manual: true,
    ...(onStatus
      ? { onStatus: (status: SyncStatus, message: string | null) => onStatus(status, message) }
      : {}),
  });
  const flowRef = useRef(flow);
  useLayoutEffect(() => {
    flowRef.current = flow;
  });

  // A restored draft is this flow's base (its own baseRev: the server's three-way merge decides).
  useEffect(() => {
    if (!restored) return;
    flowRef.current.adoptDraft(restored);
    // Only in memory: stored now, or Save again and Discard show (HC).
    if (unkept) flowRef.current.keepDraft();
    // Once per mount.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  // The toolbar: every action; the link picker is online-only.
  const online = useOnline();
  const tags = useMemo(
    () =>
      index
        ? [...new Set(index.nodes.flatMap((n) => n.tags))].sort((a, b) => a.localeCompare(b))
        : NO_TAGS,
    [index],
  );
  const isReadOnly = useCallback(() => flowRef.current.current().readOnly, []);
  const fromPicker = useCreateFromPicker({ api, online, claimStatus, openFile: note.file });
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
    ...(viewed ? { viewed } : {}),
    createNote: fromPicker.createNote,
    ...(online ? {} : { actions: OFFLINE_ACTIONS }),
    headingOnly: true,
    newEntry: under,
    docked: true,
  });
  const { openLink, mapTrigger, trackFocus, closePicker } = toolbar;
  const actionRef = useRef(toolbar.onAction);
  useLayoutEffect(() => {
    actionRef.current = toolbar.onAction;
  });
  // Dropping offline with the link picker open closes it (it is online-only),
  // but not under the New note sheet: the picker inserts that note's link.
  const pickerOpen = toolbar.picker !== null;
  const { creating } = fromPicker;
  useEffect(() => {
    if (!online && pickerOpen && !creating) closePicker();
  }, [online, pickerOpen, creating, closePicker]);
  const onlineRef = useRef(online);
  useLayoutEffect(() => {
    onlineRef.current = online;
  });

  const [busy, setBusy] = useState(false);
  const mounted = useRef(true);
  const fallbackRef = useRef(onFallback);
  useLayoutEffect(() => {
    fallbackRef.current = onFallback;
  });
  // The text this device could not keep goes to the shell when the field
  // goes away (a route change, the tab bar): after the save flow's own
  // unmount flush tried storage once more (round 3, HC).
  useEffect(() => {
    mounted.current = true;
    // The field holds it again.
    fallbackRef.current?.(null);
    return () => {
      mounted.current = false;
      const f = flowRef.current;
      fallbackRef.current?.(f.current().draftFailed ? f.snapshot() : null);
    };
  }, []);
  const held = flow.draftFailed || busy;
  const blocked = under && (problem !== null || gone);
  useEffect(() => {
    onHeld?.(held);
    return () => onHeld?.(false);
  }, [held, onHeld]);
  const save = useCallback(() => {
    const f = flowRef.current;
    if (under && f.current().status.kind !== 'conflict' && blocked) return;
    if (f.current().status.kind === 'conflict') {
      // Close (or Save again when the draft was not kept): only once this
      // device holds the conflict draft.
      if (f.keepDraft()) onClose({ kind: 'kept', conflict: true });
      return;
    }
    setBusy(true);
    void f.saveNow().then(() => {
      // Settled after the field went away: the shell holds what storage could not.
      if (!mounted.current) {
        const live = f.current();
        fallbackRef.current?.(
          live.draftFailed && live.status.kind !== 'saved' ? f.snapshot() : null,
        );
      }
      setBusy(false);
      // A conflict stays open, so it is seen. Saved closes with the text; a
      // draft that could not be sent closes kept (Today then points to it),
      // unless this device could not keep it: then the field is its only copy.
      const live = f.current();
      if (live.status.kind === 'saved') onClose({ kind: 'saved', text: getText() });
      else if (live.status.kind !== 'conflict' && !live.draftFailed) {
        onClose({ kind: 'kept', conflict: false });
      }
    });
  }, [getText, onClose, under, blocked]);
  /** Cancel, or the explicit Discard of a draft this device could not keep. */
  const discard = () => {
    const f = flowRef.current;
    // Refused while a save is in flight (its text may be pushed), and for a
    // kept conflict draft: stay open.
    if (!f.discardDraft({ rev: note.rev, text: note.text })) return;
    full.current = note.text;
    discarded.current = true;
    onClose({ kind: 'discarded' });
  };
  const cancel = () => {
    const live = flowRef.current.current();
    // A conflict draft stays until the conflict view (batch 10): Close only
    // closes, once the draft is kept on this device.
    if (live.readOnly || live.conflictId !== null) save();
    else discard();
  };

  useEffect(() => {
    if (!host.current) return;
    const v = new EditorView({
      parent: host.current,
      state: createEditorState(initial, {
        // `[[` and Mod-k: only with a connection (the picker searches the index).
        onLink: (q, at) => {
          if (onlineRef.current) openLink(q, at);
        },
        // A phone's bar is over the page: the cursor line stays above it.
        barHeight: ACCESSORY_BAR_HEIGHT + 8,
        onSave: () => save(),
        ...(under ? { onHeading: (id: 'headingDown' | 'headingUp') => actionRef.current(id) } : {}),
        extra: [
          under ? entryLevel.of(levelUnder(target)) : sectionHeading,
          editable.current.of(editableExt(!flowRef.current.readOnly)),
          // Highest: the shared setup labels the field "Note text"; this one names the heading.
          Prec.highest(
            EditorView.contentAttributes.of({
              'aria-label': under ? `Add under ${name}` : `Edit “${name}”`,
            }),
          ),
        ],
      }),
      dispatchTransactions(trs, ed) {
        ed.update(trs);
        lastField.current = ed.state.doc.toString();
        // Server text folded in while the picker is open moves the typed `[[`.
        if (trs.some((t) => t.docChanged)) mapTrigger(trs);
        if (trs.some((t) => t.docChanged)) setLevel(levelOf(ed.state.doc.line(1).text));
        if (under && trs.some((t) => t.docChanged))
          setProblem(underProblem(ed.state.doc.toString(), levelUnder(target)));
        if (trs.some((t) => t.docChanged && !t.annotation(REMOTE))) flowRef.current.onChange();
      },
    });
    view.current = v;
    const untrackFocus = trackFocus(v);
    v.dispatch({ selection: { anchor: v.state.doc.line(1).to } });
    if (visible) v.focus();
    v.dom.closest('form')?.scrollIntoView?.({ block: 'nearest' });
    return () => {
      untrackFocus();
      lastField.current = v.state.doc.toString();
      view.current = null;
      v.destroy();
    };
    // Once per mount.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  // tasks.md 3.2: once a host that kept this hidden reveals it, give the
  // field its deferred focus (the dispatch above already ran).
  useEffect(() => {
    if (!visible) return;
    const v = view.current;
    if (v && !v.hasFocus) v.focus();
  }, [visible]);

  // Read-only while a save is out too: what it sends is what closes the field.
  useEffect(() => {
    view.current?.dispatch({
      effects: editable.current.reconfigure(editableExt(!flow.readOnly && !busy)),
    });
  }, [flow.readOnly, busy]);

  // A phone's bar is fixed over the bottom of the page: room under the page, so
  // the last lines scroll clear of it and the keyboard. On the body, so nothing
  // on screen moves when the keyboard comes and goes.
  const { showDocked, keyboardHeight } = toolbar;
  useEffect(() => {
    if (!showDocked) return;
    document.body.style.paddingBottom = `${keyboardHeight + ACCESSORY_BAR_HEIGHT + 16}px`;
    return () => {
      document.body.style.paddingBottom = '';
    };
  }, [showDocked, keyboardHeight]);
  // Full screen, where Quick Add has it: a touch device below 1024 px.
  const wide = useWide();
  const expandable = showDocked && !wide;
  const { full: fullScreen, frameRef, toggle } = useFullScreen(expandable);
  // The text's room changed: the caret back into view, once.
  const wasFull = useRef(false);
  useEffect(() => {
    if (wasFull.current === fullScreen) return;
    wasFull.current = fullScreen;
    view.current?.dispatch({ scrollIntoView: true });
  }, [fullScreen]);

  const conflict = flow.status.kind === 'conflict';
  const messageId = useId();
  const label = under ? `Add under ${name}` : `Edit “${name}”`;
  const shown =
    under && problem !== null && problem !== 'empty-text' && problem !== 'empty-heading'
      ? JOURNAL_PROBLEMS[problem as keyof typeof JOURNAL_PROBLEMS]
      : null;
  // In the header as Quick Add's; in the bar tighter, beside Full screen.
  const pad = (tight: string) => (!expandable ? '' : fullScreen ? COMPACT : tight);
  const quiet = flow.draftFailed ? (
    <Button variant="quiet" className={pad(TIGHT_QUIET)} onClick={discard} disabled={busy}>
      Discard
    </Button>
  ) : (
    <Button variant="quiet" className={pad(TIGHT_QUIET)} onClick={cancel} disabled={busy}>
      {conflict ? 'Close' : 'Cancel'}
    </Button>
  );
  const primary =
    conflict && !flow.draftFailed ? (
      <a
        href={conflictHref(note.id, flow.conflictId)}
        className="inline-flex min-h-11 items-center rounded-md bg-accent px-4 type-ui text-on-accent no-underline"
      >
        Open the conflict
      </a>
    ) : (
      <Button
        type="submit"
        variant="primary"
        className={pad(TIGHT_PRIMARY)}
        disabled={busy || blocked}
      >
        {busy ? 'Saving…' : flow.draftFailed ? 'Save again' : under ? 'Add' : 'Save'}
      </Button>
    );
  // Full screen has them in its header; the bar keeps the way back.
  const actionsRow = (
    <div data-section-actions="" className={`${ACTIONS_ROW} ${expandable ? 'gap-0!' : ''}`}>
      {expandable && (
        <ExpandButton full={fullScreen} backLabel="Back to the page" onClick={toggle} />
      )}
      {!fullScreen && quiet}
      {!fullScreen && primary}
    </div>
  );
  return (
    // In the section's own place and at its indent: the text is the only thing
    // that changes, and a rule at its left is the only chrome.
    <form
      ref={(el) => {
        frameRef.current = el;
      }}
      data-full-screen={fullScreen || undefined}
      role={fullScreen ? 'dialog' : undefined}
      aria-modal={fullScreen || undefined}
      onKeyDown={(e) => {
        // A modal's way out: Escape in the text goes back to the page. (Not from
        // the bar, which returns to the text, nor from a sheet over the column.)
        if (!fullScreen || e.key !== 'Escape' || e.defaultPrevented) return;
        if (e.target instanceof Element && e.target.closest('[data-editor]')) toggle();
      }}
      data-section-editor
      data-section-editor-kind={under ? 'under' : 'section'}
      aria-label={label}
      style={{ '--section-level': level } as CSSProperties}
      onSubmit={(e) => {
        e.preventDefault();
        // The tag prompt's form is a portal child: its submit bubbles here
        // through React's tree. Only this form's own submit saves.
        if (e.target !== e.currentTarget) return;
        save();
      }}
      className={`section-edit flex flex-col gap-2 ${fullScreen ? FULL_FRAME : ''}`}
    >
      <FullHeader shown={fullScreen} cancel={quiet} title={label} primary={primary} clip />
      {restored && !conflict && (
        <p className="type-ui m-0 flex-none text-muted">Unsaved changes from this device.</p>
      )}
      <EditorToolbar toolbar={toolbar} footer={actionsRow} inline={fullScreen}>
        <div ref={host} data-editor />
        {under && (
          // Always there, so a reason that appears is announced (the field's Add waits for it).
          <p role="status" className="type-ui m-0 flex-none text-muted empty:hidden">
            {shown}
          </p>
        )}
        {gone && (
          <p role="alert" className="type-ui m-0 flex-none text-ink">
            This heading changed on the server, so nothing can be added under it. Copy your text,
            then cancel.
          </p>
        )}
        {flow.draftFailed && (
          <p role="alert" className="type-ui m-0 flex-none text-ink">
            {DRAFT_NOT_KEPT}
          </p>
        )}
        {flow.status.kind === 'not-synced' && flow.message && !flow.draftFailed && (
          <p role="status" className="type-ui m-0 flex-none text-muted">
            {flow.message}
          </p>
        )}
        {conflict && !flow.draftFailed && (
          <p id={messageId} role="alert" className="type-ui m-0 flex-none text-ink">
            {CONFLICT_PLACEHOLDER}
          </p>
        )}
      </EditorToolbar>
      {fromPicker.sheet}
    </form>
  );
}
