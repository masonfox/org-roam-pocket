/** @vitest-environment jsdom */
/**
 * Multi Review a11y-3: the docked move bar's status line (mockup wording:
 * "Use ↑ ↓ on the row" before any step, then "N place(s) up/down · saved
 * on Done"), which the shipped bar omitted entirely.
 */
import { cleanup, render, screen } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { MoveBar, moveBarStatus } from './MoveBar';

afterEach(cleanup);

describe('moveBarStatus', () => {
  it("before any step: the hint to use the row's own arrows", () => {
    expect(moveBarStatus(0)).toBe('Use ↑ ↓ on the row');
  });

  it('singular, one place up or down', () => {
    expect(moveBarStatus(-1)).toBe('1 place up · saved on Done');
    expect(moveBarStatus(1)).toBe('1 place down · saved on Done');
  });

  it('plural, several places', () => {
    expect(moveBarStatus(-3)).toBe('3 places up · saved on Done');
    expect(moveBarStatus(2)).toBe('2 places down · saved on Done');
  });
});

describe('MoveBar renders the status line', () => {
  it('shows the heading name and the live status, updating with steps', () => {
    const { rerender } = render(
      <MoveBar name="Beds" steps={0} busy={false} onCancel={vi.fn()} onDone={vi.fn()} />,
    );
    expect(screen.getByText('Use ↑ ↓ on the row')).toBeTruthy();
    rerender(<MoveBar name="Beds" steps={2} busy={false} onCancel={vi.fn()} onDone={vi.fn()} />);
    expect(screen.getByText('2 places down · saved on Done')).toBeTruthy();
  });

  it('never clips the status line with an ellipsis, so "Done" stays visible on a phone', () => {
    render(<MoveBar name="Beds" steps={1} busy={false} onCancel={vi.fn()} onDone={vi.fn()} />);
    expect(screen.getByRole('status').className).not.toContain('truncate');
  });

  it('the status line is announced (role=status) for screen readers', () => {
    render(<MoveBar name="Beds" steps={1} busy={false} onCancel={vi.fn()} onDone={vi.fn()} />);
    expect(screen.getByRole('status').textContent).toBe('1 place down · saved on Done');
  });
});
