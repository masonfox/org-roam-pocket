/**
 * The formatting toolbar of Today's composers ("Add to today…" and the
 * subtopic field): the editor's own toolbar (`useEditorToolbar` and
 * `EditorToolbar`: the accessory bar on a touch device, else the inline
 * toolbar, the link picker, the tag prompt) driven through a textarea adapter.
 * Typing `[[` opens the picker, and so does `Mod-k` without a touch keyboard.
 * It is a lazy chunk: a touch device loads it once a composer is used, any
 * other once Today is shown.
 *
 * Every action is offered. The first line is the new heading, so H− and H+
 * there only say its level is set on adding. Offline the link button is left
 * out (the picker needs the index), as in the section field.
 */
import {
  useCallback,
  useEffect,
  useLayoutEffect,
  useMemo,
  useRef,
  type ReactNode,
  type RefObject,
} from 'react';
import type { IndexSnapshot, NotesApi } from '../api/client';
import { useOnline } from '../api/useOnline';
import { useCreateFromPicker } from '../create/useCreateFromPicker';
import { isMacPlatform, OFFLINE_ACTIONS } from '../editor/commands';
import { EditorToolbar } from '../editor/EditorToolbar';
import { ACCESSORY_BAR_HEIGHT } from '../editor/keyboard';
import { linkQueryAfterInput } from '../editor/link-trigger';
import { TextareaView, virtualHeading } from '../editor/textarea-view';
import { useEditorToolbar } from '../editor/useEditorToolbar';
import type { Viewed } from '../read/recent';
import type { ClaimStatus } from '../sync/status-owner';

const NO_TAGS: readonly string[] = [];
/** The only shortcut a composer binds: `Mod-Enter` sends, and Alt-arrows move by word. */
const SHORTCUTS = ['link'] as const;

/**
 * Opens the picker if the last `length` characters typed into `el` completed a
 * `[[`: the picked link then replaces the `[[` and what followed it.
 */
function openTyped(
  el: HTMLTextAreaElement,
  length: number,
  level: number,
  open: (query: string, at: { from: number; to: number }) => void,
) {
  const head = el.selectionStart;
  const line = el.value.slice(el.value.lastIndexOf('\n', head - 1) + 1, head);
  const query = linkQueryAfterInput(line, length);
  if (query === null) return;
  const at = head + virtualHeading(level).length;
  open(query, { from: at - query.length - 2, to: at });
}

export interface ComposerToolbarProps {
  api: NotesApi;
  /** The shell's status claim (one create at a time). */
  claimStatus?: ClaimStatus | undefined;
  /** The composer's text field. */
  field: RefObject<HTMLTextAreaElement | null>;
  /** Its text (the shell's state) and how to change it. */
  text: string;
  onText: (text: string) => void;
  /** Its send is out: nothing changes the text. */
  readOnly: boolean;
  /** The stars its heading will have: 1 for a topic, more for a subtopic. */
  level?: number;
  /** The day's note (left out of the link picker's results); empty when it has none yet. */
  noteId: string;
  file: string;
  index: IndexSnapshot | null;
  indexError: boolean;
  onRetryIndex: () => void;
  viewed?: readonly Viewed[] | undefined;
  /**
   * The subtopic composer's Cancel and Add, at the end of the bar (as a section
   * field's). The bar is then up for as long as the composer is open, and the
   * page keeps the field above it.
   */
  footer?: ReactNode;
  /**
   * Today's own tab bar still shows beneath every composer (section-actions'
   * fix): passed straight through to `EditorToolbar`/`AccessoryBar`, so the
   * bar rests above it once the real on-screen keyboard is down, instead of
   * covering it (`useKeyboardOpen()` is true from the coarse pointer alone,
   * with or without a real keyboard).
   */
  restsOnTabBar?: boolean;
  /** The bar is a row of its host's column (Quick Add's), which keeps the field
   * clear of it, so nothing here scrolls or pads the page. */
  framed?: boolean;
  /** No touch keyboard: `Mod-k` opens the link picker, and Link says so. */
  shortcuts?: boolean;
}

export default function ComposerToolbar({
  api,
  claimStatus,
  field,
  text,
  onText,
  readOnly,
  level = 1,
  noteId,
  file,
  index,
  indexError,
  onRetryIndex,
  viewed,
  footer,
  restsOnTabBar = false,
  framed = false,
  shortcuts = false,
}: ComposerToolbarProps) {
  const online = useOnline();
  const tags = useMemo(
    () =>
      index
        ? [...new Set(index.nodes.flatMap((n) => n.tags))].sort((a, b) => a.localeCompare(b))
        : NO_TAGS,
    [index],
  );
  // What the adapter reads: the latest of each, whatever render it was made in.
  const live = useRef({ text, onText, readOnly, level, online, shortcuts });
  useLayoutEffect(() => {
    live.current = { text, onText, readOnly, level, online, shortcuts };
  });
  const adapter = useRef<TextareaView | null>(null);
  const view = useRef<ReturnType<TextareaView['asEditorView']> | null>(null);
  const isReadOnly = useCallback(() => live.current.readOnly, []);
  const fromPicker = useCreateFromPicker({ api, online, claimStatus, openFile: file });
  const toolbar = useEditorToolbar({
    view,
    isReadOnly,
    readOnly,
    conflict: false,
    noteId,
    file,
    tags,
    index,
    indexError,
    onRetryIndex,
    ...(viewed ? { viewed } : {}),
    createNote: fromPicker.createNote,
    ...(online ? {} : { actions: OFFLINE_ACTIONS }),
    newEntry: true,
    docked: footer !== undefined,
  });
  const { trackFocus, closePicker, showDocked, keyboardHeight, openLink, onAction } = toolbar;
  const act = useRef({ openLink, onAction });
  useLayoutEffect(() => {
    act.current = { openLink, onAction };
  });
  /** Characters just typed that hold a `[`, until the field's text is read again. */
  const typed = useRef(0);
  const pickerOpen = toolbar.picker !== null;
  const { creating } = fromPicker;
  // Not under the New note sheet: the picker inserts that note's link.
  useEffect(() => {
    if (!online && pickerOpen && !creating) closePicker();
  }, [online, pickerOpen, creating, closePicker]);

  // The adapter lives as long as the toolbar. Not a layout effect: without a
  // touch keyboard the toolbar is above its field, whose ref is set after this
  // component's layout effects run.
  useEffect(() => {
    const el = field.current;
    if (!el) return;
    const v = new TextareaView({
      field: el,
      text: () => live.current.text,
      readOnly: () => live.current.readOnly,
      level: () => live.current.level,
      setText: (t) => live.current.onText(t),
    });
    adapter.current = v;
    view.current = v.asEditorView();
    const untrack = trackFocus(view.current);
    // Typed text only (never a paste or a drop), as the editor's `[[` trigger.
    // The picker opens once the field's text is the shell's (below).
    const onInput = (e: Event) => {
      const { data, inputType, isComposing } = e as InputEvent;
      const text =
        inputType === 'insertText' || inputType === 'insertReplacementText' ? data : null;
      typed.current = !isComposing && text?.includes('[') ? text.length : 0;
    };
    const onCompositionEnd = (e: CompositionEvent) => {
      const { online: connected, level: stars } = live.current;
      if (connected && e.data.includes('['))
        openTyped(el, e.data.length, stars, act.current.openLink);
    };
    const onKeyDown = (e: KeyboardEvent) => {
      if (!live.current.shortcuts || e.isComposing) return;
      const mac = isMacPlatform();
      if (!(mac ? e.metaKey : e.ctrlKey) || (mac ? e.ctrlKey : e.metaKey)) return;
      if (e.altKey || e.shiftKey || e.key.toLowerCase() !== 'k') return;
      // Offline too, where there is no link button: never the browser's own.
      e.preventDefault();
      act.current.onAction('link');
    };
    el.addEventListener('input', onInput);
    el.addEventListener('compositionend', onCompositionEnd);
    el.addEventListener('keydown', onKeyDown);
    return () => {
      el.removeEventListener('input', onInput);
      el.removeEventListener('compositionend', onCompositionEnd);
      el.removeEventListener('keydown', onKeyDown);
      untrack();
      adapter.current = null;
      view.current = null;
    };
  }, [field, trackFocus]);
  // After every render the field shows the text of the last change: put the caret back.
  useLayoutEffect(() => {
    adapter.current?.settle();
  });
  // After the one above, so the trigger reads the text that was typed.
  useLayoutEffect(() => {
    const length = typed.current;
    typed.current = 0;
    // The adapter's element: a toolbar above its field runs this while the
    // field's ref is between renders (null).
    const el = adapter.current?.contentDOM as HTMLTextAreaElement | undefined;
    const { online: connected, level: stars } = live.current;
    if (el && connected && length > 0) openTyped(el, length, stars, act.current.openLink);
  }, [text]);

  // The bar is fixed over the bottom of the page: room under it, so the field
  // scrolls clear of the bar and the keyboard (as a section field does).
  useEffect(() => {
    if (!showDocked || framed) return;
    document.body.style.paddingBottom = `${keyboardHeight + ACCESSORY_BAR_HEIGHT + 16}px`;
    return () => {
      document.body.style.paddingBottom = '';
    };
  }, [showDocked, keyboardHeight, framed]);
  // As the typed text grows (or the keyboard opens), the field's end stays above the bar.
  useEffect(() => {
    const el = field.current;
    const vv = window.visualViewport;
    if (framed || !showDocked || !vv || !el || document.activeElement !== el) return;
    const over =
      el.getBoundingClientRect().bottom - (vv.offsetTop + vv.height - ACCESSORY_BAR_HEIGHT - 8);
    if (over > 0) window.scrollBy(0, over);
  }, [showDocked, keyboardHeight, text, field, framed]);

  return (
    <>
      <EditorToolbar
        toolbar={toolbar}
        chips
        footer={footer}
        restsOnTabBar={restsOnTabBar}
        inline={framed}
        {...(shortcuts ? { shortcuts: SHORTCUTS } : {})}
      >
        {null}
      </EditorToolbar>
      {fromPicker.sheet}
    </>
  );
}
