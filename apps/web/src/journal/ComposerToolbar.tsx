/**
 * The formatting toolbar of Today's composers (Quick Add and the subtopic
 * field), on a touch device: the editor's own toolbar (`useEditorToolbar` and
 * `EditorToolbar`: the accessory bar fixed on the keyboard, the link picker,
 * the tag prompt) driven through a textarea adapter. It is a lazy chunk, so
 * Today loads none of it until a composer is used on a touch device.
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
import { OFFLINE_ACTIONS } from '../editor/commands';
import { EditorToolbar } from '../editor/EditorToolbar';
import { ACCESSORY_BAR_HEIGHT } from '../editor/keyboard';
import { TextareaView } from '../editor/textarea-view';
import { useEditorToolbar } from '../editor/useEditorToolbar';
import type { Viewed } from '../read/recent';
import type { ClaimStatus } from '../sync/status-owner';

const NO_TAGS: readonly string[] = [];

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
  const live = useRef({ text, onText, readOnly, level });
  useLayoutEffect(() => {
    live.current = { text, onText, readOnly, level };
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
  const { trackFocus, closePicker, showDocked, keyboardHeight } = toolbar;
  const pickerOpen = toolbar.picker !== null;
  const { creating } = fromPicker;
  // Not under the New note sheet: the picker inserts that note's link.
  useEffect(() => {
    if (!online && pickerOpen && !creating) closePicker();
  }, [online, pickerOpen, creating, closePicker]);

  // The adapter lives as long as the toolbar; the field is there from the
  // first render of this component (it is rendered by the composer itself).
  useLayoutEffect(() => {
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
    return () => {
      untrack();
      adapter.current = null;
      view.current = null;
    };
  }, [field, trackFocus]);
  // After every render the field shows the text of the last change: put the caret back.
  useLayoutEffect(() => {
    adapter.current?.settle();
  });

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
      >
        {null}
      </EditorToolbar>
      {fromPicker.sheet}
    </>
  );
}
