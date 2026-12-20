import { useRef, type PointerEvent, type MouseEvent } from 'react';
import type { Extension } from '@codemirror/state';
import { EditorView, ViewPlugin } from '@codemirror/view';
import { Icon } from '../components/icons';
import { actionsFor, shortcutText, type ActionId, type ActionMeta } from './commands';
import { useKeyboardAnchor } from './bar-anchor';
import { keyboardInset } from './keyboard';

// The keyboard and viewport readings live in ./keyboard (no CodeMirror), so
// Today can use them without the editor's chunk.
export {
  barBottom,
  KEYBOARD_THRESHOLD,
  useBarBottom,
  useKeyboardOpen,
  useKeyboardUp,
  useVisualViewportBox,
} from './keyboard';

/**
 * Height of the accessory bar in px: 44px targets, 4px padding above and
 * below, 1px top border. The editor's bottom `scrollMargins` use it so the
 * cursor line stays above the bar.
 */
export const ACCESSORY_BAR_HEIGHT = 53;

/**
 * Editor extension keeping the cursor line above the bar (spec "Bar follows
 * the keyboard"): a bottom scroll margin of the bar's and the keyboard's height, and on every
 * visualViewport resize (keyboard opening) the focused editor scrolls its
 * cursor into view.
 */
export function cursorAboveBar(barHeight = ACCESSORY_BAR_HEIGHT): Extension {
  return [
    // CodeMirror measures margins from the layout viewport's bottom, so the
    // keyboard (layout minus visual viewport) is added to the bar's height.
    // No bar (a section field, whose toolbar is in its card): no margin.
    barHeight > 0
      ? EditorView.scrollMargins.of(() => ({ bottom: barHeight + keyboardInset() }))
      : [],
    ViewPlugin.define((view) => {
      const vv = typeof window === 'undefined' ? undefined : window.visualViewport;
      // Only when the visual viewport's height changes (the keyboard opening,
      // closing or changing height): a pan or a resize that leaves the height
      // alone must not scroll again, or the bar and the page chase each other.
      let lastHeight = vv?.height;
      const onResize = () => {
        if (vv?.height === lastHeight) return;
        lastHeight = vv?.height;
        if (view.hasFocus) view.dispatch({ scrollIntoView: true });
      };
      vv?.addEventListener('resize', onResize);
      return { destroy: () => vv?.removeEventListener('resize', onResize) };
    }),
  ];
}

/** Keeps focus (and the caret) in the editor when a bar button is pressed. */
function keepFocus(e: PointerEvent | MouseEvent) {
  e.preventDefault();
}

interface ActionButtonProps {
  action: ActionMeta;
  onAction: (id: ActionId) => void;
  /** Show the shortcut as a tooltip (inline toolbar). */
  tooltip?: boolean;
  /** Share a row's width equally with its siblings (the docked toolbar). */
  fill?: boolean;
}

/** One action button: at least 44 × 44 px, accessible name, never takes focus from the editor. */
export function ActionButton({
  action,
  onAction,
  tooltip = false,
  fill = false,
}: ActionButtonProps) {
  const shortcut = action.key ? shortcutText(action.key) : undefined;
  return (
    <button
      type="button"
      aria-label={action.name}
      aria-keyshortcuts={action.key ? ariaKeys(action.key) : undefined}
      title={tooltip ? (shortcut ? `${action.name} (${shortcut})` : action.name) : undefined}
      data-action={action.id}
      onPointerDown={keepFocus}
      onMouseDown={keepFocus}
      onClick={() => onAction(action.id)}
      className={`inline-flex min-h-11 min-w-11 ${fill ? 'min-w-0 flex-1' : 'shrink-0'} cursor-pointer items-center justify-center rounded-md border-0 bg-transparent px-2 font-code fs-15 text-ink hover:bg-sunken`}
    >
      {action.id === 'link' ? <Icon name="link" size={22} /> : action.label}
    </button>
  );
}

/** `Mod-Alt-t` → `Control+Alt+T` (aria-keyshortcuts syntax; Mod is Meta on a Mac). */
function ariaKeys(key: string): string {
  const mac = /Mac|iPhone|iPad|iPod/.test(navigator.platform ?? '');
  return key
    .split('-')
    .map((p) => (p === 'Mod' ? (mac ? 'Meta' : 'Control') : p.length === 1 ? p.toUpperCase() : p))
    .join('+');
}

interface AccessoryBarProps {
  onAction: (id: ActionId) => void;
  /** The actions to show (all seven when omitted). */
  actions?: readonly ActionId[] | undefined;
}

/**
 * The keyboard accessory bar (decision record 6.3): the seven actions in a row
 * fixed directly above the on-screen keyboard, following `visualViewport` by a
 * compositor-side transform (`anchorToKeyboard`), not by re-rendering.
 * The editor screen renders it while the editor has focus and
 * `useKeyboardOpen()` is true.
 */
export function AccessoryBar({ onAction, actions }: AccessoryBarProps) {
  const ref = useRef<HTMLDivElement>(null);
  // Position and safe-area padding are written to the element, not rendered
  // from state (see `anchorToKeyboard`), so a pan never re-renders the bar.
  useKeyboardAnchor(ref);
  return (
    <div
      ref={ref}
      role="toolbar"
      aria-label="Formatting"
      data-accessory-bar
      className="fixed inset-x-0 bottom-0 z-30 border-0 border-t border-solid border-border bg-raised pr-safe pl-safe will-change-transform"
    >
      <div className="mx-auto flex max-w-xl items-center justify-between gap-1 overflow-x-auto px-2 py-1">
        {actionsFor(actions).map((a) => (
          <ActionButton key={a.id} action={a} onAction={onAction} />
        ))}
      </div>
    </div>
  );
}
