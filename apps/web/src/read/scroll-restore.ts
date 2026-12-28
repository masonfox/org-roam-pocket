/**
 * Scroll position on return (design.md decision 6; session-preview spec
 * "Scroll position on return"). Tasks 7.1-7.2.
 *
 * The position is tracked continuously from `scroll` events into a ref while
 * a note or day is on screen (not read fresh at unmount: by then WebKit may
 * already have applied the next entry's own position on a Back navigation),
 * then handed to `PreviewMemory.leave` when the screen is left. On the way
 * back in it is applied in a layout effect, before paint, from the first
 * visible heading (`.org-heading[id]`, the anchor `OrgView` already gives
 * every heading) plus its pixel offset from the viewport top, or raw
 * `scrollY` when no heading is above the fold. It is checked once more on
 * the next frame in case the browser's own restoration ran after it. Any
 * user scroll, touch or key before that check cancels the second pass; a
 * heading link (`?h=`) or focus requested for Find always takes precedence
 * and this hook is simply not given a target then.
 */
import { useLayoutEffect, useRef, type MutableRefObject } from 'react';
import type { PreviewScroll } from '../api/preview-memory';

const HEADING_SELECTOR = '.org-heading[id]';

/** The first heading whose top is at or above the viewport top, and the offset. */
export function currentScrollPosition(): PreviewScroll {
  if (typeof document === 'undefined') return { anchor: null, offset: 0 };
  const headings = document.querySelectorAll<HTMLElement>(HEADING_SELECTOR);
  let anchor: string | null = null;
  let top = 0;
  for (const h of headings) {
    const rect = h.getBoundingClientRect();
    if (rect.top > 0) break;
    anchor = h.id;
    top = rect.top;
  }
  return anchor === null ? { anchor: null, offset: window.scrollY } : { anchor, offset: top };
}

/**
 * The `scrollY` to restore `pos`, or null when its heading is gone (the
 * caller then leaves the scroll where the fresh render put it).
 */
export function restoreTarget(pos: PreviewScroll): number | null {
  if (pos.anchor === null) return pos.offset;
  const el = document.getElementById(pos.anchor);
  if (!el) return null;
  const docTop = el.getBoundingClientRect().top + window.scrollY;
  return docTop - pos.offset;
}

/**
 * Tracks the current scroll position continuously while mounted, for the
 * caller to hand to `PreviewMemory.leave` on unmount.
 */
export function useLiveScroll(): MutableRefObject<PreviewScroll> {
  const ref = useRef<PreviewScroll>({ anchor: null, offset: 0 });
  useLayoutEffect(() => {
    const update = () => {
      ref.current = currentScrollPosition();
    };
    update();
    window.addEventListener('scroll', update, { passive: true });
    return () => window.removeEventListener('scroll', update);
  }, []);
  return ref;
}

/**
 * Applies `pos` once `active` becomes true (content, preview or verified, is
 * in the DOM), in a layout effect before paint, and once more on the next
 * frame unless the user scrolled, touched or pressed a key meanwhile. Runs
 * at most once per mount: a later render with new content (the verified
 * answer replacing the preview) does not scroll again. `pos` null (nothing
 * stored, or precedence given to a heading link or Find's focus) does nothing.
 */
export function useRestoreScroll(pos: PreviewScroll | null, active: boolean): void {
  const appliedRef = useRef(false);
  useLayoutEffect(() => {
    if (!active || pos === null || appliedRef.current) return;
    appliedRef.current = true;
    const target = restoreTarget(pos);
    if (target === null) return;
    let cancelled = false;
    const cancel = () => {
      cancelled = true;
    };
    window.addEventListener('wheel', cancel, { passive: true });
    window.addEventListener('touchstart', cancel, { passive: true });
    window.addEventListener('keydown', cancel);
    window.scrollTo(0, Math.max(target, 0));
    const raf = window.requestAnimationFrame(() => {
      if (!cancelled) window.scrollTo(0, Math.max(target, 0));
      window.removeEventListener('wheel', cancel);
      window.removeEventListener('touchstart', cancel);
      window.removeEventListener('keydown', cancel);
    });
    return () => {
      window.cancelAnimationFrame(raf);
      window.removeEventListener('wheel', cancel);
      window.removeEventListener('touchstart', cancel);
      window.removeEventListener('keydown', cancel);
    };
  }, [active, pos]);
}
