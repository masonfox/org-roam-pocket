/** @vitest-environment jsdom */
import { cleanup, render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { SYNC_STATUS_KINDS, statusLabel, type SyncStatus } from './status';
import { announcement, StatusAnnouncer, StatusIndicator } from './StatusIndicator';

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
    const dot = container.querySelector('svg[aria-hidden="true"]')!;
    expect(dot.getAttribute('data-glyph')).toBe('dot');
    // A filled circle of radius 3 in an 8-unit box drawn at 8px: a 6px dot.
    const circle = dot.querySelector('circle')!;
    expect(circle.getAttribute('r')).toBe('3');
    expect(circle.getAttribute('fill')).toBe('currentColor');
    expect(dot.getAttribute('viewBox')).toBe('0 0 8 8');
    expect(dot.getAttribute('class')).toContain('size-2');
    expect(screen.getByText('Saved').className).toContain('sr-only');
    // No hover tooltip either: Saved is the dot and nothing more.
    expect((container.firstElementChild as HTMLElement).hasAttribute('title')).toBe(false);
  });

  it('gives each state its own glyph shape, never colour alone (C17)', () => {
    const shapes: Record<string, { glyph: string; el: string; fill: string }> = {
      saved: { glyph: 'dot', el: 'circle', fill: 'currentColor' },
      saving: { glyph: 'open-ring', el: 'path', fill: 'none' },
      queued: { glyph: 'ring', el: 'circle', fill: 'none' },
      conflict: { glyph: 'diamond', el: 'path', fill: 'currentColor' },
      'not-synced': { glyph: 'square', el: 'rect', fill: 'currentColor' },
    };
    const seen = new Set<string>();
    for (const s of ALL) {
      const { container, unmount } = render(<StatusIndicator status={s} />);
      const svg = container.querySelector('svg[data-glyph]')!;
      const want = shapes[s.kind]!;
      expect(svg.getAttribute('data-glyph')).toBe(want.glyph);
      expect(svg.getAttribute('aria-hidden')).toBe('true');
      const shape = svg.firstElementChild!;
      expect(shape.tagName.toLowerCase()).toBe(want.el);
      expect(shape.getAttribute('fill')).toBe(want.fill);
      if (s.kind === 'saving') {
        // The open ring is drawn by its stroke: unfilled, in the text colour, visibly wide.
        expect(shape.getAttribute('stroke')).toBe('currentColor');
        expect(Number(shape.getAttribute('stroke-width'))).toBeGreaterThan(0);
        expect(svg.getAttribute('class')).toContain('motion-safe:animate-spin');
      }
      // The drawing itself differs per state (an open ring is no full ring).
      seen.add(shape.outerHTML);
      // The label is still there for assistive technology.
      expect(container.textContent).toContain(statusLabel(s));
      unmount();
    }
    expect(seen.size).toBe(ALL.length);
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

  it('Conflict and Not synced open their detail, N queued its list (batch 11); Saved and Saving are not buttons', async () => {
    const user = userEvent.setup();
    const onOpen = vi.fn();
    const { rerender } = render(<StatusIndicator status={{ kind: 'conflict' }} onOpen={onOpen} />);
    await user.click(screen.getByRole('button', { name: /Conflict/ }));
    expect(onOpen).toHaveBeenCalledWith({ kind: 'conflict' });
    rerender(<StatusIndicator status={{ kind: 'not-synced' }} onOpen={onOpen} />);
    await user.click(screen.getByRole('button', { name: /Not synced/ }));
    expect(onOpen).toHaveBeenCalledTimes(2);
    rerender(<StatusIndicator status={{ kind: 'queued', count: 2 }} onOpen={onOpen} />);
    await user.click(
      screen.getByRole('button', { name: 'Sync status: 2 queued. Show queued items' }),
    );
    expect(onOpen).toHaveBeenLastCalledWith({ kind: 'queued', count: 2 });
    rerender(<StatusIndicator status={{ kind: 'saving' }} onOpen={onOpen} />);
    expect(screen.queryByRole('button')).toBeNull();
    rerender(<StatusIndicator status={{ kind: 'saved' }} onOpen={onOpen} />);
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

describe('StatusAnnouncer (task 10.1: Conflict and Not synced are assertive, once)', () => {
  const assertive = () => document.querySelector('[data-announcer="assertive"]')!;

  it('announces Conflict and Not synced assertively, once each time the status becomes one', () => {
    const { rerender } = render(<StatusAnnouncer status={{ kind: 'saved' }} />);
    const polite = screen.getByRole('status');
    expect(assertive().getAttribute('aria-live')).toBe('assertive');
    expect(assertive().getAttribute('role')).toBeNull();
    rerender(<StatusAnnouncer status={{ kind: 'conflict' }} />);
    expect(assertive().textContent).toBe(announcement({ kind: 'conflict' }));
    expect(polite.textContent).toBe('');
    // The same state again: nothing new is said.
    const node = assertive().firstChild;
    rerender(<StatusAnnouncer status={{ kind: 'conflict' }} />);
    expect(assertive().firstChild).toBe(node);
    // A polite change clears the assertive region, so the next Conflict is said again.
    rerender(<StatusAnnouncer status={{ kind: 'saving' }} />);
    expect(assertive().textContent).toBe('');
    expect(polite.textContent).toBe('Saving');
    rerender(<StatusAnnouncer status={{ kind: 'not-synced' }} />);
    expect(assertive().textContent).toBe(announcement({ kind: 'not-synced' }));
    expect(polite.textContent).toBe('');
  });

  it('the assertive sentences say what happened and where to go', () => {
    expect(announcement({ kind: 'conflict' })).toMatch(/^Sync status: Conflict\./);
    expect(announcement({ kind: 'not-synced' })).toMatch(/^Sync status: Not synced\./);
    expect(announcement({ kind: 'saved' })).toBe('Saved');
  });

  it('spec: Saved is quiet: no text, only the dot (and no announcement on first render)', () => {
    const { container } = render(
      <>
        <StatusIndicator status={{ kind: 'saved' }} />
        <StatusAnnouncer status={{ kind: 'saved' }} />
      </>,
    );
    expect(container.querySelector('[data-status="saved"]')!.textContent).toBe(
      'Sync status: Saved',
    );
    for (const el of container.querySelectorAll('[data-status="saved"] span:not([aria-hidden])'))
      expect(el.className).toContain('sr-only');
    expect(screen.getByRole('status').textContent).toBe('');
    expect(assertive().textContent).toBe('');
  });
});
