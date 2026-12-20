/** @vitest-environment jsdom */
import { cleanup, render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { IconButton, IconButtonGroup, RowAction, RowActions } from './IconButton';

afterEach(cleanup);

describe('RowActions / RowAction (Today ghost actions)', () => {
  it('are ghost 44px type=button actions with a gap, no pill, each firing only its own handler', async () => {
    const edit = vi.fn();
    const add = vi.fn();
    render(
      <RowActions>
        <RowAction icon="edit" aria-label="Edit “Frost”" onClick={edit} />
        <RowAction icon="addChild" aria-label="Add under Frost" onClick={add} />
      </RowActions>,
    );
    const pencil = screen.getByRole('button', { name: 'Edit “Frost”' });
    const child = screen.getByRole('button', { name: 'Add under Frost' });
    const column = pencil.parentElement as HTMLElement;
    expect([...column.children]).toEqual([pencil, child]);
    expect(column.className).toContain('gap-1');
    for (const cls of ['rounded-pill', 'bg-raised', 'border-border', 'shadow-']) {
      expect(column.className).not.toContain(cls);
    }
    for (const b of [pencil, child]) {
      expect(b.getAttribute('type')).toBe('button');
      expect(b.className).toContain('size-11');
      expect(b.className).toContain('opacity-55');
      expect(b.className).toContain('bg-transparent');
      expect(b.className).toContain('after:inset-0');
      expect(b.querySelector('svg')).not.toBeNull();
    }
    // The add-child glyph is the indent arrow, not a plus.
    expect(child.querySelector('path')?.getAttribute('d')).toBe('M5 5v8h9M10 9l4 4-4 4');
    await userEvent.click(pencil);
    expect(edit).toHaveBeenCalledTimes(1);
    expect(add).not.toHaveBeenCalled();
    await userEvent.click(child);
    expect(add).toHaveBeenCalledTimes(1);
  });

  it('a disabled action does not fire; dimmed dims the column', async () => {
    const edit = vi.fn();
    const { container } = render(
      <RowActions dimmed>
        <RowAction icon="edit" disabled aria-label="Edit" onClick={edit} />
      </RowActions>,
    );
    const column = container.querySelector('[data-row-actions]') as HTMLElement;
    expect(column.dataset.dimmed).toBe('true');
    expect(column.className).toContain('opacity-60');
    await userEvent.click(screen.getByRole('button', { name: 'Edit' }));
    expect(edit).not.toHaveBeenCalled();
  });
});

describe('IconButtonGroup / IconButton', () => {
  it('is one pill holding two labelled 44px type=button halves; each fires only its own handler', async () => {
    const edit = vi.fn();
    const add = vi.fn();
    render(
      <IconButtonGroup>
        <IconButton icon="edit" aria-label="Edit “Frost”" onClick={edit} />
        <IconButton icon="new" aria-label="Add under Frost" onClick={add} />
      </IconButtonGroup>,
    );
    const pencil = screen.getByRole('button', { name: 'Edit “Frost”' });
    const plus = screen.getByRole('button', { name: 'Add under Frost' });
    const group = pencil.parentElement as HTMLElement;
    expect(group.dataset.iconButtonGroup).toBe('true');
    expect([...group.children]).toEqual([pencil, plus]);
    // One pill: the group is the visible shape, not the buttons.
    for (const cls of [
      'rounded-pill',
      'bg-raised',
      'border-border',
      'shadow-[var(--pill-shadow)]',
    ]) {
      expect(group.className).toContain(cls);
    }
    for (const b of [pencil, plus]) {
      expect(b.getAttribute('type')).toBe('button');
      expect(b.className).toContain('size-11');
      expect(b.className).toContain('text-muted');
      expect(b.className).not.toContain('bg-raised');
      expect(b.querySelector('svg')).not.toBeNull();
    }
    // The divider is the plus's left edge; the pencil has none. No overlap margins.
    expect(plus.className).toContain('not-first:before:w-px');
    expect(pencil.className).not.toMatch(/(^|\s)-m[lr]-/u);
    expect(plus.className).not.toMatch(/(^|\s)-m[lr]-/u);
    await userEvent.click(pencil);
    expect(edit).toHaveBeenCalledTimes(1);
    expect(add).not.toHaveBeenCalled();
    await userEvent.click(plus);
    expect(add).toHaveBeenCalledTimes(1);
    expect(edit).toHaveBeenCalledTimes(1);
  });

  it('a disabled half does not fire; dimmed dims the whole pill', async () => {
    const edit = vi.fn();
    const add = vi.fn();
    const { container } = render(
      <IconButtonGroup dimmed>
        <IconButton icon="edit" disabled aria-label="Edit" onClick={edit} />
        <IconButton icon="new" disabled aria-label="Add" onClick={add} />
      </IconButtonGroup>,
    );
    const group = container.querySelector('[data-icon-button-group]') as HTMLElement;
    expect(group.dataset.dimmed).toBe('true');
    expect(group.className).toContain('opacity-55');
    await userEvent.click(screen.getByRole('button', { name: 'Edit' }));
    await userEvent.click(screen.getByRole('button', { name: 'Add' }));
    expect(edit).not.toHaveBeenCalled();
    expect(add).not.toHaveBeenCalled();
  });
});
