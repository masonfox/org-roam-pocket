/** @vitest-environment jsdom */
import { act, renderHook } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { useWait } from './useWait';

beforeEach(() => {
  vi.useFakeTimers();
});
afterEach(() => {
  vi.useRealTimers();
});

describe('useWait', () => {
  it('is quiet before 200 ms, a placeholder at 200 ms, a status at 2000 ms', () => {
    const { result } = renderHook(() => useWait(true, 'note:1'));
    expect(result.current).toBe('quiet');
    act(() => {
      vi.advanceTimersByTime(199);
    });
    expect(result.current).toBe('quiet');
    act(() => {
      vi.advanceTimersByTime(1);
    });
    expect(result.current).toBe('placeholder');
    act(() => {
      vi.advanceTimersByTime(1799);
    });
    expect(result.current).toBe('placeholder');
    act(() => {
      vi.advanceTimersByTime(1);
    });
    expect(result.current).toBe('status');
  });

  it('does not restart the clock when the fallback changes under the same key', () => {
    const { result, rerender } = renderHook(
      ({ active, key }: { active: boolean; key: string }) => useWait(active, key),
      { initialProps: { active: true, key: 'note:1' } },
    );
    act(() => {
      vi.advanceTimersByTime(1500);
    });
    // The owner re-renders with a different fallback node, same key: no restart.
    rerender({ active: true, key: 'note:1' });
    rerender({ active: true, key: 'note:1' });
    act(() => {
      vi.advanceTimersByTime(500);
    });
    expect(result.current).toBe('status');
  });

  it('shows ready content at once: active=false is always quiet, even past 200 ms', () => {
    const { result, rerender } = renderHook(
      ({ active, key }: { active: boolean; key: string }) => useWait(active, key),
      { initialProps: { active: true, key: 'note:1' } },
    );
    act(() => {
      vi.advanceTimersByTime(210);
    });
    expect(result.current).toBe('placeholder');
    rerender({ active: false, key: 'note:1' });
    expect(result.current).toBe('quiet');
  });

  it('starts a fresh clock for a new key', () => {
    const { result, rerender } = renderHook(
      ({ active, key }: { active: boolean; key: string }) => useWait(active, key),
      { initialProps: { active: true, key: 'note:1' } },
    );
    act(() => {
      vi.advanceTimersByTime(1500);
    });
    expect(result.current).toBe('placeholder');
    rerender({ active: true, key: 'note:2' });
    expect(result.current).toBe('quiet');
    act(() => {
      vi.advanceTimersByTime(199);
    });
    expect(result.current).toBe('quiet');
    act(() => {
      vi.advanceTimersByTime(1);
    });
    expect(result.current).toBe('placeholder');
  });
});
