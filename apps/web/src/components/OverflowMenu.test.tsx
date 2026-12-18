/** @vitest-environment jsdom */
import { cleanup, render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { OverflowMenu, type MenuAction } from './OverflowMenu';

afterEach(cleanup);

function setup(items?: MenuAction[], note: string | null = null) {
  const first = vi.fn();
  const second = vi.fn();
  const list = items ?? [
    { label: 'First action', onSelect: first },
    { label: 'Second action', onSelect: second },
  ];
  render(
    <>
      <button type="button">Before</button>
      <OverflowMenu label="More actions" items={list} note={note} />
      <button type="button">After</button>
    </>,
  );
  const button = screen.getByRole('button', { name: 'More actions' });
  return { first, second, button, user: userEvent.setup() };
}

describe('OverflowMenu (C28)', () => {
  it('is a menu button: aria-haspopup, aria-expanded, a 44px target with the ellipsis icon', () => {
    const { button } = setup();
    expect(button.getAttribute('aria-haspopup')).toBe('menu');
    expect(button.getAttribute('aria-expanded')).toBe('false');
    expect(button.className).toContain('size-11');
    expect(button.querySelector('svg')!.getAttribute('data-icon')).toBe('ellipsis');
    expect(screen.queryByRole('menu')).toBeNull();
  });

  it('keyboard only: Tab to it, Enter opens on the first item, arrows move and wrap, Escape closes and returns focus', async () => {
    const { button, user, first } = setup();
    await user.tab();
    await user.tab();
    expect(document.activeElement).toBe(button);
    await user.keyboard('{Enter}');
    expect(button.getAttribute('aria-expanded')).toBe('true');
    const menu = screen.getByRole('menu');
    expect(menu.getAttribute('aria-labelledby')).toBe(button.id);
    expect(button.getAttribute('aria-controls')).toBe(menu.id);
    const items = screen.getAllByRole('menuitem');
    expect(items.map((i) => i.textContent)).toEqual(['First action', 'Second action']);
    expect(document.activeElement).toBe(items[0]);
    await user.keyboard('{ArrowDown}');
    expect(document.activeElement).toBe(items[1]);
    await user.keyboard('{ArrowDown}');
    expect(document.activeElement).toBe(items[0]);
    await user.keyboard('{ArrowUp}');
    expect(document.activeElement).toBe(items[1]);
    await user.keyboard('{Home}');
    expect(document.activeElement).toBe(items[0]);
    await user.keyboard('{End}');
    expect(document.activeElement).toBe(items[1]);
    await user.keyboard('{Escape}');
    expect(screen.queryByRole('menu')).toBeNull();
    expect(button.getAttribute('aria-expanded')).toBe('false');
    expect(document.activeElement).toBe(button);
    expect(first).not.toHaveBeenCalled();
  });

  it('Space opens it; Enter on an item runs it, closes the menu and returns focus to the button', async () => {
    const { button, user, second } = setup();
    button.focus();
    await user.keyboard(' ');
    expect(screen.getByRole('menu')).toBeTruthy();
    await user.keyboard('{ArrowDown}{Enter}');
    expect(second).toHaveBeenCalledOnce();
    expect(screen.queryByRole('menu')).toBeNull();
    expect(document.activeElement).toBe(button);
  });

  it('ArrowUp on the button opens it on the last item; ArrowDown on the first', async () => {
    const { button, user } = setup();
    button.focus();
    await user.keyboard('{ArrowUp}');
    expect(document.activeElement?.textContent).toBe('Second action');
    await user.keyboard('{Escape}');
    await user.keyboard('{ArrowDown}');
    expect(document.activeElement?.textContent).toBe('First action');
  });

  it('items are only reached with the arrows: Tab closes the menu and moves on', async () => {
    const { button, user } = setup();
    button.focus();
    await user.keyboard('{Enter}');
    for (const item of screen.getAllByRole('menuitem')) {
      expect(item.getAttribute('tabindex')).toBe('-1');
    }
    await user.tab();
    expect(screen.queryByRole('menu')).toBeNull();
    expect(document.activeElement).toBe(screen.getByRole('button', { name: 'After' }));
  });

  it('a click opens it, a press outside closes it', async () => {
    const { button, user, first } = setup();
    await user.click(button);
    expect(screen.getByRole('menu')).toBeTruthy();
    await user.click(screen.getByRole('button', { name: 'Before' }));
    expect(screen.queryByRole('menu')).toBeNull();
    expect(first).not.toHaveBeenCalled();
    // A second click on the button closes it too.
    await user.click(button);
    await user.click(button);
    expect(screen.queryByRole('menu')).toBeNull();
  });

  it('a disabled item stays focusable, is aria-disabled, says why, and does nothing', async () => {
    const onSelect = vi.fn();
    const { button, user } = setup(
      [{ label: 'Needs a connection', onSelect, disabled: true }],
      'Offline for now',
    );
    await user.click(button);
    const item = screen.getByRole('menuitem', { name: 'Needs a connection' });
    expect(document.activeElement).toBe(item);
    expect(item.getAttribute('aria-disabled')).toBe('true');
    expect(document.getElementById(item.getAttribute('aria-describedby')!)!.textContent).toBe(
      'Offline for now',
    );
    // The note sits outside the menu role (a menu owns only its items).
    expect(screen.getByRole('menu').contains(screen.getByText('Offline for now'))).toBe(false);
    await user.keyboard('{Enter}');
    await user.click(item);
    expect(onSelect).not.toHaveBeenCalled();
    expect(screen.getByRole('menu')).toBeTruthy();
  });

  it('items show the 2px accent ring outside them: a positive outline offset, never a negative one', async () => {
    const { button, user } = setup();
    await user.click(button);
    for (const item of screen.getAllByRole('menuitem')) {
      expect(item.className).toContain('focus-visible:outline-offset-2');
      expect(item.className).not.toContain('-outline-offset');
    }
  });

  it('renders nothing without items', () => {
    render(<OverflowMenu label="More actions" items={[]} />);
    expect(screen.queryByRole('button', { name: 'More actions' })).toBeNull();
  });
});
