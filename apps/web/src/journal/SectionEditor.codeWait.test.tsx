/** @vitest-environment jsdom */
/**
 * tasks.md 3.2 (gap found while verifying 3.8): the section field's own
 * code wait, previously a bare `React.lazy` with an immediate "Loading
 * editor..." text (no error boundary, and the heading's own text was
 * unmounted the instant the pencil was tapped). The section's own text now
 * stays up, with "Opening editor..." beside it, until the field's code is
 * ready; a failed import shows Retry in its place instead of nothing.
 */
import { act, cleanup, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { NoteResponse, NotesApi } from '../api/client';
import { installDialogPolyfill, renderWithQuery as render } from '../test-utils';
import { buildLookup } from '../read/lookup';
import { NoteScreen } from '../read/NoteScreen';
import { NOTE } from '../read/note-fixture';

let restoreDialog: () => void;
beforeEach(() => {
  restoreDialog = installDialogPolyfill();
});
afterEach(() => {
  cleanup();
  restoreDialog();
  vi.restoreAllMocks();
  vi.doUnmock('./SectionEditor');
  vi.resetModules();
});

const api: NotesApi = {
  getIndex: () => Promise.reject(new Error('unused')),
  search: () => Promise.reject(new Error('unused')),
  createNote: () => Promise.reject(new Error('unused')),
  getNote: () => Promise.resolve(NOTE as NoteResponse),
  saveNote: () => Promise.reject(new Error('unused')),
};

describe('the section field code wait (tasks.md 3.2)', () => {
  it("keeps the section's own text up, with Opening editor…, until the field is ready", async () => {
    render(
      <NoteScreen
        id={NOTE.id}
        api={api}
        lookup={buildLookup({ nodes: [NOTE] })}
        onOpen={() => undefined}
      />,
    );
    await screen.findByRole('heading', { level: 1, name: NOTE.title });
    const user = userEvent.setup();
    await user.click(screen.getByRole('button', { name: 'Edit “Plants”' }));
    // Still there (not swapped for a spinner) while CodeMirror's chunk loads.
    expect(screen.getByText('Opening editor…')).toBeTruthy();
    expect(document.body.textContent).toContain('Marginal');
    await screen.findByRole('textbox', { name: 'Edit “Plants”' });
    expect(screen.queryByText('Opening editor…')).toBeNull();
  });

  it('a failed import shows Retry in the field\u2019s place, the heading text gone with it', async () => {
    vi.doMock('./SectionEditor', () => {
      throw new Error('chunk failed');
    });
    vi.resetModules();
    const { NoteScreen: FreshNoteScreen } = await import('../read/NoteScreen');
    const { buildLookup: freshLookup } = await import('../read/lookup');
    render(
      <FreshNoteScreen
        id={NOTE.id}
        api={api}
        lookup={freshLookup({ nodes: [NOTE] })}
        onOpen={() => undefined}
      />,
    );
    await screen.findByRole('heading', { level: 1, name: NOTE.title });
    const user = userEvent.setup();
    await user.click(screen.getByRole('button', { name: 'Edit “Plants”' }));
    await waitFor(() => expect(screen.getByText('Could not load the editor.')).toBeTruthy());
    expect(screen.getByRole('button', { name: 'Retry' })).toBeTruthy();
  });
});
