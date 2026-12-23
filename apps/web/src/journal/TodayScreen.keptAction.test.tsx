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
import { defaultStorage, readDraft, writeDraft } from '../editor/drafts';
import { buildLookup } from '../read/lookup';
import { PUSH_FAILED as PUSH_TOAST, withPushToast } from '../sync/useSync';
import { installDialogPolyfill, renderWithQuery as render } from '../test-utils';
import {
  DAY_DRAFT_CONFLICT,
  DAY_DRAFT_ELSEWHERE,
  sectionUnsaved,
  TodayScreen,
} from './TodayScreen';
import type { Clock } from './clock';
import { ACTION_CONFLICT, ACTION_NOT_SYNCED, UNDO_DELETE_REFUSED } from './useSectionActions';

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
  opts: {
    readBackFails?: boolean;
    /** The answer to every save after the first. */
    then?: SaveResult;
    /** What the server holds after a 202, when it merged something in. */
    merged?: string;
    /** Only the save's own read-back answers; the screen's refetch never lands. */
    screenRefetchHangs?: boolean;
  } = {},
) {
  let saved = false;
  let saves = 0;
  let readsAfterSave = 0;
  const sent: { text: string; baseRev: string }[] = [];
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
      if (saved && opts.screenRefetchHangs && ++readsAfterSave > 1)
        return new Promise(() => undefined);
      return Promise.resolve(note);
    },
    saveNote: async (_id, body) => {
      saved = true;
      sent.push({ text: body.text, baseRev: body.baseRev });
      const res = await (++saves > 1 && opts.then ? opts.then : answer);
      // A 200 and a 202 are both committed on the server (a 202 is only not pushed).
      if ((res.kind === 'saved' || res.kind === 'not-synced') && res.rev) {
        note = { ...note, rev: res.rev, text: opts.merged ?? body.text };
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
  // As the shell does on the live app: a 202 shows its own toast with Retry.
  const shellApi = withPushToast(api, () => showToast({ message: PUSH_TOAST, retry: true }));
  const screenFor = (date: string) => (
    <TodayScreen
      api={shellApi}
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
    sent,
    goTo: (date: string) => rerender(screenFor(date)),
    reconnect: () => (readsFail = false),
  };
}

/** The toast on screen: the shell has one slot, so the last one shown. */
const toastOf = (showToast: ReturnType<typeof vi.fn>) =>
  showToast.mock.lastCall?.[0] as {
    message: string;
    action?: { label: string; onAction: () => void };
  };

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
  const PUSH_FAILED: SaveResult = {
    kind: 'not-synced',
    rev: 'r2',
    message: 'Saved on the server, not pushed yet.',
  };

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

  it.each([
    ['offline', { kind: 'offline' }, ACTION_NOT_SYNCED],
    ['conflicting', { kind: 'conflict', conflictId: 'c1' }, ACTION_CONFLICT],
  ] as const)('an %s Delete says why and offers no Undo', async (_name, answer, message) => {
    const { showToast } = renderDay(answer);
    await deleteBeds();
    await waitFor(() => expect(showToast).toHaveBeenCalled(), WAIT);
    expect(toastOf(showToast)).toEqual({ message });
  });

  it('a Move answered 202 and read back leaves the push toast with Retry in place', async () => {
    const { showToast } = renderDay(PUSH_FAILED);
    await moveFrostDown();
    await waitFor(() => expect(screen.queryByRole('button', { name: 'Done' })).toBeNull(), WAIT);
    await waitFor(() => expect(button('Edit “Walk”').disabled).toBe(false), WAIT);
    expect(showToast.mock.calls).toEqual([[{ message: PUSH_TOAST, retry: true }]]);
  });

  it.each([
    ['is pushed', { kind: 'saved', rev: 'r3', changed: true }],
    ['is answered 202 too', { ...PUSH_FAILED, rev: 'r3' }],
  ] as const)(
    'a Delete answered 202 and read back offers Undo, and the Undo %s',
    async (_name, then) => {
      const { showToast, sent } = renderDay(PUSH_FAILED, { then });
      await deleteBeds();
      await waitFor(() => expect(toastOf(showToast)?.action?.label).toBe('Undo'), WAIT);
      expect(toastOf(showToast).message).toBe(`Deleted "Beds". ${PUSH_TOAST}`);
      await waitFor(
        () => expect(screen.queryByRole('button', { name: 'Edit “Beds”' })).toBeNull(),
        WAIT,
      );

      act(() => toastOf(showToast).action!.onAction());
      await screen.findByRole('button', { name: 'Edit “Beds”' }, WAIT);
      expect(sent[1]).toEqual({ baseRev: 'r2', text: TEXT });
      expect(showToast).not.toHaveBeenCalledWith({ message: UNDO_DELETE_REFUSED });
      // The delete's own draft must not outlive its Undo.
      await waitFor(() => expect(storedText()).toBeUndefined(), WAIT);
      expect(button('Edit “Walk”').disabled).toBe(false);
    },
  );

  it('a pushed Delete leaves no draft, and its Undo restores the text', async () => {
    const { showToast, sent } = renderDay(
      { kind: 'saved', rev: 'r2', changed: true },
      { then: { kind: 'saved', rev: 'r3', changed: true } },
    );
    await deleteBeds();
    await waitFor(() => expect(toastOf(showToast)?.action?.label).toBe('Undo'), WAIT);
    expect(toastOf(showToast).message).toBe('Deleted "Beds"');
    await waitFor(
      () => expect(screen.queryByRole('button', { name: 'Edit “Beds”' })).toBeNull(),
      WAIT,
    );
    act(() => toastOf(showToast).action!.onAction());
    await screen.findByRole('button', { name: 'Edit “Beds”' }, WAIT);
    expect(sent[1]).toEqual({ baseRev: 'r2', text: TEXT });
    expect(storedText()).toBeUndefined();
  });

  it.each([
    ['holds other typing', { text: '* Frost\n* Walk\ntyped\n' }],
    ['awaits the push of another commit', { baseRev: 'r9', committed: 'r9' }],
  ] as const)('Undo after a 202 keeps a draft that %s', async (_name, change) => {
    const { showToast } = renderDay(PUSH_FAILED, {
      then: { kind: 'saved', rev: 'r3', changed: true },
    });
    await deleteBeds();
    await waitFor(() => expect(toastOf(showToast)?.action?.label).toBe('Undo'), WAIT);
    await waitFor(
      () => expect(screen.queryByRole('button', { name: 'Edit “Beds”' })).toBeNull(),
      WAIT,
    );
    // Another tab has written the draft slot since the delete.
    const other = { ...readDraft(defaultStorage(), 'day-a')!, ...change, writer: 'another-tab' };
    writeDraft(defaultStorage(), other);
    act(() => toastOf(showToast).action!.onAction());
    await screen.findByRole('button', { name: 'Edit “Beds”' }, WAIT);
    expect(readDraft(defaultStorage(), 'day-a')).toMatchObject(change);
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

  /** The server's text after the move, with a line another device added. */
  const MERGED = '* Beds\nfrom elsewhere\n* Frost\n* Walk\n';

  it.each([
    ['offline', { kind: 'offline' }, undefined],
    ['a conflict', { kind: 'conflict', conflictId: 'c2' }, undefined],
    ['offline after a merged 202', { kind: 'offline' }, MERGED],
  ] as const)(
    'a Delete that fails after a 202 replaces the draft that only awaited the push: %s',
    async (_name, then, merged) => {
      const { showToast, sent } = renderDay(PUSH_FAILED, {
        then,
        ...(merged ? { merged } : {}),
      });
      await moveFrostDown();
      await waitFor(() => expect(showToast).toHaveBeenCalledTimes(1), WAIT);
      if (merged) await screen.findByText('from elsewhere', undefined, WAIT);
      await waitFor(() => expect(button('Edit “Walk”').disabled).toBe(false), WAIT);
      await deleteBeds();
      await waitFor(() => expect(showToast).toHaveBeenCalledTimes(2), WAIT);

      const committed = merged ?? MOVED;
      const deleted = '* Frost\n* Walk\n';
      const draft = readDraft(defaultStorage(), 'day-a');
      // Based on the 202's commit, so saving it later keeps the move.
      expect(draft).toMatchObject({ baseRev: 'r2', baseText: committed, text: deleted });
      expect(sent[1]).toEqual({ baseRev: 'r2', text: deleted });
      expect(
        screen.getByText(then.kind === 'conflict' ? DAY_DRAFT_CONFLICT : sectionUnsaved('Beds')),
      ).toBeTruthy();
      expect(button('Edit “Walk”').disabled).toBe(true);
    },
  );

  it('after a 202, a draft holding other typing is still not replaced', async () => {
    const { showToast } = renderDay(PUSH_FAILED, { then: { kind: 'offline' } });
    await moveFrostDown();
    await waitFor(() => expect(showToast).toHaveBeenCalledTimes(1), WAIT);
    await waitFor(() => expect(button('Edit “Walk”').disabled).toBe(false), WAIT);
    // Another tab typed since: its draft is no longer only awaiting the push.
    const typed = { ...readDraft(defaultStorage(), 'day-a')!, text: MOVED + 'typed\n' };
    writeDraft(defaultStorage(), { ...typed, writer: 'another-tab' });
    await deleteBeds();
    await waitFor(() => expect(showToast).toHaveBeenCalledTimes(2), WAIT);
    expect(storedText()).toBe(MOVED + 'typed\n');
  });

  it('a second action before the refetch lands is still based on the 202 commit', async () => {
    const { showToast, sent } = renderDay(PUSH_FAILED, {
      then: { kind: 'offline' },
      screenRefetchHangs: true,
    });
    await moveFrostDown();
    await waitFor(() => expect(showToast).toHaveBeenCalledTimes(1), WAIT);
    await waitFor(() => expect(button('Edit “Walk”').disabled).toBe(false), WAIT);
    await deleteBeds();
    await waitFor(() => expect(showToast).toHaveBeenCalledTimes(2), WAIT);
    expect(sent[1]).toEqual({ baseRev: 'r2', text: '* Frost\n* Walk\n' });
    expect(readDraft(defaultStorage(), 'day-a')).toMatchObject({
      baseRev: 'r2',
      baseText: MOVED,
      text: '* Frost\n* Walk\n',
    });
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
