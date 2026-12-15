import { useEffect, useState, type PointerEvent, type MouseEvent } from 'react';
import type { Extension } from '@codemirror/state';
import { EditorView, ViewPlugin } from '@codemirror/view';
import { Icon } from '../components/icons';
import { ACTIONS, shortcutText, type ActionId, type ActionMeta } from './commands';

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
    EditorView.scrollMargins.of(() => ({ bottom: barHeight + barBottom() })),
    ViewPlugin.define((view) => {
      const vv = typeof window === 'undefined' ? undefined : window.visualViewport;
      const onResize = () => {
        if (view.hasFocus) view.dispatch({ scrollIntoView: true });
      };
      vv?.addEventListener('resize', onResize);
      return { destroy: () => vv?.removeEventListener('resize', onResize) };
    }),
  ];
}

/** How much shorter the visual viewport must be to count as an on-screen keyboard. */
export const KEYBOARD_THRESHOLD = 150;

/** Distance from the layout viewport's bottom to the visual viewport's bottom. */
export function barBottom(): number {
  const vv = typeof window === 'undefined' ? undefined : window.visualViewport;
  if (!vv) return 0;
  return Math.max(0, Math.round(window.innerHeight - (vv.height + vv.offsetTop)));
}

function viewportKeyboard(): boolean {
  const vv = window.visualViewport;
  return !!vv && window.innerHeight - vv.height >= KEYBOARD_THRESHOLD;
}

function coarsePointer(): boolean {
  return typeof window.matchMedia === 'function' && window.matchMedia('(pointer: coarse)').matches;
}

/**
 * Subscribes to visualViewport resize and scroll and window resize, reading
 * `read()` each time (and once on mount). `read` must be a stable function.
 */
function useViewportValue<T>(read: () => T): T {
  const [value, setValue] = useState(read);
  useEffect(() => {
    const vv = window.visualViewport;
    const update = () => setValue(read());
    vv?.addEventListener('resize', update);
    vv?.addEventListener('scroll', update);
    window.addEventListener('resize', update);
    const mq =
      typeof window.matchMedia === 'function' ? window.matchMedia('(pointer: coarse)') : null;
    mq?.addEventListener?.('change', update);
    update();
    return () => {
      vv?.removeEventListener('resize', update);
      vv?.removeEventListener('scroll', update);
      window.removeEventListener('resize', update);
      mq?.removeEventListener?.('change', update);
    };
  }, [read]);
  return value;
}

/**
 * The bar's `bottom` in px, from `visualViewport`
 * (`innerHeight - (vv.height + vv.offsetTop)`), so it sits on the keyboard.
 */
export function useBarBottom(): number {
  return useViewportValue(barBottom);
}

function keyboardOpen(): boolean {
  return coarsePointer() || viewportKeyboard();
}

/**
 * Whether to use the accessory bar rather than the inline toolbar: the pointer
 * is coarse, or the visual viewport is at least 150px shorter than the layout
 * viewport (an on-screen keyboard is open).
 */
export function useKeyboardOpen(): boolean {
  return useViewportValue(keyboardOpen);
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
}

/** One action button: at least 44 × 44 px, accessible name, never takes focus from the editor. */
export function ActionButton({ action, onAction, tooltip = false }: ActionButtonProps) {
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
      className="inline-flex min-h-11 min-w-11 shrink-0 cursor-pointer items-center justify-center rounded-md border-0 bg-transparent px-2 font-code text-[15px] text-ink hover:bg-sunken"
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
}

/**
 * The keyboard accessory bar (decision record 6.3): the seven actions in a row
 * fixed directly above the on-screen keyboard, following `visualViewport`.
 * The editor screen renders it while the editor has focus and
 * `useKeyboardOpen()` is true.
 */
export function AccessoryBar({ onAction }: AccessoryBarProps) {
  const bottom = useBarBottom();
  return (
    <div
      role="toolbar"
      aria-label="Formatting"
      data-accessory-bar
      style={{
        bottom: `${bottom}px`,
        // With no keyboard the bar sits on the home indicator area.
        paddingBottom: bottom === 0 ? 'env(safe-area-inset-bottom, 0px)' : undefined,
      }}
      className="fixed inset-x-0 z-30 border-0 border-t border-solid border-border bg-raised pr-safe pl-safe"
    >
      <div className="mx-auto flex max-w-xl items-center justify-between gap-1 overflow-x-auto px-2 py-1">
        {ACTIONS.map((a) => (
          <ActionButton key={a.id} action={a} onAction={onAction} />
        ))}
      </div>
    </div>
  );
}
