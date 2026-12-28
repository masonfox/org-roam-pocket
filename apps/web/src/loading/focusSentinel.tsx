/**
 * Keeps focus off the page body when a focused control (a Retry button, a
 * loading fallback, ...) is about to be removed from the DOM (loading-feedback
 * spec: focus is never lost to the page body).
 *
 * Removing a focused element drops focus to `<body>` unless something claims
 * it first. `FocusSentinel` is a persistent, focusable anchor rendered as a
 * sibling of whatever may be swapped out; `claimFocusSentinel` grabs it
 * *before* the swap (inside the same event handler that triggers it), so
 * focus never has even a moment on `<body>`.
 *
 * Hidden via clipping, not `display: none` / `visibility: hidden`: those
 * make `.focus()` fail silently in real WebKit, which would leave focus on
 * `<body>` exactly where this exists to prevent it.
 */
import { forwardRef, type CSSProperties, type RefObject } from 'react';

export const visuallyHiddenStyle: CSSProperties = {
  position: 'fixed',
  top: 0,
  left: 0,
  width: 1,
  height: 1,
  margin: -1,
  padding: 0,
  overflow: 'hidden',
  clip: 'rect(0 0 0 0)',
  whiteSpace: 'nowrap',
  border: 0,
};

export const FocusSentinel = forwardRef<HTMLSpanElement>(function FocusSentinel(_props, ref) {
  return <span ref={ref} tabIndex={-1} style={visuallyHiddenStyle} data-focus-sentinel />;
});

/** Focuses the sentinel if it exists; a no-op before the ref is attached. */
export function claimFocusSentinel(ref: RefObject<HTMLSpanElement | null>): void {
  ref.current?.focus();
}
