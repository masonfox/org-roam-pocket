/** @vitest-environment jsdom */
/**
 * A Move or Delete on Today that does not reach the server keeps a whole-note
 * draft. Today has to say so and hold its pencils: a section field opened
 * afterwards writes the same draft slot and would replace the kept change.
 */
import { EditorView } from '@codemirror/view';
import { act, cleanup, fireEvent, screen, waitFor } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { IndexNode, IndexSnapshot, NoteResponse, NotesApi, SaveResult } from '../api/client';
import { defaultStorage, readDraft } from '../editor/drafts';
import { buildLookup } from '../read/lookup';
import { installDialogPolyfill, renderWithQuery as render } from '../test-utils';
import { DAY_DRAFT_CONFLICT, sectionUnsaved, TodayScreen } from './TodayScreen';
import type { Clock } from './clock';

let restoreDialog: () => void;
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
const DAY = '2026-12-20';
const TEXT = '* Frost\n* Beds\n* Walk\n';
/** The text after Frost moves one place down. */
const MOVED = '* Beds\n* Frost\n* Walk\n';
const NODE: IndexNode = {
  id: 'day-a',
  title: 'Day A',
  aliases: [],
  file: `journal/${DAY}.org`,
  level: 0,
  olp: null,
  tags: [],
  type: 'journal',
};
const clock: Clock = () => new Date(`${DAY}T12:00:00`);

function renderDay(answer: SaveResult) {
  let note: NoteResponse = { ...NODE, rev: 'r1', text: TEXT, backlinks: [] };
  const api: NotesApi = {
    getIndex: () => Promise.reject(new Error('unused')),
    search: () => Promise.reject(new Error('unused')),
    createNote: () => Promise.reject(new Error('unused')),
    getNote: () => Promise.resolve(note),
    saveNote: (_id, body) => {
      // A 202 is committed on the server, only not pushed.
      if (answer.kind === 'not-synced' && answer.rev) {
        note = { ...note, rev: answer.rev, text: body.text };
      }
      return Promise.resolve(answer);
    },
  };
  const index: IndexSnapshot = { rev: 'r1', builtAt: '', nodes: [NODE], links: [], root: null };
  const showToast = vi.fn();
  render(
    <TodayScreen
      api={api}
      date={DAY}
      clock={clock}
      index={index}
      lookup={buildLookup(index)}
      indexError={false}
      onRetryIndex={() => undefined}
      onOpen={() => undefined}
      onDay={() => undefined}
      showToast={showToast}
    />,
  );
  return { showToast };
}

const button = (name: string) => screen.getByRole('button', { name }) as HTMLButtonElement;
const storedText = () => readDraft(defaultStorage(), 'day-a')?.text;

async function moveFrostDown() {
  await screen.findByRole('button', { name: 'Edit “Frost”' }, WAIT);
  fireEvent.keyDown(button('Edit “Frost”'), { key: 'ArrowDown', altKey: true });
  fireEvent.click(await screen.findByRole('button', { name: 'Done' }, WAIT));
}

async function deleteBeds() {
  await screen.findByRole('button', { name: 'Edit “Beds”' }, WAIT);
  fireEvent.click(button('More actions for “Beds”'));
  const item = screen.queryByRole('menuitem', { name: /^Delete/ }) ?? button('Delete');
  fireEvent.click(item);
}

/** Tries to edit Walk, as a user would: types into its field if one opens. */
async function typeUnderWalk() {
  fireEvent.click(button('Edit “Walk”'));
  const field = await screen
    .findByRole('textbox', { name: 'Edit “Walk”' }, { timeout: 1500 })
    .catch(() => null);
  if (!field) return;
  const view = EditorView.findFromDOM(field)!;
  act(() => view.dispatch({ changes: { from: view.state.doc.length, insert: ' more' } }));
  // The draft writer coalesces for 250 ms.
  await act(() => new Promise((r) => setTimeout(r, 400)));
}

describe('Today: a Move or Delete that did not reach the server', () => {
  it('a conflicting Move keeps its draft, says so, and another heading cannot replace it', async () => {
    renderDay({ kind: 'conflict', conflictId: 'c1' });
    await moveFrostDown();
    await waitFor(() => expect(storedText()).toBe(MOVED), WAIT);
    await waitFor(() => expect(button('Edit “Walk”')).toBeTruthy(), WAIT);
    await typeUnderWalk();
    expect(storedText()).toBe(MOVED);
    expect(screen.getByText(DAY_DRAFT_CONFLICT)).toBeTruthy();
    expect(button('Edit “Walk”').disabled).toBe(true);
  });

  it('an offline Delete keeps its draft, names the heading, and holds the pencils', async () => {
    renderDay({ kind: 'offline' });
    await deleteBeds();
    await waitFor(() => expect(storedText()).toBe('* Frost\n* Walk\n'), WAIT);
    await waitFor(() => expect(button('Edit “Walk”')).toBeTruthy(), WAIT);
    await typeUnderWalk();
    expect(storedText()).toBe('* Frost\n* Walk\n');
    expect(screen.getByText(sectionUnsaved('Beds'))).toBeTruthy();
    expect(button('Edit “Walk”').disabled).toBe(true);
  });

  it('a 202 is on the server: the change shows and nothing needs to wait', async () => {
    const { showToast } = renderDay({
      kind: 'not-synced',
      rev: 'r2',
      message: 'Saved on the server, not pushed yet.',
    });
    await moveFrostDown();
    await waitFor(() => expect(showToast).toHaveBeenCalled(), WAIT);
    await waitFor(() => expect(button('Edit “Walk”').disabled).toBe(false), WAIT);
    expect(screen.queryByText(sectionUnsaved('Frost'))).toBeNull();
  });
});
