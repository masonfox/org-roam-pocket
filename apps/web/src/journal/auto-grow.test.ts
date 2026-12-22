/** @vitest-environment jsdom */
/**
 * The composers' height follows their text: CSS does it where it can, else the
 * hook writes `scrollHeight` (jsdom has neither, so both sides are stubbed).
 */
import { cleanup, renderHook } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { useAutoGrow } from './auto-grow';

afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
});

function field(scrollHeight: () => number): HTMLTextAreaElement {
  const el = document.createElement('textarea');
  Object.defineProperty(el, 'scrollHeight', { get: scrollHeight });
  Object.defineProperty(el, 'offsetHeight', { get: () => 46 });
  Object.defineProperty(el, 'clientHeight', { get: () => 44 });
  return el;
}

describe('useAutoGrow', () => {
  it('without field-sizing: the height is the content plus the border, grown and shrunk with the text', () => {
    vi.stubGlobal('CSS', { supports: () => false });
    let content = 44;
    const ref = { current: field(() => content) };
    const { rerender } = renderHook(({ value }) => useAutoGrow(ref, value), {
      initialProps: { value: '' },
    });
    expect(ref.current.style.height).toBe('46px');
    content = 92;
    rerender({ value: 'a\nb\nc' });
    expect(ref.current.style.height).toBe('94px');
    content = 44;
    rerender({ value: '' });
    expect(ref.current.style.height).toBe('46px');
  });

  it('without field-sizing: measures again when the width changes (rotation)', () => {
    vi.stubGlobal('CSS', { supports: () => false });
    let content = 44;
    const ref = { current: field(() => content) };
    renderHook(() => useAutoGrow(ref, 'long text'));
    content = 68;
    window.dispatchEvent(new Event('resize'));
    expect(ref.current.style.height).toBe('70px');
  });

  it('with field-sizing: CSS does it, nothing is written', () => {
    vi.stubGlobal('CSS', { supports: () => true });
    const ref = { current: field(() => 92) };
    renderHook(() => useAutoGrow(ref, 'a\nb'));
    window.dispatchEvent(new Event('resize'));
    expect(ref.current.style.height).toBe('');
  });
});
