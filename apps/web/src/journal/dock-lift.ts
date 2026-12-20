/**
 * Lifts a fixed bottom dock (Quick Add's) onto the accessory bar: its bottom
 * is the bar's height and it follows the keyboard by the bar's own anchoring
 * (`anchorToKeyboard`, a transform written without React state), so a pan
 * moves bar and dock together. Written straight to the element, which React
 * does not style while this is on. Returns the undo.
 *
 * Only a dock pinned to the viewport is lifted. One in the page (from 1024px)
 * is left alone; a window resize or a rotation that moves it across that
 * width lifts or lets go of it as it happens.
 */
import { anchorToKeyboard } from '../editor/bar-anchor';
import { ACCESSORY_BAR_HEIGHT } from '../editor/keyboard';

export function liftOntoBar(el: HTMLElement): () => void {
  let undo: (() => void) | null = null;
  const sync = () => {
    const fixed = getComputedStyle(el).position === 'fixed';
    if (fixed && !undo) {
      el.style.bottom = `${ACCESSORY_BAR_HEIGHT}px`;
      const stop = anchorToKeyboard(el);
      undo = () => {
        stop();
        el.style.bottom = '';
        el.style.transform = '';
        el.style.paddingBottom = '';
      };
    } else if (!fixed && undo) {
      undo();
      undo = null;
    }
  };
  sync();
  window.addEventListener('resize', sync);
  return () => {
    window.removeEventListener('resize', sync);
    undo?.();
    undo = null;
  };
}
