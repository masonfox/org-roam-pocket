/** @vitest-environment jsdom */
import { cleanup, render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { SYNC_STATUS_KINDS, statusLabel, type SyncStatus } from './status';
import { StatusAnnouncer, StatusIndicator } from './StatusIndicator';

afterEach(cleanup);

const ALL: SyncStatus[] = [
  { kind: 'saved' },
  { kind: 'saving' },
  { kind: 'queued', count: 3 },
  { kind: 'conflict' },
  { kind: 'not-synced' },
];

describe('status vocabulary', () => {
  it('is exactly Saved, Saving, N queued, Conflict, Not synced', () => {
    expect(ALL.map(statusLabel)).toEqual(['Saved', 'Saving', '3 queued', 'Conflict', 'Not synced']);
    expect(SYNC_STATUS_KINDS).toEqual(ALL.map((s) => s.kind));
  });
});

describe('StatusIndicator', () => {
  it('shows Saved as a 6px dot only, with the label for screen readers', () => {
    const { container } = render(<StatusIndicator status={{ kind: 'saved' }} />);
    const dot = container.querySelector('[aria-hidden="true"]')!;
    expect(dot.className).toContain('size-1.5');
    expect(dot.className).toContain('bg-status-saved');
    expect(screen.getByText('Saved').className).toContain('sr-only');
    // No hover tooltip either: Saved is the dot and nothing more.
    expect((container.firstElementChild as HTMLElement).hasAttribute('title')).toBe(false);
  });

  it('keeps the hover title for the other states', () => {
    const { container } = render(<StatusIndicator status={{ kind: 'saving' }} />);
    expect((container.firstElementChild as HTMLElement).getAttribute('title')).toBe('Saving');
  });

  it.each(ALL.filter((s) => s.kind !== 'saved'))('shows a visible label for $kind', (status) => {
    render(<StatusIndicator status={status} />);
    const label = screen.getByText(statusLabel(status));
    expect(label.className).not.toContain('sr-only');
  });

  it('uses the matching status token', () => {
    const tokens: Record<string, string> = {
      saved: 'text-status-saved',
      saving: 'text-status-saving',
      queued: 'text-status-queued',
      conflict: 'text-status-conflict',
      'not-synced': 'text-status-error',
    };
    for (const s of ALL) {
      const { container, unmount } = render(<StatusIndicator status={s} />);
      expect((container.firstElementChild as HTMLElement).className).toContain(tokens[s.kind]);
      unmount();
    }
  });

  it('Conflict and Not synced open their detail; other states are not buttons', async () => {
    const user = userEvent.setup();
    const onOpen = vi.fn();
    const { rerender } = render(<StatusIndicator status={{ kind: 'conflict' }} onOpen={onOpen} />);
    await user.click(screen.getByRole('button', { name: /Conflict/ }));
    expect(onOpen).toHaveBeenCalledWith({ kind: 'conflict' });
    rerender(<StatusIndicator status={{ kind: 'not-synced' }} onOpen={onOpen} />);
    await user.click(screen.getByRole('button', { name: /Not synced/ }));
    expect(onOpen).toHaveBeenCalledTimes(2);
    rerender(<StatusIndicator status={{ kind: 'queued', count: 2 }} onOpen={onOpen} />);
    expect(screen.queryByRole('button')).toBeNull();
  });

  it('buttons have a 44px minimum hit area', () => {
    render(<StatusIndicator status={{ kind: 'conflict' }} onOpen={() => undefined} />);
    const cls = screen.getByRole('button').className;
    expect(cls).toContain('min-h-11');
    expect(cls).toContain('min-w-11');
  });
});

describe('StatusAnnouncer', () => {
  it('announces a change politely once, and not the initial state', () => {
    const { rerender } = render(<StatusAnnouncer status={{ kind: 'saving' }} />);
    const region = screen.getByRole('status');
    expect(region.getAttribute('aria-live')).toBe('polite');
    expect(region.textContent).toBe('');
    rerender(<StatusAnnouncer status={{ kind: 'saved' }} />);
    expect(region.textContent).toBe('Saved');
    rerender(<StatusAnnouncer status={{ kind: 'saved' }} />);
    expect(region.textContent).toBe('Saved');
    rerender(<StatusAnnouncer status={{ kind: 'queued', count: 1 }} />);
    expect(region.textContent).toBe('1 queued');
  });
});
