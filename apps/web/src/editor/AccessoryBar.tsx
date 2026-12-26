import { useRef, type PointerEvent, type MouseEvent, type ReactNode } from 'react';
import type { Extension } from '@codemirror/state';
import { EditorView, ViewPlugin } from '@codemirror/view';
import { Icon } from '../components/icons';
import { actionsFor, shortcutText, type ActionId, type ActionMeta } from './commands';
import { ScrollRow } from './ScrollRow';
import { useKeyboardAnchor } from './bar-anchor';
import { ACCESSORY_BAR_HEIGHT, keyboardInset, useKeyboardUp } from './keyboard';

// The keyboard and viewport readings live in ./keyboard (no CodeMirror), so
// Today can use them without the editor's chunk.
export {
  ACCESSORY_BAR_HEIGHT,
  barBottom,
  KEYBOARD_THRESHOLD,
  useBarBottom,
  useKeyboardOpen,
  useKeyboardUp,
} from './keyboard';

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
      ? EditorView.scrollMargins.of((view) =>
          // Full screen ends the text above the bar and the keyboard already.
          view.dom.closest('[data-full-screen]') ? null : { bottom: barHeight + keyboardInset() },
        )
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

const NOT_ANCHORED = { current: null };

/** Keeps focus (and the caret) in the editor when a bar button is pressed. */
function keepFocus(e: PointerEvent | MouseEvent) {
  e.preventDefault();
}

interface ActionButtonProps {
  action: ActionMeta;
  onAction: (id: ActionId) => void;
  /** Show the shortcut as a tooltip (inline toolbar). */
  tooltip?: boolean;
  /** A bordered chip inside the 44px target (composers and section fields). */
  chip?: boolean;
}

/** One action button: at least 44 × 44 px, accessible name, never takes focus from the editor. */
export function ActionButton({
  action,
  onAction,
  tooltip = false,
  chip = false,
}: ActionButtonProps) {
  const label =
    action.id === 'link' || action.id === 'quote' ? (
      <Icon name={action.id} size={chip ? 18 : 22} />
    ) : action.id === 'bold' ? (
      <span className="font-bold">{action.label}</span>
    ) : action.id === 'italic' ? (
      <span className="italic">{action.label}</span>
    ) : (
      action.label
    );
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
      className={`inline-flex min-h-11 min-w-11 shrink-0 cursor-pointer items-center justify-center rounded-md border-0 bg-transparent font-code text-ink ${chip ? 'px-0 fs-13' : 'px-2 fs-15 hover:bg-sunken'}`}
    >
      {chip ? (
        <span className="inline-flex h-8 min-w-9 items-center justify-center rounded-md border border-solid border-border bg-sunken px-2">
          {label}
        </span>
      ) : (
        label
      )}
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
  /** The actions to show (all when omitted). */
  actions?: readonly ActionId[] | undefined;
  /** Chips at the start of the row (composers and section fields). */
  chips?: boolean;
  /**
   * A section field's Cancel and Save, at the row's end. The bar is then up
   * for as long as the field is open, keyboard or not.
   */
  end?: ReactNode;
  /**
   * The shell's own tab bar sits right under this bar on a phone (section-
   * actions' fix, journal-today "Add to today's journal instead"): with no
   * `end` the bar otherwise assumes it alone owns the screen's bottom edge,
   * true only while a real on-screen keyboard also covers the tab bar. A
   * host whose screen keeps the tab bar showing beneath it (every composer:
   * Today's own and the "add to today's journal instead" composer it
   * opens) must say so, or the bar sits at the literal bottom and covers it
   * once `useKeyboardOpen()` is true from the coarse pointer alone, with no
   * real keyboard raising the visual viewport (an automated or external-
   * keyboard session, not just a test harness).
   */
  restsOnTabBar?: boolean;
  /** A row of its host's own column (Quick Add's), not fixed to the keyboard. */
  inline?: boolean;
}

/**
 * The keyboard accessory bar (decision record 6.3): a row of actions fixed
 * directly above the on-screen keyboard, following `visualViewport` by a
 * compositor-side transform (`anchorToKeyboard`), not by re-rendering.
 * The editor screen and the composers render it while the text has focus and
 * `useKeyboardOpen()` is true. With `end` (a section field) it stays while
 * the field is open: with the keyboard down it rests on the tab bar.
 */
export function AccessoryBar({
  onAction,
  actions,
  chips = false,
  end,
  restsOnTabBar = false,
  inline = false,
}: AccessoryBarProps) {
  const ref = useRef<HTMLDivElement>(null);
  const keyboardUp = useKeyboardUp();
  const resting = (end !== undefined || restsOnTabBar) && !keyboardUp;
  // Position and safe-area padding are written to the element, not rendered
  // from state (see `anchorToKeyboard`), so a pan never re-renders the bar.
  useKeyboardAnchor(inline ? NOT_ANCHORED : ref, !resting);
  const buttons = actionsFor(actions).map((a) => (
    <ActionButton key={a.id} action={a} onAction={onAction} chip={chips} />
  ));
  const named = { role: 'toolbar', 'aria-label': 'Formatting' };
  return (
    <div
      ref={ref}
      {...(end === undefined ? named : {})}
      data-accessory-bar
      className={
        inline
          ? `shrink-0 touch-pan-x border-0 border-t border-solid border-border bg-raised pr-safe pl-safe ${keyboardUp ? '' : 'pb-safe'}`
          : `fixed inset-x-0 z-30 border-0 border-t border-solid border-border bg-raised pr-safe pl-safe will-change-transform ${
              resting
                ? 'bottom-[calc(var(--tabbar-height)+env(safe-area-inset-bottom))] lg:bottom-0'
                : 'bottom-0'
            }`
      }
    >
      <div
        className={`mx-auto flex max-w-xl items-center gap-1 px-2 py-1 ${
          end === undefined ? '' : 'flex-wrap'
        }`}
      >
        {end === undefined ? (
          <ScrollRow
            className={`flex min-w-0 flex-1 items-center gap-1 ${chips ? '' : 'justify-between'}`}
            onPointerDown={keepFocus}
            onMouseDown={keepFocus}
          >
            {buttons}
          </ScrollRow>
        ) : (
          <>
            {buttons.length > 0 && (
              <ScrollRow
                {...named}
                className="flex min-w-11 flex-1 basis-0 items-center gap-1"
                onPointerDown={keepFocus}
                onMouseDown={keepFocus}
              >
                {buttons}
              </ScrollRow>
            )}
            {/* Pressing them must not blur the text: iOS would drop the
                keyboard and move the bar before the click lands. */}
            <div className="ml-auto max-w-full" onPointerDown={keepFocus} onMouseDown={keepFocus}>
              {end}
            </div>
          </>
        )}
      </div>
    </div>
  );
}
