/**
 * Lifts a fixed bottom dock (Quick Add's) onto the accessory bar: its bottom
 * is the bar's height and it follows the keyboard by the bar's own anchoring
 * (`anchorToKeyboard`, a transform written without React state), so a pan
 * moves bar and dock together. Written straight to the element, which React
 * does not style while this is on. Returns the undo.
 *
 * Only a dock pinned to the viewport is lifted; one in the page (from 1024px)
 * is left alone and the undo does nothing.
 */
import { anchorToKeyboard } from '../editor/bar-anchor';
import { ACCESSORY_BAR_HEIGHT } from '../editor/keyboard';

export function liftOntoBar(el: HTMLElement): () => void {
  if (getComputedStyle(el).position !== 'fixed') return () => undefined;
  el.style.bottom = `${ACCESSORY_BAR_HEIGHT}px`;
  const stop = anchorToKeyboard(el);
  return () => {
    stop();
    el.style.bottom = '';
    el.style.transform = '';
    el.style.paddingBottom = '';
  };
}
