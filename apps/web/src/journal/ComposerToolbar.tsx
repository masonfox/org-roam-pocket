/**
 * The formatting toolbar of Today's composers (Quick Add and the subtopic
 * field), on a touch device: the editor's own toolbar (`useEditorToolbar` and
 * `EditorToolbar`: the accessory bar fixed on the keyboard, the link picker,
 * the tag prompt) driven through a textarea adapter. It is a lazy chunk, so
 * Today loads none of it until a composer is used on a touch device.
 *
 * Its actions are the section field's (link, list item, TODO, tag): the
 * composer's text is one heading's text, so no heading moves and no new
 * sibling heading. Offline the link button is left out (the picker needs the
 * index), as in the section field.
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
import type { IndexSnapshot } from '../api/client';
import { useOnline } from '../api/useOnline';
import { SECTION_ACTIONS, type ActionId } from '../editor/commands';
import type { CreateNoteHandler } from '../editor/create-note';
import { EditorToolbar } from '../editor/EditorToolbar';
import { ACCESSORY_BAR_HEIGHT } from '../editor/keyboard';
import { TextareaView } from '../editor/textarea-view';
import { useEditorToolbar } from '../editor/useEditorToolbar';
import type { Viewed } from '../read/recent';
import { liftOntoBar } from './dock-lift';
import { SECTION_CREATE_UNAVAILABLE } from './SectionEditor';

const noCreate: CreateNoteHandler = () =>
  Promise.resolve({ kind: 'unavailable', message: SECTION_CREATE_UNAVAILABLE });
const NO_TAGS: readonly string[] = [];
const OFFLINE_ACTIONS: readonly ActionId[] = SECTION_ACTIONS.filter((a) => a !== 'link');

export interface ComposerToolbarProps {
  /** The composer's text field. */
  field: RefObject<HTMLTextAreaElement | null>;
  /** Its text (the shell's state) and how to change it. */
  text: string;
  onText: (text: string) => void;
  /** Its send is out: nothing changes the text. */
  readOnly: boolean;
  /** The day's note (left out of the link picker's results); empty when it has none yet. */
  noteId: string;
  file: string;
  index: IndexSnapshot | null;
  indexError: boolean;
  onRetryIndex: () => void;
  viewed?: readonly Viewed[] | undefined;
  /**
   * A fixed element resting at the bottom of the page (Quick Add's dock):
   * while `liftDock` is true it is lifted onto the bar, which sits on the
   * keyboard, so the bar never covers it. Anchored like the bar itself.
   * `liftDock` is the host's reading of the field's focus (it lets go only
   * once a press on the dock is over, so a tap on Add is not lost to a dock
   * that moved under the finger); the bar itself goes with the focus.
   */
  dock?: RefObject<HTMLElement | null> | undefined;
  liftDock?: boolean | undefined;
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
}

export default function ComposerToolbar({
  field,
  text,
  onText,
  readOnly,
  noteId,
  file,
  index,
  indexError,
  onRetryIndex,
  viewed,
  dock,
  liftDock = false,
  footer,
  restsOnTabBar = false,
}: ComposerToolbarProps) {
  const online = useOnline();
  const actions = online ? SECTION_ACTIONS : OFFLINE_ACTIONS;
  const tags = useMemo(
    () =>
      index
        ? [...new Set(index.nodes.flatMap((n) => n.tags))].sort((a, b) => a.localeCompare(b))
        : NO_TAGS,
    [index],
  );
  // What the adapter reads: the latest of each, whatever render it was made in.
  const live = useRef({ text, onText, readOnly });
  useLayoutEffect(() => {
    live.current = { text, onText, readOnly };
  });
  const adapter = useRef<TextareaView | null>(null);
  const view = useRef<ReturnType<TextareaView['asEditorView']> | null>(null);
  const isReadOnly = useCallback(() => live.current.readOnly, []);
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
    createNote: noCreate,
    actions,
    docked: footer !== undefined,
  });
  const { trackFocus, closePicker, showDocked, keyboardHeight } = toolbar;
  const pickerOpen = toolbar.picker !== null;
  useEffect(() => {
    if (!online && pickerOpen) closePicker();
  }, [online, pickerOpen, closePicker]);

  // The adapter lives as long as the toolbar; the field is there from the
  // first render of this component (it is rendered by the composer itself).
  useLayoutEffect(() => {
    const el = field.current;
    if (!el) return;
    const v = new TextareaView({
      field: el,
      text: () => live.current.text,
      readOnly: () => live.current.readOnly,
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
  // The dock rests on the bar while the field has the focus: its bottom is the
  // bar's height, and it follows the keyboard by the same transform as the bar.
  useLayoutEffect(() => {
    const el = dock?.current;
    return el && liftDock ? liftOntoBar(el, restsOnTabBar) : undefined;
  }, [dock, liftDock, restsOnTabBar]);
  // After every render the field shows the text of the last change: put the caret back.
  useLayoutEffect(() => {
    adapter.current?.settle();
  });

  // The bar is fixed over the bottom of the page: room under it, so the field
  // scrolls clear of the bar and the keyboard (as a section field does).
  useEffect(() => {
    if (!showDocked) return;
    document.body.style.paddingBottom = `${keyboardHeight + ACCESSORY_BAR_HEIGHT + 16}px`;
    return () => {
      document.body.style.paddingBottom = '';
    };
  }, [showDocked, keyboardHeight]);
  // As the typed text grows (or the keyboard opens), the field's end stays above the bar.
  useEffect(() => {
    const el = field.current;
    const vv = window.visualViewport;
    if (!showDocked || !vv || !el || document.activeElement !== el) return;
    const over =
      el.getBoundingClientRect().bottom - (vv.offsetTop + vv.height - ACCESSORY_BAR_HEIGHT - 8);
    if (over > 0) window.scrollBy(0, over);
  }, [showDocked, keyboardHeight, text, field]);

  return (
    <EditorToolbar toolbar={toolbar} chips footer={footer} restsOnTabBar={restsOnTabBar}>
      {null}
    </EditorToolbar>
  );
}
