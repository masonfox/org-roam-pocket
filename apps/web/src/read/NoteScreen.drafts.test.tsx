/** @vitest-environment jsdom */
/**
 * Pilot T6: the section pencils and pluses against the note's other drafts,
 * and offline. One draft per note lives on this device (`orp-draft:<id>`); the
 * section field and the whole-note editor share it. Precedence: a stored draft
 * opens in the note's own editor, and while one is stored the controls wait and
 * say why. Notes have no offline queue in v1: offline, the controls wait and
 * say that a connection is needed.
 */
import { EditorView } from '@codemirror/view';
import { act, cleanup, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import type { NoteResponse, NotesApi, SaveRequest, SaveResult } from '../api/client';
import { CONFLICT_PLACEHOLDER } from '../editor/EditorScreen';
import { readDraft, writeDraft, type Draft } from '../editor/drafts';
import { beginSave } from '../editor/pending-saves';
import { installDialogPolyfill, renderWithQuery as render } from '../test-utils';
import { DRAFT_WAITS_OFFLINE, NoteScreen, SECTION_NOTICE, SECTION_OFFLINE } from './NoteScreen';
import { buildLookup } from './lookup';
import { NOTE } from './note-fixture';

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
const CONTROLS = /^(Edit “|More actions for “)/u;

function memoryApi(initial: NoteResponse = NOTE, answer?: SaveResult) {
  let note = initial;
  const saves: SaveRequest[] = [];
  const api: NotesApi = {
    getIndex: () => Promise.reject(new Error('unused')),
    search: () => Promise.reject(new Error('unused')),
    createNote: () => Promise.reject(new Error('unused')),
    getNote: () => Promise.resolve(note),
    saveNote: (_id, body) => {
      saves.push(body);
      if (answer) return Promise.resolve(answer);
      note = { ...note, rev: `r${saves.length + 1}`, text: body.text };
      return Promise.resolve({ kind: 'saved', rev: note.rev, changed: true });
    },
  };
  return { api, saves };
}

async function renderIt(api: NotesApi, note: NoteResponse = NOTE) {
  render(
    <NoteScreen
      id={note.id}
      api={api}
      lookup={buildLookup({ nodes: [note] })}
      onOpen={() => undefined}
    />,
  );
  await screen.findByRole('heading', { level: 1, name: note.title });
}

const draftOf = (text: string, extra: Partial<Draft> = {}): Draft => ({
  v: 1,
  noteId: NOTE.id,
  file: NOTE.file,
  baseRev: NOTE.rev,
  baseText: NOTE.text,
  text,
  updatedAt: Date.now(),
  ...extra,
});
/** One section changed (a section field's shape). */
const SECTION_DRAFT = NOTE.text.replace('* Wildlife', '* Wildlife\nHerons.');
/** Two sections changed: only the whole-note editor can hold it. */
const WHOLE_DRAFT = SECTION_DRAFT.replace('** Marginal', '** Marginal\nReeds.');

const noteEditor = async () => {
  const content = await screen.findByRole('textbox', { name: 'Note text' }, WAIT);
  return EditorView.findFromDOM(content as HTMLElement)!;
};
const fieldView = async (label: string) => {
  const content = await screen.findByRole('textbox', { name: label }, WAIT);
  return EditorView.findFromDOM(content as HTMLElement)!;
};
const controls = () => screen.getAllByRole('button', { name: CONTROLS }) as HTMLButtonElement[];
const allWait = () => {
  for (const b of controls()) expect(b.disabled).toBe(true);
};
const noticeText = () => document.querySelector('[data-section-notice]')?.textContent ?? '';
const setOnline = (online: boolean) => {
  vi.spyOn(navigator, 'onLine', 'get').mockReturnValue(online);
  act(() => {
    window.dispatchEvent(new Event(online ? 'online' : 'offline'));
  });
};
/** Opens the "Add under" field from heading `name`'s `⋯` menu. */
async function addUnder(user: ReturnType<typeof userEvent.setup>, name: string) {
  await user.click(screen.getByRole('button', { name: `More actions for “${name}”` }));
  const item =
    screen.queryByRole('menuitem', { name: 'Add under' }) ??
    (await screen.findByRole('button', { name: 'Add under' }));
  await user.click(item);
}

describe('draft precedence: the note’s own editor wins on arrival', () => {
  for (const [name, text, extra] of [
    ['a whole-note (several sections) draft', WHOLE_DRAFT, {}],
    ['a one-section draft', SECTION_DRAFT, {}],
    ['a conflict draft', SECTION_DRAFT, { conflictId: 'c-1' }],
  ] as const) {
    it(`${name} opens in Edit, not in a section field, and sends nothing`, async () => {
      writeDraft(localStorage, draftOf(text, extra));
      const mem = memoryApi();
      await renderIt(mem.api);
      expect((await noteEditor()).state.doc.toString()).toBe(text);
      expect(screen.queryByRole('textbox', { name: /^(Edit|Add under)/u })).toBeNull();
      expect(screen.queryByRole('button', { name: CONTROLS })).toBeNull();
      expect(mem.saves).toHaveLength(0);
      expect(readDraft(localStorage, NOTE.id)?.text).toBe(text);
    });
  }
});

describe('a draft the note editor keeps outranks the controls', () => {
  it('a refused Done keeps the draft: the controls wait, the notice offers Edit, no section is sent', async () => {
    const mem = memoryApi(NOTE, { kind: 'refused', status: 403, message: 'Writes disabled' });
    writeDraft(localStorage, draftOf(WHOLE_DRAFT));
    await renderIt(mem.api);
    await noteEditor();
    const user = userEvent.setup();
    await user.click(screen.getByRole('button', { name: 'Done' }));
    await waitFor(() => expect(mem.saves).toHaveLength(1), WAIT);
    await waitFor(
      () =>
        expect((screen.getByRole('radio', { name: 'Read' }) as HTMLInputElement).checked).toBe(
          true,
        ),
      WAIT,
    );
    await waitFor(() => allWait(), WAIT);
    expect(noticeText()).toContain(SECTION_NOTICE.elsewhere);
    // A tap on a waiting control changes nothing.
    await user.click(screen.getByRole('button', { name: 'Edit “Wildlife”' }));
    expect(screen.queryByRole('textbox', { name: /^Edit “/u })).toBeNull();
    expect(mem.saves).toHaveLength(1);
    // The notice leads to the editor, which holds the draft.
    await user.click(screen.getByRole('button', { name: 'Open in Edit' }));
    expect((await noteEditor()).state.doc.toString()).toBe(WHOLE_DRAFT);
    expect(readDraft(localStorage, NOTE.id)?.text).toBe(WHOLE_DRAFT);
  });

  it('a stored conflict draft: Back to Read leaves the controls waiting with the conflict notice', async () => {
    writeDraft(localStorage, draftOf(SECTION_DRAFT, { conflictId: 'c-1' }));
    const mem = memoryApi();
    await renderIt(mem.api);
    await screen.findByText(CONFLICT_PLACEHOLDER);
    const user = userEvent.setup();
    await user.click(screen.getByRole('button', { name: 'Back to Read' }));
    await waitFor(() => allWait(), WAIT);
    expect(noticeText()).toContain(SECTION_NOTICE.conflict);
    expect(mem.saves).toHaveLength(0);
    expect(readDraft(localStorage, NOTE.id)?.conflictId).toBe('c-1');
  });

  it('a draft that saves cleanly frees the controls again', async () => {
    writeDraft(localStorage, draftOf(WHOLE_DRAFT));
    const mem = memoryApi();
    await renderIt(mem.api);
    await noteEditor();
    const user = userEvent.setup();
    await user.click(screen.getByRole('button', { name: 'Done' }));
    await waitFor(() => expect(mem.saves).toHaveLength(1), WAIT);
    expect(mem.saves[0]?.text).toBe(WHOLE_DRAFT);
    await waitFor(() => {
      const b = controls();
      expect(b.every((x) => !x.disabled)).toBe(true);
    }, WAIT);
    expect(document.querySelector('[data-section-notice]')).toBeNull();
    expect(readDraft(localStorage, NOTE.id)).toBeNull();
  });
});

describe('the editor-draft notice does not act on a field or a save in progress', () => {
  it('a draft that appears in storage while a section field is open does not raise the notice over it', async () => {
    const mem = memoryApi();
    await renderIt(mem.api);
    // Another tab keeps a draft of this note after this page loaded it.
    writeDraft(localStorage, draftOf(WHOLE_DRAFT));
    const user = userEvent.setup();
    await addUnder(user, 'Wildlife');
    await fieldView('Add under Wildlife');
    expect(document.querySelector('[data-section-notice]')).toBeNull();
    expect(mem.saves).toHaveLength(0);
  });

  it('a save in flight holds the check; when it settles the stored draft is looked at', async () => {
    const mem = memoryApi();
    await renderIt(mem.api);
    writeDraft(localStorage, draftOf(WHOLE_DRAFT));
    // The save starting wakes the check; it holds while the save is out.
    let end: (() => void) | null = null;
    act(() => {
      end = beginSave(NOTE.id);
    });
    try {
      expect(document.querySelector('[data-section-notice]')).toBeNull();
    } finally {
      // A failed assertion must not leave a save out for the next tests.
      act(() => (end as (() => void) | null)?.());
    }
    await waitFor(() => expect(noticeText()).toContain(SECTION_NOTICE.elsewhere), WAIT);
    allWait();
  });

  it('a stored draft equal to the server’s text is no draft: nothing waits', async () => {
    writeDraft(localStorage, draftOf(NOTE.text, { baseRev: 'r0' }));
    const mem = memoryApi();
    await renderIt(mem.api);
    await waitFor(() => expect(controls().every((b) => !b.disabled)).toBe(true), WAIT);
    expect(document.querySelector('[data-section-notice]')).toBeNull();
  });
});

describe('a section’s kept text and the note editor share one draft', () => {
  it('a section draft kept after a failed send opens in the note editor; Done then saves it with another edit', async () => {
    let fail = true;
    let note = NOTE;
    const saves: SaveRequest[] = [];
    const api: NotesApi = {
      getIndex: () => Promise.reject(new Error('unused')),
      search: () => Promise.reject(new Error('unused')),
      createNote: () => Promise.reject(new Error('unused')),
      getNote: () => Promise.resolve(note),
      saveNote: (_id, body) => {
        saves.push(body);
        // Committed on the server, not pushed: the server's note is now that text.
        note = { ...note, rev: fail ? 'r2' : 'r3', text: body.text };
        if (fail) return Promise.resolve({ kind: 'not-synced', rev: 'r2', message: 'Not synced.' });
        return Promise.resolve({ kind: 'saved', rev: 'r3', changed: true });
      },
    };
    await renderIt(api);
    const user = userEvent.setup();
    await addUnder(user, 'Wildlife');
    const view = await fieldView('Add under Wildlife');
    act(() => {
      view.dispatch({ changes: { from: view.state.doc.length, insert: 'Herons' } });
    });
    await user.click(screen.getByRole('button', { name: 'Add' }));
    await screen.findByText(SECTION_NOTICE.unsaved, { exact: false });
    allWait();
    // The editor holds the section's text; one more edit rides along in the same draft.
    await user.click(screen.getByRole('button', { name: 'Open in Edit' }));
    const editor = await noteEditor();
    expect(editor.state.doc.toString()).toContain('* Herons');
    act(() => {
      editor.dispatch({
        changes: { from: editor.state.doc.length, insert: '\nTouched.' },
        userEvent: 'input.type',
      });
    });
    const typed = editor.state.doc.toString();
    fail = false;
    await user.click(screen.getByRole('button', { name: 'Done' }));
    await waitFor(() => expect(saves).toHaveLength(2), WAIT);
    expect(saves[1]?.text).toBe(typed);
    expect(saves[1]?.text).toContain('* Herons');
    await waitFor(() => expect(readDraft(localStorage, NOTE.id)).toBeNull(), WAIT);
  });

  it('a section save that conflicts keeps the text, the controls wait, and Edit shows the read-only conflict', async () => {
    const mem = memoryApi(NOTE, { kind: 'conflict', conflictId: 'c-9' });
    await renderIt(mem.api);
    const user = userEvent.setup();
    await addUnder(user, 'Wildlife');
    const view = await fieldView('Add under Wildlife');
    act(() => {
      view.dispatch({ changes: { from: view.state.doc.length, insert: 'Herons' } });
    });
    await user.click(screen.getByRole('button', { name: 'Add' }));
    // The conflict stays open in the field, where it is seen; Close keeps the draft.
    await screen.findByText(CONFLICT_PLACEHOLDER);
    allWait();
    await user.click(screen.getByRole('button', { name: 'Close' }));
    await waitFor(() => expect(noticeText()).toContain(SECTION_NOTICE.conflict), WAIT);
    allWait();
    expect(mem.saves).toHaveLength(1);
    expect(readDraft(localStorage, NOTE.id)?.conflictId).toBe('c-9');
    await user.click(screen.getByRole('button', { name: 'Open in Edit' }));
    await screen.findByText(CONFLICT_PLACEHOLDER);
    const editor = await noteEditor();
    expect(editor.state.facet(EditorView.editable)).toBe(false);
    expect(editor.state.doc.toString()).toContain('* Herons');
  });
});

describe('offline: connection required, said on screen', () => {
  it('the controls wait and a status region says an edit or add needs a connection', async () => {
    vi.spyOn(navigator, 'onLine', 'get').mockReturnValue(false);
    const mem = memoryApi();
    await renderIt(mem.api);
    allWait();
    const region = document.querySelector('[data-section-offline]') as HTMLElement;
    expect(region.getAttribute('aria-live')).toBe('polite');
    expect(region.textContent).toBe(SECTION_OFFLINE);
    expect(mem.saves).toHaveLength(0);
  });

  it('the status region is there while online (empty), so the reason is announced when it appears', async () => {
    const mem = memoryApi();
    await renderIt(mem.api);
    const region = document.querySelector('[data-section-offline]') as HTMLElement;
    expect(region.textContent).toBe('');
    setOnline(false);
    await waitFor(() => expect(region.textContent).toBe(SECTION_OFFLINE));
    // The same node: the region was not swapped in.
    expect(document.querySelector('[data-section-offline]')).toBe(region);
    allWait();
    setOnline(true);
    await waitFor(() => expect(region.textContent).toBe(''));
    await waitFor(() => expect(controls().every((b) => !b.disabled)).toBe(true));
  });

  it('a draft stored on this device waits offline, shown and not editable, and opens when back online', async () => {
    vi.spyOn(navigator, 'onLine', 'get').mockReturnValue(false);
    writeDraft(localStorage, draftOf(SECTION_DRAFT));
    const mem = memoryApi();
    await renderIt(mem.api);
    expect(await screen.findByText(DRAFT_WAITS_OFFLINE)).toBeTruthy();
    expect(screen.queryByRole('textbox')).toBeNull();
    expect(mem.saves).toHaveLength(0);
    expect(readDraft(localStorage, NOTE.id)?.text).toBe(SECTION_DRAFT);
    setOnline(true);
    expect((await noteEditor()).state.doc.toString()).toBe(SECTION_DRAFT);
  });

  it('dropping offline with a section field open keeps the text and the field, and sends nothing until Save', async () => {
    const mem = memoryApi();
    await renderIt(mem.api);
    const user = userEvent.setup();
    await addUnder(user, 'Wildlife');
    const view = await fieldView('Add under Wildlife');
    act(() => {
      view.dispatch({ changes: { from: view.state.doc.length, insert: 'Herons' } });
    });
    setOnline(false);
    await waitFor(() =>
      expect(document.querySelector('[data-section-offline]')?.textContent).toBe(SECTION_OFFLINE),
    );
    expect((await fieldView('Add under Wildlife')).state.doc.toString()).toBe('Herons');
    expect(mem.saves).toHaveLength(0);
  });
});
