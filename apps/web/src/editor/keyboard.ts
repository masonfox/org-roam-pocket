/**
 * The on-screen keyboard and the pointer, as the app reads them (the editor's
 * accessory bar, Today's composers): no CodeMirror here, so the start screen
 * can use it without the editor's chunk.
 */
import { useEffect, useLayoutEffect, useState, type RefObject } from 'react';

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

/** Frames the bar's position must hold still before the per-frame watch stops. */
const SETTLE_FRAMES = 3;

/**
 * Pins `el` to the keyboard without React state: the element sits at the
 * layout viewport's bottom (`bottom: 0`, from its class) and is lifted by a
 * `translate3d` of `barBottom()`, written straight to its style from one
 * `requestAnimationFrame` per burst of visual-viewport events. A pan then costs
 * no render and no layout, and the write lands in the same frame the browser
 * reports the new offset instead of one React commit later. After the last
 * event the watch keeps reading each frame until the value has held still for
 * a few frames, so a viewport that settles without another event (iOS momentum
 * and rubber-band) still ends with the bar on the keyboard. The safe-area
 * padding follows `keyboardInset()` (steady during a pan), not the offset.
 * Returns the cleanup.
 */
export function anchorToKeyboard(el: HTMLElement): () => void {
  const vv = window.visualViewport;
  let frame = 0;
  let applied = Number.NaN;
  let still = 0;
  const write = () => {
    const offset = barBottom();
    if (offset !== applied) {
      applied = offset;
      still = 0;
      el.style.transform = offset > 0 ? `translate3d(0px, ${-offset}px, 0px)` : '';
    } else {
      still += 1;
    }
    el.style.paddingBottom = keyboardInset() === 0 ? 'env(safe-area-inset-bottom, 0px)' : '';
  };
  const tick = () => {
    frame = 0;
    write();
    if (still < SETTLE_FRAMES) frame = requestAnimationFrame(tick);
  };
  const schedule = () => {
    still = 0;
    if (!frame) frame = requestAnimationFrame(tick);
  };
  write();
  vv?.addEventListener('resize', schedule);
  vv?.addEventListener('scroll', schedule);
  window.addEventListener('resize', schedule);
  return () => {
    vv?.removeEventListener('resize', schedule);
    vv?.removeEventListener('scroll', schedule);
    window.removeEventListener('resize', schedule);
    if (frame) cancelAnimationFrame(frame);
  };
}

/** `anchorToKeyboard` for the element in `ref`, from mount to unmount. */
export function useKeyboardAnchor(ref: RefObject<HTMLElement | null>): void {
  useLayoutEffect(() => (ref.current ? anchorToKeyboard(ref.current) : undefined), [ref]);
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
