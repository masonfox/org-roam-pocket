/**
 * Moving focus after a screen change, with the ring for keyboard users only
 * ("Focus ring by keyboard only"): a browser draws it on a script's focus()
 * once the control that was tapped is gone, so say which it was.
 */
let pointer = false;
if (typeof window !== 'undefined') {
  window.addEventListener('pointerdown', () => (pointer = true), true);
  window.addEventListener('keydown', () => (pointer = false), true);
}

export function moveFocus(el: HTMLElement | null | undefined, options?: FocusOptions): void {
  // `focusVisible` is ignored where a browser lacks it.
  el?.focus({ ...options, focusVisible: !pointer } as FocusOptions);
}
