/**
 * The on-screen keyboard and the pointer, as the app reads them (the editor's
 * accessory bar, Today's composers): no CodeMirror here, so the start screen
 * can use it without the editor's chunk.
 */
import { useEffect, useState } from 'react';

/**
 * Height of the accessory bar in px: 44px targets, 4px padding above and
 * below, 1px top border. The editor's bottom `scrollMargins` use it so the
 * cursor line stays above the bar, and Today's composers so the bar never
 * covers them.
 */
export const ACCESSORY_BAR_HEIGHT = 53;

/** How much shorter the visual viewport must be to count as an on-screen keyboard. */
export const KEYBOARD_THRESHOLD = 150;

/** Distance from the layout viewport's bottom to the visual viewport's bottom. */
export function barBottom(): number {
  const vv = typeof window === 'undefined' ? undefined : window.visualViewport;
  if (!vv) return 0;
  return Math.max(0, Math.round(window.innerHeight - (vv.height + vv.offsetTop)));
}

/**
 * How much of the layout viewport the keyboard covers: `innerHeight - vv.height`,
 * leaving out `vv.offsetTop`. Unlike `barBottom()` it does not move while the
 * visual viewport pans, so layout and scroll decisions that must not chase a
 * pan (the editor's bottom room, scrolling the cursor into view) use it.
 */
export function keyboardInset(): number {
  const vv = typeof window === 'undefined' ? undefined : window.visualViewport;
  if (!vv) return 0;
  return Math.max(0, Math.round(window.innerHeight - vv.height));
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

/** The keyboard's height (see `keyboardInset`); steady while the visual viewport pans. */
export function useKeyboardInset(): number {
  return useViewportValue(keyboardInset);
}

/** Whether an on-screen keyboard is up (the visual viewport is much shorter), whatever the pointer. */
export function useKeyboardUp(): boolean {
  return useViewportValue(viewportKeyboardUp);
}

function viewportKeyboardUp(): boolean {
  return typeof window !== 'undefined' && viewportKeyboard();
}

/**
 * The visual viewport's height and its offset from the layout viewport's top
 * (iOS scrolls the layout viewport when the keyboard opens), for a card that
 * must end above the keyboard and the browser's form bar. Both are 0 without
 * `visualViewport`; callers only use them while `useKeyboardUp()` is true.
 */
export function useVisualViewportBox(): { height: number; offsetTop: number } {
  const height = useViewportValue(visualViewportHeight);
  const offsetTop = useViewportValue(visualViewportOffsetTop);
  return { height, offsetTop };
}

function visualViewportHeight(): number {
  const vv = typeof window === 'undefined' ? undefined : window.visualViewport;
  return vv ? Math.round(vv.height) : 0;
}

function visualViewportOffsetTop(): number {
  const vv = typeof window === 'undefined' ? undefined : window.visualViewport;
  return vv ? Math.round(vv.offsetTop) : 0;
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
