/** @vitest-environment jsdom */
/**
 * "Open as note" on a journal day opens the day's file in Edit, once. Every
 * other way to a note still opens it in Read, and so does this one when Edit
 * has nothing to work on: offline, the device's copy, or a save still out.
 */
import { EditorView } from '@codemirror/view';
import { act, cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import {
  ApiError,
  type IndexNode,
  type IndexSnapshot,
  type NoteResponse,
  type NotesApi,
} from '../api/client';
import { DayNav } from './DayNav';
import { App, createApp } from '../App';
import { writeDraft } from '../editor/drafts';
import { beginSave, NOTE_STILL_SAVING } from '../editor/pending-saves';
import { OfflineCache } from '../offline/cache';
import {
  appReady,
  installDialogPolyfill,
  installMatchMedia,
  type FakeDarkQuery,
} from '../test-utils';
import { ThemeProvider } from '../theme/ThemeProvider';
import { markOpenedEntry } from '../shell/history';

const DAY = '2026-12-20';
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
const TEXT = '* Frost\nCover the beds.\n* Walk\nRound the pond.\n';
const NOTE: NoteResponse = { ...NODE, rev: 'r1', text: TEXT, backlinks: [] };
const INDEX: IndexSnapshot = {
  rev: 'r1',
  builtAt: '2026-12-20T00:00:00.000Z',
  nodes: [NODE],
  links: [],
  root: 'root-note',
};

let mq: FakeDarkQuery;
let restoreDialog: () => void;
beforeAll(() => {
  // jsdom has no layout: CodeMirror measures ranges when scrolling the cursor into view.
  const rect = () => ({ x: 0, y: 0, top: 0, left: 0, right: 0, bottom: 0, width: 0, height: 0 });
  Range.prototype.getClientRects = () => [] as unknown as DOMRectList;
  Range.prototype.getBoundingClientRect = () => rect() as DOMRect;
});
beforeEach(() => {
  window.localStorage.clear();
  mq = installMatchMedia(false);
  restoreDialog = installDialogPolyfill();
  Element.prototype.scrollIntoView = () => undefined;
});
afterEach(() => {
  cleanup();
  mq.restore();
  restoreDialog();
  vi.restoreAllMocks();
  window.history.replaceState(null, '', '#');
});

/** The app on the day's journal screen, over an in-memory server. */
async function openDay() {
  const server = { note: NOTE, offline: false, failing: false };
  const api: NotesApi = {
    getIndex: () => Promise.resolve(INDEX),
    getNote: () =>
      server.failing
        ? Promise.reject(new ApiError(500, 'Failed.'))
        : server.offline
          ? Promise.reject(new TypeError('Failed to fetch'))
          : Promise.resolve(server.note),
    search: () => Promise.reject(new Error('unused')),
    createNote: () => Promise.reject(new Error('unused')),
    saveNote: () => Promise.reject(new Error('unused')),
  };
  const cache = new OfflineCache();
  vi.spyOn(cache, 'note').mockImplementation(() =>
    Promise.resolve({ ...NOTE, fromCache: '2026-12-19T00:00:00.000Z' }),
  );
  window.history.replaceState(null, '', `#/today/${DAY}`);
  markOpenedEntry();
  const app = createApp(api, undefined, false, { cache });
  render(
    <ThemeProvider>
      <App app={app} />
    </ThemeProvider>,
  );
  await appReady();
  await screen.findByText('Cover the beds.');
  return server;
}

const user = () => userEvent.setup();
const openAsNote = () => screen.findByRole('link', { name: 'Open as note' });

function goTo(hash: string) {
  act(() => {
    window.location.hash = hash;
  });
}

async function editor(): Promise<EditorView> {
  const content = await screen.findByRole('textbox', { name: 'Note text' });
  const view = EditorView.findFromDOM(content);
  if (!view) throw new Error('no editor');
  return view;
}

const checked = (name: 'Read' | 'Edit') =>
  screen.getByRole<HTMLInputElement>('radio', { name }).checked;

/** The note screen is up, in Read, with no editor. */
async function inRead() {
  await screen.findByRole('radio', { name: 'Read' });
  await screen.findByRole('heading', { level: 1, name: 'Day A' });
  expect(window.location.hash).toBe('#/note/day-a');
  expect(checked('Read')).toBe(true);
  expect(screen.queryByRole('textbox', { name: 'Note text' })).toBeNull();
}

function setOffline() {
  vi.spyOn(navigator, 'onLine', 'get').mockReturnValue(false);
  act(() => {
    window.dispatchEvent(new Event('offline'));
  });
}

describe('Open as note', () => {
  it('opens the day in Edit with the cursor at the end', async () => {
    await openDay();
    await user().click(await openAsNote());
    const view = await editor();
    expect(checked('Edit')).toBe(true);
    expect(view.state.doc.toString()).toBe(TEXT);
    expect(view.state.selection.main.head).toBe(TEXT.length);
  });

  it("edits the server's text, not the copy the day screen had loaded", async () => {
    const server = await openDay();
    server.note = { ...NOTE, rev: 'r2', text: `${TEXT}* Added elsewhere\n` };
    await user().click(await openAsNote());
    expect((await editor()).state.doc.toString()).toBe(server.note.text);
  });

  it('a held link only says so: nothing is asked to open in Edit', () => {
    const onHeld = vi.fn();
    const onOpenNote = vi.fn();
    render(
      <DayNav
        day={DAY}
        isToday
        onDay={() => undefined}
        noteHref="#/note/day-a"
        held
        onHeld={onHeld}
        onOpenNote={onOpenNote}
      />,
    );
    fireEvent.click(screen.getByRole('link', { name: 'Open as note' }));
    expect(onHeld).toHaveBeenCalledOnce();
    expect(onOpenNote).not.toHaveBeenCalled();
  });

  it('a server error on the fresh read: the error, never the day screen copy; Retry edits', async () => {
    const server = await openDay();
    server.failing = true;
    await user().click(await openAsNote());
    await screen.findByText('Could not load this note.');
    expect(screen.queryByText('Cover the beds.')).toBeNull();
    expect(screen.queryByRole('textbox', { name: 'Note text' })).toBeNull();
    server.failing = false;
    server.note = { ...NOTE, rev: 'r2', text: `${TEXT}* Added elsewhere\n` };
    await user().click(screen.getByRole('button', { name: 'Retry' }));
    expect((await editor()).state.doc.toString()).toBe(server.note.text);
  });

  it('leaves every other way to the note in Read', async () => {
    await openDay();
    goTo('#/note/day-a');
    await inRead();
  });

  it('is used once: after Read, leaving and coming back stays in Read', async () => {
    await openDay();
    const u = user();
    await u.click(await openAsNote());
    await editor();
    await u.click(screen.getByRole('radio', { name: 'Read' }));
    await inRead();
    goTo(`#/today/${DAY}`);
    await screen.findByRole('link', { name: 'Open as note' });
    goTo('#/note/day-a');
    await inRead();
  });

  it('a later tap on Edit starts at the top, as for any note', async () => {
    await openDay();
    const u = user();
    await u.click(await openAsNote());
    await editor();
    await u.click(screen.getByRole('radio', { name: 'Read' }));
    await inRead();
    await u.click(screen.getByRole('radio', { name: 'Edit' }));
    expect((await editor()).state.selection.main.head).toBe(0);
  });

  it('a modified click (new tab) asks nothing of this tab', async () => {
    await openDay();
    const link = await openAsNote();
    // jsdom does not navigate on a modified click; the hash change stands for "later".
    fireEvent.click(link, { metaKey: true });
    goTo('#/note/day-a');
    await inRead();
  });

  it('offline: opens in Read and does not switch to Edit when back online', async () => {
    await openDay();
    setOffline();
    await user().click(await openAsNote());
    await inRead();
    vi.restoreAllMocks();
    act(() => {
      window.dispatchEvent(new Event('online'));
    });
    await inRead();
  });

  it("the device's copy (server unreachable): opens in Read and stays there", async () => {
    const server = await openDay();
    server.offline = true;
    await user().click(await openAsNote());
    await screen.findByText(/From cache/u, { selector: '[data-from-cache]' });
    await inRead();
    // The connection drops and returns: the server's note replaces the copy.
    setOffline();
    server.offline = false;
    vi.restoreAllMocks();
    act(() => {
      window.dispatchEvent(new Event('online'));
    });
    await waitFor(() => expect(document.querySelector('[data-from-cache]')).toBeNull());
    await inRead();
  });

  it('with a save of the day still out: opens in Read and says so', async () => {
    await openDay();
    const done = beginSave('day-a');
    try {
      await user().click(await openAsNote());
      await screen.findByText(NOTE_STILL_SAVING);
      await inRead();
    } finally {
      done();
    }
  });

  it('with a draft kept on this device: Edit offers the draft', async () => {
    await openDay();
    writeDraft(window.localStorage, {
      v: 1,
      noteId: 'day-a',
      file: NODE.file,
      baseRev: 'r1',
      baseText: TEXT,
      text: `${TEXT}Unsent line.\n`,
      updatedAt: 1,
    });
    await user().click(await openAsNote());
    expect((await editor()).state.doc.toString()).toBe(`${TEXT}Unsent line.\n`);
  });
});
