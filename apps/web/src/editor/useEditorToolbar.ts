import { Transaction } from '@codemirror/state';
import type { EditorView } from '@codemirror/view';
import {
  useCallback,
  useEffect,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
  type FocusEvent as ReactFocusEvent,
  type KeyboardEvent,
  type RefObject,
} from 'react';
import type { IndexSnapshot } from '../api/client';
import type { SheetAnchor } from '../components/Sheet';
import type { Viewed } from '../read/recent';
import { addTag, runAction, runTransform, type ActionId } from './commands';
import type { CreateNoteHandler } from './create-note';
import { useKeyboardInset, useKeyboardOpen } from './keyboard';
import {
  editLink,
  insertLink,
  linkEditAt,
  selectionDescription,
  type LinkEdit,
  type LinkEditChange,
  type LinkTarget,
  type LinkTrigger,
} from './link-insert';
import { recentAndRelated, type PickerRow } from './picker-model';

/** The toast when the ID lock refuses a picked link (review decision 55). */
export const LINK_IN_ID_LINE = "Links can't go in the ID line";
/** The toast when an edit of a link could not be applied (the lock refused it, or the link moved). */
export const LINK_NOT_CHANGED = "Couldn't change that link";
/** The toast for H− or H+ on a new entry's first line. */
export const ENTRY_LEVEL_FIXED = "The first line's level is set when it is added";

/** The open link picker: its initial query, where it sits, and its "Recent and related" rows. */
interface PickerOpen {
  query: string;
  anchor: SheetAnchor | null;
  /**
   * The context it opened in (editor text, device time, Recent store): its
   * "Recent and related" rows are worked out from it against the index
   * snapshot, again when the snapshot arrives or changes while it is open.
   */
  text: string;
  now: Date;
  viewed: readonly Viewed[];
  /** Text was selected when it opened (a web link's description; no Text field). */
  hasSelection: boolean;
  /** The link under the cursor: the picker is then the "Edit link" sheet. */
  edit: LinkEdit | null;
}

const NO_VIEWED: readonly Viewed[] = [];

/** The accessory bar's wrapper (see `EditorToolbar`): focus moving into it keeps the bar. */
const BAR_HOST_SELECTOR = '[data-accessory-bar-host]';

export interface EditorToolbarOptions {
  /** The editor the toolbar acts on (null until mounted). */
  view: RefObject<EditorView | null>;
  /** The live read-only state (a conflict); read when an action runs. */
  isReadOnly: () => boolean;
  /** The same, as render state: the sheets close while it is true. */
  readOnly: boolean;
  /** A conflict hides the toolbar. */
  conflict: boolean;
  /** The note being edited: left out of the picker's results. */
  noteId: string;
  file: string;
  /** Existing tags (index snapshot), suggested by the tag prompt. */
  tags: readonly string[];
  index?: IndexSnapshot | null;
  indexError?: boolean;
  onRetryIndex?: () => void;
  viewed?: readonly Viewed[];
  createNote?: CreateNoteHandler;
  now?: () => Date;
  /** The actions on offer (all when omitted). Offline fields pass `OFFLINE_ACTIONS`. */
  actions?: readonly ActionId[];
  /**
   * A tag never goes to `#+filetags:`: with no heading line in the text,
   * nothing changes. Set by a section field.
   */
  headingOnly?: boolean;
  /**
   * A composer or Add under: the first line is the new heading, whose level is
   * not in the text, so H− and H+ there only say so.
   */
  newEntry?: boolean;
  /**
   * A section field: on a phone its bar (with Save and Cancel) is shown
   * whether or not the text has focus.
   */
  docked?: boolean;
}

export type EditorToolbarState = ReturnType<typeof useEditorToolbar>;

/**
 * Everything the editing toolbar needs, in one place: the action handler
 * (`onAction`), the link picker and the tag prompt it opens, the toast for a
 * refused link, and the choice between the accessory bar (on-screen keyboard)
 * and the inline toolbar. `EditorToolbar` renders it. The editor host wires in
 * `openLink` (its `[[` and `Mod-k` triggers), `mapTrigger` (its transactions)
 * and `trackFocus` (its mount).
 */
export function useEditorToolbar({
  view,
  isReadOnly,
  readOnly,
  conflict,
  noteId,
  file,
  tags,
  index = null,
  indexError = false,
  onRetryIndex,
  viewed = NO_VIEWED,
  createNote,
  now = () => new Date(),
  actions,
  headingOnly = false,
  newEntry = false,
  docked = false,
}: EditorToolbarOptions) {
  const [picker, setPicker] = useState<PickerOpen | null>(null);
  /** The typed `[[` and query a pick replaces, mapped through later changes. */
  const trigger = useRef<LinkTrigger | null>(null);
  /** The link an edit replaces, mapped through later changes like the trigger. */
  const editing = useRef<LinkEdit | null>(null);
  /** Give the editor focus back once the picker has closed. */
  const refocus = useRef(false);
  const pickerInputs = useRef({ viewed, now });
  useLayoutEffect(() => {
    pickerInputs.current = { viewed, now };
  });
  const [tagOpen, setTagOpen] = useState(false);
  const [toast, setToast] = useState<string | null>(null);
  /** Focus is in the editor text or in the accessory bar (C22). */
  const [focused, setFocused] = useState(false);
  const keyboard = useKeyboardOpen();
  // The keyboard's height, not the bar's `bottom`: the bar follows the visual
  // viewport as it pans, but the editor's room and its scroll must not (a pan
  // re-scrolling the editor moved the viewport again: the bar bounced).
  const keyboardHeight = useKeyboardInset();

  /**
   * Opens the link picker (Link button, `Mod-k`, `[[`). The editor keeps its
   * selection; focus moves to the picker's field. On wide screens the picker
   * sits at the cursor. The Link button and `Mod-k` with the cursor inside an
   * existing bracket link open the "Edit link" sheet for it instead.
   */
  const openLink = useCallback(
    (query: string, at: LinkTrigger | null) => {
      const v = view.current;
      if (!v || isReadOnly()) return;
      const inputs = pickerInputs.current;
      trigger.current = at;
      const link = at === null && query === '' ? linkEditAt(v.state) : null;
      editing.current = link ? { ...link } : null;
      // Selected text (Link button, Mod-k) is the starting query, as Emacs'
      // org-roam-node-insert starts from the region (review decision 54).
      const start = at === null && query === '' ? (selectionDescription(v.state) ?? '') : query;
      let anchor: SheetAnchor | null = null;
      try {
        const c = v.coordsAtPos(v.state.selection.main.head);
        if (c) anchor = { left: c.left, top: c.top, bottom: c.bottom };
      } catch {
        anchor = null;
      }
      setPicker({
        query: start,
        anchor,
        text: v.state.doc.toString(),
        now: inputs.now(),
        viewed: inputs.viewed,
        hasSelection: at === null && !v.state.selection.main.empty,
        edit: link,
      });
    },
    [view, isReadOnly],
  );
  const indexNodes = index?.nodes ?? null;
  const related = useMemo<PickerRow[]>(
    () =>
      picker && indexNodes
        ? recentAndRelated({
            nodes: indexNodes,
            viewed: picker.viewed,
            noteId,
            file,
            text: picker.text,
            now: picker.now,
          })
        : [],
    [picker, indexNodes, noteId, file],
  );
  const closePicker = useCallback(() => {
    trigger.current = null;
    editing.current = null;
    refocus.current = true;
    setPicker(null);
  }, []);
  const pickLink = useCallback(
    (target: LinkTarget) => {
      const v = view.current;
      // The flow may have turned read-only since the picker opened.
      if (v && !isReadOnly() && !insertLink(v, target, trigger.current)) {
        // Refused by the ID lock: say why instead of closing silently.
        setToast(LINK_IN_ID_LINE);
      }
      closePicker();
    },
    [view, isReadOnly, closePicker],
  );
  const pickEdit = useCallback(
    (change: LinkEditChange) => {
      const v = view.current;
      const at = editing.current;
      // The flow may have turned read-only since the sheet opened.
      if (v && at && !isReadOnly() && !editLink(v, at, change)) setToast(LINK_NOT_CHANGED);
      closePicker();
    },
    [view, isReadOnly, closePicker],
  );
  // After the picker's sheet has handed focus back (its cleanup runs first).
  useEffect(() => {
    if (picker !== null || !refocus.current) return;
    refocus.current = false;
    view.current?.focus();
  }, [picker, view]);

  const pickTag = useCallback(
    (tag: string) => {
      setTagOpen(false);
      const v = view.current;
      // The flow may have turned read-only since the prompt opened.
      if (v && !isReadOnly()) {
        runTransform(v, addTag(tag, { headingOnly }));
        v.focus();
      }
    },
    [view, isReadOnly, headingOnly],
  );

  const onAction = useCallback(
    (id: ActionId) => {
      const v = view.current;
      if (!v || isReadOnly()) return;
      if (actions && !actions.includes(id)) return;
      if (
        newEntry &&
        (id === 'headingDown' || id === 'headingUp') &&
        v.state.doc.lineAt(v.state.selection.main.head).number === 1
      ) {
        setToast(ENTRY_LEVEL_FIXED);
        return;
      }
      runAction(v, id, { onLink: () => openLink('', null), onTag: () => setTagOpen(true) });
    },
    [view, isReadOnly, openLink, actions, newEntry],
  );

  /** Moves the typed `[[` through changes folded in while the picker is open. */
  const mapTrigger = useCallback((trs: readonly Transaction[]) => {
    const at = trigger.current;
    const link = editing.current;
    for (const t of trs) {
      if (at) {
        at.from = t.changes.mapPos(at.from, 1);
        at.to = t.changes.mapPos(at.to, -1);
      }
      if (link) {
        link.from = t.changes.mapPos(link.from, 1);
        link.to = t.changes.mapPos(link.to, -1);
      }
    }
  }, []);

  const onBarBlur = useCallback(
    (e: ReactFocusEvent<HTMLDivElement>) => {
      const to = e.relatedTarget;
      const inside =
        to instanceof Node && (e.currentTarget.contains(to) || view.current?.contentDOM === to);
      if (!inside) setFocused(false);
    },
    [view],
  );
  const onBarKeyDown = useCallback(
    (e: KeyboardEvent<HTMLDivElement>) => {
      if (e.key !== 'Escape') return;
      e.preventDefault();
      view.current?.focus();
    },
    [view],
  );

  /** Tracks focus in the editor text (and the bar); returns its cleanup. */
  const trackFocus = useCallback((v: EditorView) => {
    const onFocus = () => setFocused(true);
    // Tabbing from the text into the accessory bar keeps the bar (C22).
    const onBlur = (e: FocusEvent) => {
      const to = e.relatedTarget;
      if (to instanceof Element && to.closest(BAR_HOST_SELECTOR)) return;
      setFocused(false);
    };
    v.contentDOM.addEventListener('focus', onFocus);
    v.contentDOM.addEventListener('blur', onBlur);
    // A host that mounts after its field took the focus (a lazy composer
    // toolbar) must not wait for the next focus to show the bar.
    if (v.contentDOM.ownerDocument.activeElement === v.contentDOM) onFocus();
    return () => {
      v.contentDOM.removeEventListener('focus', onFocus);
      v.contentDOM.removeEventListener('blur', onBlur);
    };
  }, []);

  const showBar = !docked && !conflict && focused && keyboard;
  // A section field's bar: up whenever the phone layout is in use (not tied to
  // focus: the picker and the tag prompt blur the text and must not unmount it).
  const showDocked = docked && keyboard;
  // The inline toolbar whenever no on-screen keyboard is in use (wide screens,
  // and narrow desktop windows too); the accessory bar with the keyboard.
  const showInline = !conflict && !keyboard;

  // Once the bar and the room below it are in place, bring the cursor line back above the bar.
  useEffect(() => {
    if (!showBar) return;
    // After the padding is laid out (next frame), scroll the cursor line into view.
    const raf = requestAnimationFrame(() => view.current?.dispatch({ scrollIntoView: true }));
    return () => cancelAnimationFrame(raf);
  }, [showBar, keyboardHeight, view]);

  return {
    actions,
    onAction,
    openLink,
    mapTrigger,
    trackFocus,
    showBar,
    showDocked,
    showInline,
    conflict,
    keyboardHeight,
    onBarBlur,
    onBarKeyDown,
    readOnly,
    picker,
    related,
    indexNodes,
    indexError,
    onRetryIndex,
    createNote,
    noteId,
    tags,
    tagOpen,
    setTagOpen,
    pickLink,
    pickEdit,
    closePicker,
    pickTag,
    toast,
    setToast,
  };
}
