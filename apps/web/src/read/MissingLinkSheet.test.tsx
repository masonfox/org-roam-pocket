/** @vitest-environment jsdom */
/**
 * Task 4.3: the missing roam: link sheet, as a component test through the
 * note screen (in-memory API; the real API is in apps/web/test/read-view.test.tsx).
 */
import { act, cleanup, render, screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { installDialogPolyfill } from '../test-utils';
import { CREATE_LATER, CREATE_OFFLINE, MissingLinkSheet } from './MissingLinkSheet';
import { NOTE_NOT_FOUND } from './NoteScreen';
import { renderNote } from './note-fixture';

let restoreDialog: () => void;
let online = true;
beforeEach(() => {
  restoreDialog = installDialogPolyfill();
  online = true;
  vi.spyOn(window.navigator, 'onLine', 'get').mockImplementation(() => online);
});
afterEach(() => {
  cleanup();
  restoreDialog();
  vi.restoreAllMocks();
});

describe('missing roam: link sheet (task 4.3)', () => {
  it('opens from a missing link, names the title, and offers the three actions', async () => {
    await renderNote();
    await userEvent.click(screen.getByRole('button', { name: /Frog Spawn/u }));
    const sheet = screen.getByRole('dialog', { name: "“Frog Spawn” doesn't exist yet" });
    const create = within(sheet).getByRole('button', { name: 'Create as Note (permanent)' });
    const template = within(sheet).getByRole('button', { name: 'Choose a template…' });
    const cancel = within(sheet).getByRole('button', { name: 'Cancel' });
    // Creation lands in batch 8: both create actions are disabled stubs, with the reason.
    expect((create as HTMLButtonElement).disabled).toBe(true);
    expect((template as HTMLButtonElement).disabled).toBe(true);
    expect(create.getAttribute('aria-describedby')).toBe('missing-link-why');
    expect(within(sheet).getByText(CREATE_LATER)).toBeTruthy();
    expect((cancel as HTMLButtonElement).disabled).toBe(false);
    await userEvent.click(cancel);
    expect(screen.queryByRole('dialog')).toBeNull();
  });

  it('offline: the create actions say "Creating notes needs a connection", live', async () => {
    await renderNote();
    await userEvent.click(screen.getByRole('button', { name: /Frog Spawn/u }));
    const sheet = screen.getByRole('dialog');
    act(() => {
      online = false;
      window.dispatchEvent(new Event('offline'));
    });
    expect(within(sheet).getByText(CREATE_OFFLINE)).toBeTruthy();
    expect(CREATE_OFFLINE).toBe('Creating notes needs a connection');
    for (const name of ['Create as Note (permanent)', 'Choose a template…']) {
      expect((within(sheet).getByRole('button', { name }) as HTMLButtonElement).disabled).toBe(
        true,
      );
    }
    act(() => {
      online = true;
      window.dispatchEvent(new Event('online'));
    });
    expect(within(sheet).getByText(CREATE_LATER)).toBeTruthy();
  });

  it('the sheet alone: closed when title is null; Escape closes', () => {
    const onClose = vi.fn();
    const { rerender } = render(<MissingLinkSheet title={null} online onClose={onClose} />);
    expect(screen.queryByRole('dialog')).toBeNull();
    rerender(<MissingLinkSheet title="Pond Liner" online onClose={onClose} />);
    const cancel = new Event('cancel', { cancelable: true });
    act(() => {
      screen.getByRole('dialog').dispatchEvent(cancel);
    });
    expect(onClose).toHaveBeenCalledOnce();
  });

  it('an id link with no note explains it could not be found', async () => {
    await renderNote();
    await userEvent.click(screen.getByRole('button', { name: /a lost note/u }));
    expect(screen.getByRole('status').textContent).toBe(NOTE_NOT_FOUND);
    expect(screen.queryByRole('dialog')).toBeNull();
  });
});
