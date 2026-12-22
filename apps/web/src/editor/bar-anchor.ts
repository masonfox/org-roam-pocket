/**
 * Anchors the accessory bar to the keyboard. Kept apart from ./keyboard so the
 * start screen's entry chunk (which uses that file) does not carry it: only the
 * editor's bar needs it.
 */
import { useLayoutEffect, type RefObject } from 'react';
import { barBottom, keyboardInset } from './keyboard';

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
export function anchorToKeyboard(el: HTMLElement, safeArea = true): () => void {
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
    el.style.paddingBottom =
      safeArea && keyboardInset() === 0 ? 'env(safe-area-inset-bottom, 0px)' : '';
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
export function useKeyboardAnchor(ref: RefObject<HTMLElement | null>, safeArea = true): void {
  useLayoutEffect(
    () => (ref.current ? anchorToKeyboard(ref.current, safeArea) : undefined),
    [ref, safeArea],
  );
}
