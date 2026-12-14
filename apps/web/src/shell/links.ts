/** The parts of a click that decide whether it is a plain one. */
interface ClickLike {
  button: number;
  metaKey: boolean;
  ctrlKey: boolean;
  shiftKey: boolean;
  altKey: boolean;
}

/**
 * True for a plain primary click, which the app handles in place. Modified or
 * non-primary clicks (Ctrl/Cmd/Shift/Alt, middle button) keep the browser
 * default, so a nav link can open in a new tab or window.
 */
export function isPlainClick(e: ClickLike): boolean {
  return e.button === 0 && !e.metaKey && !e.ctrlKey && !e.shiftKey && !e.altKey;
}
