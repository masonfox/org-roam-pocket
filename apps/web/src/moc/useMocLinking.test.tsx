/** @vitest-environment jsdom */
/**
 * Batch 12 review round 1 (tests-4): the "Linked to <MOC>" toast keeps its
 * Undo for exactly 4 seconds, on a controlled clock (no git: a stub API).
 */
import { act, cleanup, fireEvent, screen, within } from '@testing-library/react';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import type { IndexNode, IndexSnapshot, NotesApi } from '../api/client';
import { installDialogPolyfill, renderWithQuery } from '../test-utils';
import { OverflowMenu } from '../components/OverflowMenu';
import { useMocLinking } from './useMocLinking';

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

let restoreDialog: () => void;
beforeEach(async () => {
  restoreDialog = installDialogPolyfill();
  await import('./MocPicker');
});
afterEach(() => {
  cleanup();
  vi.useRealTimers();
  restoreDialog();
});

it('Undo is there at 3999 ms and gone at 4000 ms (round 1, tests-4)', async () => {
  renderWithQuery(<Harness />);
  fireEvent.click(screen.getByRole('button', { name: 'More actions' }));
  fireEvent.click(screen.getByRole('menuitem', { name: 'Link to MOC' }));
  const dialog = await screen.findByRole('dialog');
  const option = await within(dialog).findByRole('option', { name: /Bean Map/u });
  vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout'] });
  await act(async () => {
    fireEvent.click(option);
    // The stub's answer and the toast's render (microtasks only).
    for (let i = 0; i < 5; i++) await Promise.resolve();
  });
  expect(screen.getByText('Linked to Bean Map (MOC)')).toBeTruthy();
  act(() => {
    vi.advanceTimersByTime(3999);
  });
  expect(screen.getByRole('button', { name: 'Undo' })).toBeTruthy();
  act(() => {
    vi.advanceTimersByTime(1);
  });
  expect(screen.queryByRole('button', { name: 'Undo' })).toBeNull();
  expect(screen.queryByText('Linked to Bean Map (MOC)')).toBeNull();
});
