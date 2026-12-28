/** @vitest-environment jsdom */
/**
 * Multi Review (t_8717d38c): the create flow's "parent MOC" picker also
 * loaded through a bare `React.lazy`, with no error boundary — a failed
 * import crashed instead of showing a plain message with Retry.
 */
import { cleanup, fireEvent, screen, waitFor } from '@testing-library/react';
import { afterEach, expect, it, vi } from 'vitest';
import type { NotesApi } from '../api/client';
import { renderWithQuery } from '../test-utils';

afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
  vi.doUnmock('../moc/MocPicker');
  vi.resetModules();
});

const api = {
  getIndex: vi.fn(() =>
    Promise.resolve({ rev: 'r0', builtAt: '', nodes: [], links: [], root: null }),
  ),
} as unknown as NotesApi;

it("a failed import of the create flow's parent picker shows a plain message with Retry, not a crash", async () => {
  vi.doMock('../moc/MocPicker', () => {
    throw new Error('chunk failed');
  });
  vi.resetModules();
  const { TitleStep } = await import('./CreateFlow');
  renderWithQuery(
    <TitleStep
      api={api}
      kind="note"
      online
      onCreated={() => undefined}
      onOpenExisting={() => undefined}
      now={() => new Date(2026, 11, 14, 12, 0)}
    />,
  );
  fireEvent.click(screen.getByRole('button', { name: /Choose a parent MOC/ }));
  await waitFor(() => expect(screen.getByRole('button', { name: 'Retry' })).toBeTruthy());
});
