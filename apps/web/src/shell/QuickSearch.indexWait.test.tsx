/** @vitest-environment jsdom */
/**
 * tasks.md 3.3: QuickSearch's own local wait for its index note list.
 */
import { act, cleanup, render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { installDialogPolyfill } from '../test-utils';
import { QuickSearch } from './QuickSearch';

afterEach(() => {
  cleanup();
});

function open() {
  const restore = installDialogPolyfill();
  render(
    <QuickSearch
      onClose={() => undefined}
      index={null}
      recent={[]}
      onOpenNote={() => undefined}
      onFullText={() => undefined}
      onCreate={() => undefined}
    />,
  );
  return restore;
}

describe('QuickSearch index wait (tasks.md 3.3)', () => {
  it('the field stays usable, and the notice waits before it shows', async () => {
    vi.useFakeTimers({ shouldAdvanceTime: true });
    const restore = open();
    try {
      const field = screen.getByRole('combobox', { name: 'Search titles and aliases' });
      await act(async () => {
        await userEvent.setup({ advanceTimers: vi.advanceTimersByTime }).type(field, 'pond');
      });
      expect((field as HTMLInputElement).value).toBe('pond');
      expect(document.activeElement).toBe(field);
      expect(screen.queryByText('Notes are still loading.')).toBeNull();
      act(() => {
        vi.advanceTimersByTime(2000);
      });
      expect(screen.getByText('Notes are still loading.')).toBeTruthy();
      // Still usable: typing more keeps working while the notice shows.
      await act(async () => {
        await userEvent.setup({ advanceTimers: vi.advanceTimersByTime }).type(field, ' garden');
      });
      expect((field as HTMLInputElement).value).toBe('pond garden');
    } finally {
      vi.useRealTimers();
      restore();
    }
  });
});
