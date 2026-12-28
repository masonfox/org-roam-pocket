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

/**
 * Tasks.md 7.3 fix: the browser's own back/forward scroll restoration (never
 * disabled before this) raced `useRestoreScroll` below. Chromium applies its
 * native restore early enough that ours (a layout effect, then one more pass
 * on the next frame) always ran last, but WebKit was observed applying its
 * own restore after both of ours, silently overwriting the position this
 * hook had just set with a stale raw pixel offset from before the page's
 * current layout (its restore is not anchor-based, ours is) — the "within
 * 2px" e2e failures in WebKit only (`scroll-restore.spec.ts`), by tens of
 * pixels. Called once, as early as possible (`main.tsx`, before the first
 * navigation): per the History API this only affects restorations from here
 * on, so it must run before any back navigation, not inside a component.
 */
export function disableBrowserScrollRestoration(): void {
  if (typeof window === 'undefined' || !('scrollRestoration' in window.history)) return;
  window.history.scrollRestoration = 'manual';
}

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
 * in the DOM), in a layout effect before paint, and once more after both the
 * next animation frame and the page's fonts have finished loading (recomputed
 * fresh from the DOM each time), unless the user scrolled, touched or
 * pressed a key meanwhile. Runs at most once per mount for a given `settled`
 * value: a later render with new content under the same `settled` does not
 * scroll again. `pos` null (nothing stored, or precedence given to a heading
 * link or Find's focus) does nothing.
 *
 * Tasks.md 7.3 fix, two causes found behind the "within 2px" WebKit e2e
 * failures (`scroll-restore.spec.ts`), by tens of pixels and only on the CI
 * image (never reproduced on a local macOS WebKit):
 *
 * - `settled` (default `true`, for callers with no preview stage) flipping
 *   false → true — the verified answer replacing the session preview — is
 *   one trigger for the second pass. The preview and the verified render are
 *   not always pixel-identical (a plain read view vs. the full one with its
 *   section controls), so a restore computed against the preview's layout
 *   drifts once the real layout lands.
 * - The second pass itself used to reuse the *first* pass's pixel target.
 *   `@fontsource`'s CSS swaps in its web fonts (`font-display: swap`) after
 *   the fallback font already painted; on a loaded CI runner that swap can
 *   land after one animation frame, reflowing every heading below the
 *   swapped text. The second pass now recomputes the target from the DOM
 *   (self-correcting once the swap has happened) and additionally waits for
 *   `document.fonts.ready`, not just the next frame.
 */
export function useRestoreScroll(pos: PreviewScroll | null, active: boolean, settled = true): void {
  const appliedRef = useRef(false);
  const wasSettledRef = useRef(settled);
  useLayoutEffect(() => {
    if (settled && !wasSettledRef.current) appliedRef.current = false;
    wasSettledRef.current = settled;
    if (!active || pos === null || appliedRef.current) return;
    appliedRef.current = true;
    const apply = () => {
      const target = restoreTarget(pos);
      if (target !== null) window.scrollTo(0, Math.max(target, 0));
    };
    const firstTarget = restoreTarget(pos);
    if (firstTarget === null) return;
    window.scrollTo(0, Math.max(firstTarget, 0));
    let cancelled = false;
    const cancel = () => {
      cancelled = true;
    };
    window.addEventListener('wheel', cancel, { passive: true });
    window.addEventListener('touchstart', cancel, { passive: true });
    window.addEventListener('keydown', cancel);
    const detach = () => {
      window.removeEventListener('wheel', cancel);
      window.removeEventListener('touchstart', cancel);
      window.removeEventListener('keydown', cancel);
    };
    let raf = 0;
    const nextFrame = new Promise<void>((resolve) => {
      raf = window.requestAnimationFrame(() => resolve());
    });
    const fontsReady =
      typeof document !== 'undefined' && document.fonts ? document.fonts.ready : Promise.resolve();
    Promise.all([nextFrame, fontsReady]).then(() => {
      if (!cancelled) apply();
      detach();
    });
    return () => {
      window.cancelAnimationFrame(raf);
      detach();
    };
  }, [active, pos, settled]);
}
