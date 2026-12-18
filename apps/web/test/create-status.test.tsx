/** @vitest-environment jsdom */
/**
 * Review N (open items 21 and 24): the status after a create, through the real
 * route. A successful create puts back what was showing, then opens the new
 * note in Edit; that idle editor must not cover a queued count or another
 * writer's Saving with Saved, and a save still running publishes its own
 * result afterwards.
 */
import { EditorView } from '@codemirror/view';
import { act, cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import type { NotesApi } from '../src/api/client';
import { App } from '../src/App';
import { markOpenedEntry } from '../src/shell/history';
import type { SyncStatus } from '../src/sync/status';
import {
  appReady,
  installDialogPolyfill,
  installMatchMedia,
  type FakeDarkQuery,
} from '../src/test-utils';
import { ThemeProvider } from '../src/theme/ThemeProvider';
import { READ_VIEW, startFixtureApi, type FixtureApi } from './fixture-api';

/**
 * The shell's starting status. Nothing writes a queued count before the sync
 * queue (batch 10), so the shell is started at one.
 */
const start = vi.hoisted(() => ({ status: null as SyncStatus | null }));
vi.mock('../src/sync/status-owner', async (importOriginal) => {
  const real = await importOriginal<typeof import('../src/sync/status-owner')>();
  return {
    ...real,
    statusOwner: (apply: (s: SyncStatus) => void, initial: SyncStatus) => {
      const first = start.status ?? initial;
      if (start.status) apply(start.status);
      return real.statusOwner(apply, first);
    },
  };
});

let mq: FakeDarkQuery;
let restoreDialog: () => void;
let fx: FixtureApi;

beforeAll(async () => {
  const rect = () => ({ x: 0, y: 0, top: 0, left: 0, right: 0, bottom: 0, width: 0, height: 0 });
  Range.prototype.getClientRects = () => [] as unknown as DOMRectList;
  Range.prototype.getBoundingClientRect = () => rect() as DOMRect;
  fx = await startFixtureApi(READ_VIEW);
  await import('../src/editor/EditorScreen');
});
afterAll(async () => {
  await fx.close();
});
beforeEach(() => {
  window.localStorage.clear();
  start.status = null;
  mq = installMatchMedia(false);
  restoreDialog = installDialogPolyfill();
});
afterEach(async () => {
  cleanup();
  await fx.settled();
  mq.restore();
  restoreDialog();
  vi.restoreAllMocks();
  window.location.hash = '';
});

const statuses = () =>
  [...document.querySelectorAll('[data-status]')].map((e) => e.getAttribute('data-status'));

async function openApp(hash: string, api: NotesApi) {
  act(() => {
    window.location.hash = hash;
    markOpenedEntry();
  });
  render(
    <ThemeProvider>
      <App api={api} />
    </ThemeProvider>,
  );
  await appReady();
}

async function editorView(): Promise<EditorView> {
  const content = await screen.findByRole('textbox', { name: 'Note text' });
  const view = EditorView.findFromDOM(content);
  if (!view) throw new Error('no editor');
  return view;
}

/** The fixture API with creates tracked and saves held until released. */
function heldApi() {
  const creates: Promise<unknown>[] = [];
  const waiting: (() => void)[] = [];
  const saves: Promise<unknown>[] = [];
  const api: NotesApi = {
    ...fx.api,
    createNote(body) {
      const p = fx.api.createNote(body);
      creates.push(p);
      return p;
    },
    saveNote(id, body, opts) {
      const p = new Promise<void>((resolve) => waiting.push(resolve)).then(() =>
        fx.api.saveNote(id, body, opts),
      );
      saves.push(p);
      return p;
    },
  };
  return {
    api,
    created: () => act(async () => void (await Promise.all(creates))),
    saveSent: () => waitFor(() => expect(waiting.length).toBeGreaterThan(0)),
    releaseSave: () =>
      act(async () => {
        waiting.shift()!();
        await Promise.all(saves);
      }),
  };
}

/** Creates a Note from the New tab's title step and waits for its editor. */
async function createFromNewTab(h: ReturnType<typeof heldApi>, title: string) {
  act(() => {
    window.location.hash = `#/new/note?title=${encodeURIComponent(title)}`;
  });
  await userEvent.click(await screen.findByRole('button', { name: 'Create note' }));
  await h.created();
  const view = await editorView();
  expect(view.state.doc.toString()).toContain(`#+title: ${title}\n`);
}

describe('a successful create, then the new note opens in Edit (review N)', () => {
  it('a queued count stays: the idle editor does not report Saved over it', async () => {
    start.status = { kind: 'queued', count: 2 };
    const h = heldApi();
    await openApp('#/new', h.api);
    expect(statuses()).toContain('queued');
    await createFromNewTab(h, 'Sample Cold Frame');
    expect(statuses()).toContain('queued');
    expect(statuses()).not.toContain('saved');
  });

  it("another note's save still running: Saving stays, then that save's own result shows", async () => {
    const h = heldApi();
    await openApp(`#/note/${encodeURIComponent(fx.idOf('Compost basics'))}`, h.api);
    await userEvent.click(await screen.findByRole('radio', { name: 'Edit' }));
    const view = await editorView();
    act(() => {
      view.dispatch({
        changes: { from: view.state.doc.length, insert: 'Typed before the create.\n' },
        userEvent: 'input.type',
      });
    });
    fireEvent.keyDown(view.contentDOM, { key: 's', ctrlKey: true });
    await h.saveSent();
    await waitFor(() => expect(statuses()).toContain('saving'));
    // Leave for the New tab while the save runs, and create a note there.
    await createFromNewTab(h, 'Sample Rain Barrel');
    expect(statuses()).toContain('saving');
    expect(statuses()).not.toContain('saved');
    await h.releaseSave();
    await waitFor(() => expect(statuses()).not.toContain('saving'));
    expect(statuses()).toContain('saved');
  });
});
