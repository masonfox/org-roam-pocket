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
import {
  DAY_DRAFT_CONFLICT,
  DAY_DRAFT_ELSEWHERE,
  sectionUnsaved,
  TodayScreen,
} from './TodayScreen';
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
const NEXT_DAY = '2026-12-21';
const NEXT_NODE: IndexNode = {
  ...NODE,
  id: 'day-b',
  title: 'Day B',
  file: `journal/${NEXT_DAY}.org`,
};

function renderDay(
  answer: SaveResult | Promise<SaveResult>,
  opts: { readBackFails?: boolean } = {},
) {
  let saved = false;
  let readsFail = opts.readBackFails ?? false;
  let note: NoteResponse = { ...NODE, rev: 'r1', text: TEXT, backlinks: [] };
  const api: NotesApi = {
    getIndex: () => Promise.reject(new Error('unused')),
    search: () => Promise.reject(new Error('unused')),
    createNote: () => Promise.reject(new Error('unused')),
    getNote: (id) => {
      if (id === NEXT_NODE.id) {
        return Promise.resolve({ ...NEXT_NODE, rev: 'b1', text: '* Kitchen\n', backlinks: [] });
      }
      if (saved && readsFail) return Promise.reject(new Error('offline'));
      return Promise.resolve(note);
    },
    saveNote: async (_id, body) => {
      saved = true;
      const res = await answer;
      // A 202 is committed on the server, only not pushed.
      if (res.kind === 'not-synced' && res.rev) {
        note = { ...note, rev: res.rev, text: body.text };
      }
      return res;
    },
  };
  const index: IndexSnapshot = {
    rev: 'r1',
    builtAt: '',
    nodes: [NODE, NEXT_NODE],
    links: [],
    root: null,
  };
  const showToast = vi.fn();
  const screenFor = (date: string) => (
    <TodayScreen
      api={api}
      date={date}
      clock={clock}
      index={index}
      lookup={buildLookup(index)}
      indexError={false}
      onRetryIndex={() => undefined}
      onOpen={() => undefined}
      onDay={() => undefined}
      showToast={showToast}
    />
  );
  const { rerender } = render(screenFor(DAY));
  return {
    showToast,
    goTo: (date: string) => rerender(screenFor(date)),
    reconnect: () => (readsFail = false),
  };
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

  it('a 202 that could not be read back holds the pencils until its draft is settled', async () => {
    const { reconnect } = renderDay(
      { kind: 'not-synced', rev: 'r2', message: 'Saved on the server, not pushed yet.' },
      { readBackFails: true },
    );
    await moveFrostDown();
    await screen.findByText(sectionUnsaved('Frost'), undefined, WAIT);
    reconnect();
    fireEvent.click(await screen.findByRole('button', { name: 'Retry' }, WAIT));
    await screen.findByRole('button', { name: 'Edit “Walk”' }, WAIT);
    expect(button('Edit “Walk”').disabled).toBe(true);
    expect(storedText()).toBe(MOVED);
  });

  it('a save that settles after the day changed says nothing there, and does on return', async () => {
    let settle!: (res: SaveResult) => void;
    const { showToast, goTo } = renderDay(new Promise<SaveResult>((r) => (settle = r)));
    await moveFrostDown();
    await waitFor(() => expect(storedText()).toBe(MOVED), WAIT);
    goTo(NEXT_DAY);
    await screen.findByRole('button', { name: 'Edit “Kitchen”' }, WAIT);
    await act(async () => settle({ kind: 'offline' }));
    await waitFor(() => expect(readDraft(defaultStorage(), 'day-a')?.notSynced).toBe(true), WAIT);
    expect(screen.queryByText(sectionUnsaved('Frost'))).toBeNull();
    expect(button('Edit “Kitchen”').disabled).toBe(false);
    expect(showToast).not.toHaveBeenCalled();
    goTo(DAY);
    await screen.findByText(DAY_DRAFT_ELSEWHERE, undefined, WAIT);
  });
});
