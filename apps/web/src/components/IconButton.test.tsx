/** @vitest-environment jsdom */
import { cleanup, render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { IconButton } from './IconButton';

afterEach(cleanup);

describe('IconButton', () => {
  it('is a 44px type=button with the pill, labelled, and fires onClick', async () => {
    const onClick = vi.fn();
    render(<IconButton icon="edit" aria-label="Edit “Frost”" onClick={onClick} />);
    const b = screen.getByRole('button', { name: 'Edit “Frost”' });
    expect(b.getAttribute('type')).toBe('button');
    expect(b.className).toContain('size-11');
    expect(b.className).toContain('before:rounded-pill');
    expect(b.className).toContain('before:bg-raised');
    expect(b.className).toContain('before:shadow-[var(--pill-shadow)]');
    expect(b.querySelector('svg')).not.toBeNull();
    await userEvent.click(b);
    expect(onClick).toHaveBeenCalledTimes(1);
  });

  it('follow overlaps the previous box by 6px; disabled does not fire', async () => {
    const onClick = vi.fn();
    render(<IconButton icon="new" position="follow" disabled aria-label="Add" onClick={onClick} />);
    const b = screen.getByRole('button', { name: 'Add' });
    expect(b.className).toContain('-ml-1.5');
    await userEvent.click(b);
    expect(onClick).not.toHaveBeenCalled();
  });
});
