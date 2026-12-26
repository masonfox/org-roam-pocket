/** @vitest-environment jsdom */
/**
 * editor-spellcheck: every editor asks the browser to check spelling, and
 * autocorrect stays off so org syntax is never rewritten. Each editor is
 * mounted through its real screen or component; all data is invented.
 */
import { QueryClientProvider } from '@tanstack/react-query';
import { cleanup, fireEvent, render, screen } from '@testing-library/react';
import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import type { IndexNode, IndexSnapshot, NoteResponse, NotesApi } from '../api/client';
import { createQueryClient } from '../api/queries';
import { buildLookup } from '../read/lookup';
import { NOTE } from '../read/note-fixture';
import { NoteScreen } from '../read/NoteScreen';
import MergeEditor from '../sync/MergeEditor';
import { installDialogPolyfill, renderWithQuery } from '../test-utils';
import { TodayScreen } from './TodayScreen';
import type { Clock } from './clock';

let restoreDialog: () => void;
beforeAll(() => {
  const rect = () => ({ x: 0, y: 0, top: 0, left: 0, right: 0, bottom: 0, width: 0, height: 0 });
  Range.prototype.getClientRects = () => [] as unknown as DOMRectList;
  Range.prototype.getBoundingClientRect = () => rect() as DOMRect;
});
beforeEach(() => {
  localStorage.clear();
  restoreDialog = installDialogPolyfill();
});
afterEach(() => {
  cleanup();
  restoreDialog();
  vi.restoreAllMocks();
});

const WAIT = { timeout: 4000 };

function apiFor(note: NoteResponse): NotesApi {
  return {
    getIndex: () => Promise.reject(new Error('unused')),
    search: () => Promise.reject(new Error('unused')),
    createNote: () => Promise.reject(new Error('unused')),
    getNote: () => Promise.resolve(note),
    saveNote: () => Promise.reject(new Error('unused')),
  };
}

async function expectSpellcheck(name: string) {
  const content = await screen.findByRole('textbox', { name }, WAIT);
  expect(content.classList.contains('cm-content')).toBe(true);
  expect(content.getAttribute('spellcheck')).toBe('true');
  // CodeMirror's default, not set by the app: this catches an upgrade that changes it.
  expect(content.getAttribute('autocorrect')).toBe('off');
}

describe('spellcheck on, autocorrect off', () => {
  it('the note editor', async () => {
    renderWithQuery(
      <NoteScreen
        id={NOTE.id}
        api={apiFor(NOTE as NoteResponse)}
        lookup={buildLookup({ nodes: [NOTE] })}
        onOpen={() => undefined}
      />,
    );
    await screen.findByRole('heading', { level: 1, name: NOTE.title });
    fireEvent.click(screen.getByRole('radio', { name: 'Edit' }));
    await expectSpellcheck('Note text');
  });

  it('a journal section editor', async () => {
    const day = '2026-12-20';
    const node: IndexNode = {
      id: 'day-a',
      title: 'Day A',
      aliases: [],
      file: `journal/${day}.org`,
      level: 0,
      olp: null,
      tags: [],
      type: 'journal',
    };
    const index: IndexSnapshot = { nodes: [node], root: 'root', rev: 'r1', builtAt: '', links: [] };
    const clock: Clock = () => new Date(`${day}T12:00:00`);
    render(
      <QueryClientProvider client={createQueryClient()}>
        <TodayScreen
          api={apiFor({ ...node, rev: 'r1', text: '* Frost\nText.\n', backlinks: [] })}
          date={day}
          index={index}
          indexError={false}
          lookup={buildLookup(index)}
          clock={clock}
          onOpen={() => undefined}
          onDay={() => undefined}
          onRetryIndex={() => undefined}
        />
      </QueryClientProvider>,
    );
    fireEvent.click(await screen.findByRole('button', { name: 'Edit “Frost”' }, WAIT));
    await expectSpellcheck('Edit “Frost”');
  });

  it('the merge-by-hand editor', async () => {
    render(
      <MergeEditor
        title="Day A"
        initial={'* Frost\n'}
        busy={false}
        error={null}
        onDone={() => undefined}
        onCancel={() => undefined}
      />,
    );
    await expectSpellcheck('Note text');
  });
});
