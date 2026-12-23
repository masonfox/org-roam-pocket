/** @vitest-environment jsdom */
/**
 * Multi Review a11y-4: on the phone bottom sheet, a disabled item must stay
 * focusable (keyboard/screen-reader reachable) and expose its reason via
 * `aria-describedby`, matching the desktop `OverflowMenu`'s own pattern
 * (`OverflowMenu.tsx`: "a disabled item stays focusable and is marked
 * aria-disabled") two lines away for the same `⋯` control.
 */
import { cleanup, render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { installDialogPolyfill } from '../test-utils';
import { SectionActionsMenu } from './SectionActionsMenu';

let restoreDialog: () => void;
beforeEach(() => {
  restoreDialog = installDialogPolyfill();
  // Force the phone bottom-sheet path (coarse pointer or sub-768px width).
  window.matchMedia = ((query: string) => ({
    matches: query.includes('coarse'),
    media: query,
    addEventListener: () => undefined,
    removeEventListener: () => undefined,
  })) as unknown as typeof window.matchMedia;
});
afterEach(() => {
  cleanup();
  restoreDialog();
});

const actions = [
  { label: 'Add under', onSelect: vi.fn() },
  { label: 'Move up', onSelect: vi.fn(), disabled: true, why: 'First at the top level' },
  { label: 'Move down', onSelect: vi.fn() },
];

describe('SectionActionsMenu phone sheet: a disabled item is reachable and announced', () => {
  it('uses aria-disabled (not the native disabled attribute), so it stays focusable', async () => {
    const user = userEvent.setup();
    render(<SectionActionsMenu name="Beds" subtopicCount={0} ownNote={false} actions={actions} />);
    await user.click(screen.getByRole('button', { name: 'More actions for “Beds”' }));
    const item = screen.getByRole('button', { name: 'Move up' }) as HTMLButtonElement;
    expect(item.disabled).toBe(false);
    expect(item.getAttribute('aria-disabled')).toBe('true');
    item.focus();
    expect(document.activeElement).toBe(item);
  });

  it("the item's accessible description equals its own why", async () => {
    const user = userEvent.setup();
    render(<SectionActionsMenu name="Beds" subtopicCount={0} ownNote={false} actions={actions} />);
    await user.click(screen.getByRole('button', { name: 'More actions for “Beds”' }));
    const item = screen.getByRole('button', { name: 'Move up' });
    const describedBy = item.getAttribute('aria-describedby');
    expect(describedBy).toBeTruthy();
    expect(document.getElementById(describedBy as string)?.textContent).toBe(
      'First at the top level',
    );
  });

  it('a click or Enter on a disabled item is a no-op', async () => {
    const user = userEvent.setup();
    const onSelect = vi.fn();
    render(
      <SectionActionsMenu
        name="Beds"
        subtopicCount={0}
        ownNote={false}
        actions={[{ label: 'Move up', onSelect, disabled: true, why: 'First' }]}
      />,
    );
    await user.click(screen.getByRole('button', { name: 'More actions for “Beds”' }));
    await user.click(screen.getByRole('button', { name: 'Move up' }));
    expect(onSelect).not.toHaveBeenCalled();
    // The sheet stays open: a disabled item's click did nothing at all.
    expect(screen.getByRole('button', { name: 'Move up' })).toBeTruthy();
  });
});
