/**
 * Lifts a fixed bottom dock (Quick Add's) onto the accessory bar: its bottom
 * is the bar's height (plus, while the bar itself rests on the shell's tab
 * bar — `restsOnTabBar`, no real on-screen keyboard — the tab bar's own
 * height too, so the dock and the bar never land on the same line) and it
 * follows the keyboard by the bar's own anchoring (`anchorToKeyboard`, a
 * transform written without React state), so a pan moves bar and dock
 * together. Written straight to the element, which React does not style
 * while this is on. Returns the undo.
 *
 * Only a dock pinned to the viewport is lifted. One in the page (from 1024px)
 * is left alone; a window resize or a rotation that moves it across that
 * width lifts or lets go of it as it happens.
 */
import { anchorToKeyboard } from '../editor/bar-anchor';
import { ACCESSORY_BAR_HEIGHT, viewportKeyboard } from '../editor/keyboard';

/**
 * delta-12: reuses `../editor/keyboard`'s own `viewportKeyboard()` (it
 * already exports `KEYBOARD_THRESHOLD`, which that formula is built from)
 * instead of redefining the same check here, so a future change to it
 * (e.g. factoring in `vv.offsetTop`) cannot update one copy and silently
 * miss the other. The `typeof window` guard stays here: this module is
 * called directly (not from a React hook mounted client-side only), so it
 * needs its own SSR guard before calling the now-shared, guard-free check.
 */
function keyboardUp(): boolean {
  return typeof window !== 'undefined' && viewportKeyboard();
}

export function liftOntoBar(el: HTMLElement, restsOnTabBar = false): () => void {
  let undo: (() => void) | null = null;
  const restBottom = () =>
    restsOnTabBar && !keyboardUp()
      ? `calc(var(--tabbar-height) + env(safe-area-inset-bottom) + ${ACCESSORY_BAR_HEIGHT}px)`
      : `${ACCESSORY_BAR_HEIGHT}px`;
  const sync = () => {
    const fixed = getComputedStyle(el).position === 'fixed';
    if (fixed && !undo) {
      el.style.bottom = restBottom();
      const stop = anchorToKeyboard(el);
      undo = () => {
        stop();
        el.style.bottom = '';
        el.style.transform = '';
        el.style.paddingBottom = '';
      };
    } else if (fixed && undo) {
      // Already lifted: keep its base following the bar's own resting vs
      // pinned switch as a real keyboard opens or closes.
      el.style.bottom = restBottom();
    } else if (!fixed && undo) {
      undo();
      undo = null;
    }
  };
  sync();
  window.addEventListener('resize', sync);
  window.visualViewport?.addEventListener('resize', sync);
  return () => {
    window.removeEventListener('resize', sync);
    window.visualViewport?.removeEventListener('resize', sync);
    undo?.();
    undo = null;
  };
}
