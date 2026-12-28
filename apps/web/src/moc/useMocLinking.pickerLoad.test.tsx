/** @vitest-environment jsdom */
/**
 * Multi Review (t_8717d38c): the MOC picker loads through a bare
 * `React.lazy`, with no error boundary in its tree, so a failed import of
 * `MocPicker` throws uncaught during render — a crash, not a plain message
 * with Retry. This must behave like every other lazy surface audited for F1.
 */
import { cleanup, fireEvent, screen, waitFor } from '@testing-library/react';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import type { IndexNode, IndexSnapshot, NotesApi } from '../api/client';
import { installDialogPolyfill, renderWithQuery } from '../test-utils';
import { OverflowMenu } from '../components/OverflowMenu';

const node = (id: string, title: string, tags: string[]): IndexNode => ({
  id,
  title,
  aliases: [],
  file: `${id}.org`,
  level: 0,
  olp: null,
  tags,
  type: tags.includes('moc') ? 'moc' : 'note',
});
const MAP = node('map-1', 'Bean Map (MOC)', ['moc']);
const NOTE = node('note-1', 'Bean sprouts', []);
const INDEX: IndexSnapshot = { rev: 'r0', builtAt: '', nodes: [MAP, NOTE], links: [], root: null };

const api = {
  linkToMoc: vi.fn(() => Promise.resolve({ kind: 'done', rev: 'a'.repeat(40), paths: [] })),
  undoLink: vi.fn(() => Promise.resolve({ kind: 'done', rev: 'b'.repeat(40), paths: [] })),
  getNote: vi.fn(() => new Promise(() => undefined)),
} as unknown as NotesApi;

let restoreDialog: () => void;
beforeEach(() => {
  restoreDialog = installDialogPolyfill();
});
afterEach(() => {
  cleanup();
  restoreDialog();
  vi.restoreAllMocks();
  vi.doUnmock('./MocPicker');
  vi.resetModules();
});

it('a failed import of the MOC picker shows a plain message with Retry, not a crash', async () => {
  vi.doMock('./MocPicker', () => {
    throw new Error('chunk failed');
  });
  vi.resetModules();
  const { useMocLinking } = await import('./useMocLinking');
  function Harness() {
    const m = useMocLinking({
      api,
      note: { id: NOTE.id, title: NOTE.title, isMap: false },
      screenId: NOTE.id,
      parentId: null,
      serverRev: 'c'.repeat(40),
      index: INDEX,
      viewed: [],
      online: true,
      onOpen: () => undefined,
      reload: () => undefined,
    });
    return (
      <>
        <OverflowMenu label="More actions" items={m.menuItems} note={m.menuNote} />
        {m.overlay}
      </>
    );
  }
  renderWithQuery(<Harness />);
  fireEvent.click(screen.getByRole('button', { name: 'More actions' }));
  fireEvent.click(screen.getByRole('menuitem', { name: 'Link to MOC' }));
  await waitFor(() => expect(screen.getByRole('button', { name: 'Retry' })).toBeTruthy());
});
