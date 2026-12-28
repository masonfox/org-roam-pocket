/** @vitest-environment jsdom */
/**
 * tasks.md 3.2: the editor's own code wait. Read (and a section's own text,
 * covered separately) stays mounted until `EditorScreen`'s chunk is ready,
 * with "Opening editor…" by the Read/Edit control; a failed import shows
 * Retry without losing a stored draft, and a second tap while loading does
 * not start a second import.
 */
import { cleanup, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { writeDraft } from '../editor/drafts';
import { installDialogPolyfill, renderWithQuery as render } from '../test-utils';
import { NoteScreen } from './NoteScreen';
import { NOTE, api as noteApi, lookup } from './note-fixture';

let restoreDialog: () => void;
beforeEach(() => {
  restoreDialog = installDialogPolyfill();
  localStorage.clear();
});
afterEach(() => {
  cleanup();
  restoreDialog();
  localStorage.clear();
  vi.restoreAllMocks();
  vi.doUnmock('../editor/EditorScreen');
  vi.resetModules();
});

describe('editor code wait (tasks.md 3.2)', () => {
  it('keeps Read mounted and shows "Opening editor…" while the editor chunk is slow, then swaps once ready', async () => {
    const { NoteScreen: FreshNoteScreen } = await import('./NoteScreen');
    render(
      <FreshNoteScreen id="note-1" api={noteApi(NOTE)} lookup={lookup} onOpen={() => undefined} />,
    );
    await screen.findByRole('heading', { level: 1, name: 'Sample Pond' });
    const body = () => document.querySelector('[data-note-body]');
    expect(body()).not.toBeNull();
    await userEvent.click(screen.getByRole('radio', { name: 'Edit' }));
    // Read's own content (and the Wildlife heading text) is still there.
    expect(body()).not.toBeNull();
    expect(screen.getByText('Dug the Sample Pond.')).toBeTruthy();
    expect(screen.getByText('Opening editor…')).toBeTruthy();
    // A second tap while loading: still one Edit radio, nothing duplicated.
    await userEvent.click(screen.getByRole('radio', { name: 'Edit' }));
    expect(screen.getAllByRole('radio', { name: 'Edit' })).toHaveLength(1);
    await screen.findByRole('textbox', { name: 'Note text' });
    expect(body()).toBeNull();
    expect(screen.queryByText('Opening editor…')).toBeNull();
  });

  it('leaving while the editor chunk is still loading unmounts cleanly', async () => {
    const { unmount } = render(
      <NoteScreen id="note-1" api={noteApi(NOTE)} lookup={lookup} onOpen={() => undefined} />,
    );
    await screen.findByRole('heading', { level: 1, name: 'Sample Pond' });
    await userEvent.click(screen.getByRole('radio', { name: 'Edit' }));
    expect(screen.getByText('Opening editor…')).toBeTruthy();
    expect(() => unmount()).not.toThrow();
  });

  it('a failed import shows Retry, in place of Read, without losing a stored draft; Retry tries again', async () => {
    writeDraft(localStorage, {
      v: 1,
      noteId: NOTE.id,
      file: NOTE.file,
      baseRev: NOTE.rev,
      baseText: NOTE.text,
      text: `${NOTE.text}\nKept text.`,
      updatedAt: Date.now(),
    });
    vi.doMock('../editor/EditorScreen', () => {
      throw new Error('chunk failed');
    });
    vi.resetModules();
    const { NoteScreen: FreshNoteScreen } = await import('./NoteScreen');
    render(
      <FreshNoteScreen id="note-1" api={noteApi(NOTE)} lookup={lookup} onOpen={() => undefined} />,
    );
    await screen.findByRole('heading', { level: 1, name: 'Sample Pond' });
    // A stored draft opens in Edit automatically; no click needed.
    await waitFor(() => expect(screen.getByText('Could not load the editor.')).toBeTruthy());
    // Read stepped aside for the failure message (no duplicate content on screen).
    expect(document.querySelector('[data-note-body]')).toBeNull();
    // The stored draft was never touched by the failed import.
    expect(localStorage.getItem(`orp-draft:${NOTE.id}`)).toContain('Kept text.');
    // Retry makes a fresh import (still failing here, same module mock): the
    // same local message, not a crash or a second, stray mount.
    await userEvent.click(screen.getByRole('button', { name: 'Retry' }));
    await waitFor(() => expect(screen.getByText('Could not load the editor.')).toBeTruthy());
    expect(screen.getAllByText('Could not load the editor.')).toHaveLength(1);
  });
});
