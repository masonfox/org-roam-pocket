/** @vitest-environment jsdom */
import { expect, it, vi } from 'vitest';
import { moveFocus } from './move-focus';

it('asks for the focus ring after a key, not after a pointer', () => {
  const el = document.createElement('button');
  const focus = vi.spyOn(el, 'focus');
  window.dispatchEvent(new Event('pointerdown'));
  moveFocus(el);
  expect(focus).toHaveBeenLastCalledWith({ focusVisible: false });
  window.dispatchEvent(new Event('keydown'));
  moveFocus(el);
  expect(focus).toHaveBeenLastCalledWith({ focusVisible: true });
});
