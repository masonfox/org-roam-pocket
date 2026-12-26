/** @vitest-environment jsdom */
/**
 * Pilot T2: a pencil and a `⋯` menu (section-actions) on every heading of a
 * note's read view. The pencil opens the heading's section in the section
 * field; the menu's Add under opens an empty field whose text is added as a
 * subtopic after the heading's subtree. Both save the whole note through the
 * section field's save flow (a manual Save, no new route). In-memory API; the
 * field is the real lazy SectionEditor. `window.matchMedia` is not mocked
 * here, so `SectionActionsMenu` falls back to the bottom-sheet rendering
 * (`phoneSheet()`'s default when `matchMedia` answers nothing useful),
 * reached by opening the heading's `⋯` button first.
 */
import { appendUnderTopic, findSection, spliceSection } from '@org-roam-pocket/org';
import { EditorView } from '@codemirror/view';
import { act, cleanup, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import type { NoteResponse, NotesApi, SaveRequest, SaveResult } from '../api/client';
import { installDialogPolyfill, renderWithQuery as render } from '../test-utils';
import { LOADING_NOTES } from '../editor/LinkPicker';
import { SECTION_NOTICE, NoteScreen } from './NoteScreen';
import { buildLookup } from './lookup';
import { NOTE, TEXT } from './note-fixture';

let restoreDialog: () => void;
beforeAll(() => {
  // jsdom has no layout: CodeMirror measures ranges when scrolling the cursor into view.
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

function memoryApi(initial: NoteResponse, answer?: SaveResult) {
  let note = initial;
  let n = 1;
  const saves: SaveRequest[] = [];
  const api: NotesApi = {
    getIndex: () => Promise.reject(new Error('unused')),
    search: () => Promise.reject(new Error('unused')),
    createNote: () => Promise.reject(new Error('unused')),
    getNote: () => Promise.resolve(note),
    saveNote: (_id, body) => {
      saves.push(body);
      if (answer) return Promise.resolve(answer);
      note = { ...note, rev: `r${++n}`, text: body.text };
      return Promise.resolve({ kind: 'saved', rev: note.rev, changed: true });
    },
  };
  return { api, saves, current: () => note };
}

async function renderIt(
  note: NoteResponse,
  api: NotesApi,
  extra: Partial<Parameters<typeof NoteScreen>[0]> = {},
) {
  render(
    <NoteScreen
      id={note.id}
      api={api}
      lookup={buildLookup({ nodes: [note] })}
      onOpen={() => undefined}
      {...extra}
    />,
  );
  await screen.findByRole('heading', { level: 1, name: note.title });
}

const field = async (label: string) => {
  const content = await screen.findByRole('textbox', { name: label }, WAIT);
  const view = EditorView.findFromDOM(content as HTMLElement);
  if (!view) throw new Error('no editor');
  return view;
};
const typeAtEnd = (view: EditorView, text: string) =>
  act(() => {
    view.dispatch({ changes: { from: view.state.doc.length, insert: text } });
  });

/** Opens heading `name`'s `⋯` menu and chooses `label` (Add under, Move up, …): a
 * desktop `OverflowMenu` item is a `menuitem`, a phone `Sheet` item a plain `button`. */
async function chooseAction(user: ReturnType<typeof userEvent.setup>, name: string, label: string) {
  await user.click(screen.getByRole('button', { name: `More actions for “${name}”` }));
  const item =
    screen.queryByRole('menuitem', { name: label }) ??
    (await screen.findByRole('button', { name: label }));
  await user.click(item);
}

/** Opens the "Add under" field from heading `name`'s menu (the composer that used to be a plain button). */
const addUnder = (user: ReturnType<typeof userEvent.setup>, name: string) =>
  chooseAction(user, name, 'Add under');

/** A map: a file ID drawer, a Notes list (rows), and ordinary headings. */
const MOC_TEXT = [
  ':PROPERTIES:',
  ':ID:       map-1',
  ':END:',
  '#+title: Sample Map',
  '#+filetags: :moc:',
  '',
  'Intro line.',
  '',
  '* Notes',
  '- [[id:note-1][Pond]]',
  '',
  '* Goals',
  'Keep it tidy.',
  '** Later',
  '',
].join('\n');
const MOC: NoteResponse = {
  ...NOTE,
  id: 'map-1',
  title: 'Sample Map',
  file: 'maps/sample_map.org',
  type: 'moc',
  tags: ['moc'],
  text: MOC_TEXT,
  backlinks: [],
};

describe('section pencil and ⋯ menu on a plain note', () => {
  it('every heading has both controls, the preamble none; the controls are named for the heading', async () => {
    const { api } = memoryApi(NOTE);
    await renderIt(NOTE, api);
    for (const name of ['Plants', 'Marginal', 'Wildlife']) {
      expect(screen.getByRole('button', { name: `Edit “${name}”` })).toBeTruthy();
      expect(screen.getByRole('button', { name: `More actions for “${name}”` })).toBeTruthy();
    }
    expect(screen.getAllByRole('button', { name: /^Edit “/u })).toHaveLength(3);
    expect(screen.getAllByRole('button', { name: /^More actions for “/u })).toHaveLength(3);
    // One ghost action column per heading, no pill.
    expect(document.querySelectorAll('[data-row-actions]')).toHaveLength(3);
    expect(document.querySelector('[data-icon-button-group]')).toBeNull();
  });

  it('pencil: edits one section and saves the whole note with only that section changed', async () => {
    const { api, saves, current } = memoryApi(NOTE);
    await renderIt(NOTE, api);
    const user = userEvent.setup();
    await user.click(screen.getByRole('button', { name: 'Edit “Plants”' }));
    const view = await field('Edit “Plants”');
    expect(view.state.doc.toString()).toBe('* Plants');
    typeAtEnd(view, '\nReeds and rushes.');
    await user.click(screen.getByRole('button', { name: 'Save' }));
    await waitFor(() => expect(saves).toHaveLength(1), WAIT);
    const expected = spliceSection(
      TEXT,
      findSection(TEXT, { ordinal: 0, line: '* Plants' })!,
      '* Plants\nReeds and rushes.',
    );
    expect(saves[0]!.text).toBe(expected);
    expect(saves[0]!.baseRev).toBe('r1');
    await screen.findByText('Reeds and rushes.');
    expect(document.querySelector('[data-section-editor]')).toBeNull();
    expect(current().text).toBe(expected);
  });

  it('Add under: an empty field; Add saves a subtopic after the last line of the subtree', async () => {
    const { api, saves } = memoryApi(NOTE);
    await renderIt(NOTE, api);
    const user = userEvent.setup();
    await addUnder(user, 'Plants');
    const view = await field('Add under Plants');
    expect(view.state.doc.toString()).toBe('');
    // Nothing typed: nothing to add.
    expect((screen.getByRole('button', { name: 'Add' }) as HTMLButtonElement).disabled).toBe(true);
    typeAtEnd(view, 'Reeds\nTall and green.');
    await user.click(screen.getByRole('button', { name: 'Add' }));
    await waitFor(() => expect(saves).toHaveLength(1), WAIT);
    const expected = appendUnderTopic(
      TEXT,
      { ordinal: 0, line: '* Plants' },
      'Reeds\nTall and green.',
    );
    expect(saves[0]!.text).toBe(expected);
    // After "** Marginal" (Plants' last child), one level below Plants, before "* Wildlife".
    expect(expected).toContain('** Marginal\n\n** Reeds\nTall and green.\n\n* Wildlife');
    await screen.findByRole('heading', { name: 'Reeds' });
    expect(document.querySelector('[data-section-editor]')).toBeNull();
  });

  it('Add under: a line that would change the outline is refused with its reason, nothing is sent', async () => {
    const { api, saves } = memoryApi(NOTE);
    await renderIt(NOTE, api);
    const user = userEvent.setup();
    await addUnder(user, 'Wildlife');
    typeAtEnd(await field('Add under Wildlife'), 'Frogs\n* Not a child');
    expect(await screen.findByText(/would change the outline/u)).toBeTruthy();
    expect((screen.getByRole('button', { name: 'Add' }) as HTMLButtonElement).disabled).toBe(true);
    expect(saves).toHaveLength(0);
  });

  it('Cancel closes the field and sends nothing', async () => {
    const { api, saves } = memoryApi(NOTE);
    await renderIt(NOTE, api);
    const user = userEvent.setup();
    await addUnder(user, 'Plants');
    typeAtEnd(await field('Add under Plants'), 'Typed, then dropped');
    await user.click(screen.getByRole('button', { name: 'Cancel' }));
    await waitFor(() => expect(document.querySelector('[data-section-editor]')).toBeNull());
    expect(saves).toHaveLength(0);
    // Every control is back.
    expect(
      (screen.getByRole('button', { name: 'Edit “Plants”' }) as HTMLButtonElement).disabled,
    ).toBe(false);
  });

  it('one field at a time: while one is open every other control is disabled', async () => {
    const { api } = memoryApi(NOTE);
    await renderIt(NOTE, api);
    const user = userEvent.setup();
    await addUnder(user, 'Plants');
    await field('Add under Plants');
    for (const b of screen.getAllByRole('button', { name: /^(Edit “|More actions for “)/u })) {
      expect((b as HTMLButtonElement).disabled).toBe(true);
    }
  });

  it('offline: both controls wait (no offline queue for notes)', async () => {
    vi.spyOn(navigator, 'onLine', 'get').mockReturnValue(false);
    const { api } = memoryApi(NOTE);
    await renderIt(NOTE, api);
    for (const b of screen.getAllByRole('button', { name: /^(Edit “|More actions for “)/u })) {
      expect((b as HTMLButtonElement).disabled).toBe(true);
    }
    const column = document.querySelector('[data-row-actions]') as HTMLElement;
    expect(column.getAttribute('data-dimmed')).toBe('true');
  });

  it('a failed send keeps the text as a draft: the controls wait and the note view says so', async () => {
    const { api, saves } = memoryApi(NOTE, {
      kind: 'not-synced',
      rev: 'r2',
      message: 'Saved here, not synced yet.',
    });
    await renderIt(NOTE, api);
    const user = userEvent.setup();
    await addUnder(user, 'Wildlife');
    typeAtEnd(await field('Add under Wildlife'), 'Herons');
    await user.click(screen.getByRole('button', { name: 'Add' }));
    await waitFor(() => expect(saves).toHaveLength(1), WAIT);
    expect(await screen.findByText(SECTION_NOTICE.unsaved, { exact: false })).toBeTruthy();
    for (const b of screen.getAllByRole('button', { name: /^(Edit “|More actions for “)/u })) {
      expect((b as HTMLButtonElement).disabled).toBe(true);
    }
    // The note's own editor holds the draft.
    await user.click(screen.getByRole('button', { name: 'Open in Edit' }));
    const editor = await screen.findByRole('textbox', { name: 'Note text' }, WAIT);
    expect(EditorView.findFromDOM(editor as HTMLElement)!.state.doc.toString()).toContain(
      '* Herons',
    );
  });
});

describe('section pencil and ⋯ menu on a map', () => {
  it('every heading has both controls, the Notes heading (the entry rows) included', async () => {
    const { api } = memoryApi(MOC);
    await renderIt(MOC, api);
    for (const name of ['Notes', 'Goals', 'Later']) {
      expect(screen.getByRole('button', { name: `Edit “${name}”` })).toBeTruthy();
      expect(screen.getByRole('button', { name: `More actions for “${name}”` })).toBeTruthy();
    }
    // The controls sit beside the Notes title, not inside the heading's name.
    expect(screen.getByRole('heading', { level: 2, name: /^Notes\b/u }).textContent).not.toMatch(
      /Edit|More actions/u,
    );
    expect(screen.getAllByRole('button', { name: /^Edit “/u })).toHaveLength(3);
  });

  it('pencil on Notes opens the raw section in place of the rows; Cancel brings the rows back', async () => {
    const { api, saves } = memoryApi(MOC);
    await renderIt(MOC, api);
    const user = userEvent.setup();
    await user.click(screen.getByRole('button', { name: 'Edit “Notes”' }));
    expect((await field('Edit “Notes”')).state.doc.toString()).toBe(
      '* Notes\n- [[id:note-1][Pond]]\n',
    );
    expect(document.querySelector('[data-moc-entries]')).toBeNull();
    await user.click(screen.getByRole('button', { name: 'Cancel' }));
    await waitFor(() => expect(document.querySelector('[data-moc-entries]')).not.toBeNull());
    expect(saves).toHaveLength(0);
  });

  it('add under a map heading: only the new lines are added; the ID drawer is untouched', async () => {
    const { api, saves } = memoryApi(MOC);
    await renderIt(MOC, api);
    const user = userEvent.setup();
    await addUnder(user, 'Goals');
    typeAtEnd(await field('Add under Goals'), 'Sweep');
    await user.click(screen.getByRole('button', { name: 'Add' }));
    await waitFor(() => expect(saves).toHaveLength(1), WAIT);
    const out = saves[0]!.text;
    expect(out.startsWith(':PROPERTIES:\n:ID:       map-1\n:END:\n#+title: Sample Map')).toBe(true);
    expect(out).toBe(appendUnderTopic(MOC_TEXT, { ordinal: 1, line: '* Goals' }, 'Sweep'));
    expect(out).toContain('** Later\n\n** Sweep\n\n');
    await screen.findByRole('heading', { name: 'Sweep' });
  });

  it('pencil on a map heading edits only that section', async () => {
    const { api, saves } = memoryApi(MOC);
    await renderIt(MOC, api);
    const user = userEvent.setup();
    await user.click(screen.getByRole('button', { name: 'Edit “Goals”' }));
    const view = await field('Edit “Goals”');
    expect(view.state.doc.toString()).toBe('* Goals\nKeep it tidy.');
    typeAtEnd(view, ' Daily.');
    await user.click(screen.getByRole('button', { name: 'Save' }));
    await waitFor(() => expect(saves).toHaveLength(1), WAIT);
    expect(saves[0]!.text).toBe(MOC_TEXT.replace('Keep it tidy.', 'Keep it tidy. Daily.'));
    expect(within(document.body).queryByText('Daily.', { exact: false })).not.toBeNull();
  });
});

describe('review round 1 (Multi Review): focus, announcements, drafts', () => {
  it('Cancel gives focus back to the control that opened the field', async () => {
    const { api } = memoryApi(NOTE);
    await renderIt(NOTE, api);
    const user = userEvent.setup();
    await addUnder(user, 'Plants');
    await field('Add under Plants');
    await user.click(screen.getByRole('button', { name: 'Cancel' }));
    await waitFor(() => expect(document.querySelector('[data-section-editor]')).toBeNull());
    expect(document.activeElement).toBe(
      screen.getByRole('button', { name: 'More actions for “Plants”' }),
    );
  });

  it('Save of a pencil edit gives focus back to the pencil', async () => {
    const { api, saves } = memoryApi(NOTE);
    await renderIt(NOTE, api);
    const user = userEvent.setup();
    await user.click(screen.getByRole('button', { name: 'Edit “Wildlife”' }));
    typeAtEnd(await field('Edit “Wildlife”'), '\nHerons.');
    await user.click(screen.getByRole('button', { name: 'Save' }));
    await waitFor(() => expect(saves).toHaveLength(1), WAIT);
    await waitFor(() =>
      expect(document.activeElement).toBe(screen.getByRole('button', { name: 'Edit “Wildlife”' })),
    );
  });

  it('a refusal reason is in a status region that is there before the reason is', async () => {
    const { api } = memoryApi(NOTE);
    await renderIt(NOTE, api);
    const user = userEvent.setup();
    await addUnder(user, 'Plants');
    const view = await field('Add under Plants');
    const status = screen
      .getAllByRole('status')
      .find((el) => el.closest('[data-section-editor]')) as HTMLElement;
    expect(status.textContent).toBe('');
    typeAtEnd(view, 'Frogs\n#+begin_src');
    await waitFor(() => expect(status.textContent).toMatch(/would change the outline/u));
  });

  it('a draft kept on this device opens in the note editor when the note is opened again', async () => {
    const { api } = memoryApi(NOTE, { kind: 'not-synced', rev: 'r2', message: 'Not synced.' });
    await renderIt(NOTE, api);
    const user = userEvent.setup();
    await addUnder(user, 'Wildlife');
    typeAtEnd(await field('Add under Wildlife'), 'Herons');
    await user.click(screen.getByRole('button', { name: 'Add' }));
    await screen.findByText(SECTION_NOTICE.unsaved, { exact: false });
    cleanup();
    // The page is opened again: NoteScreen restores the stored draft in Edit.
    const again = memoryApi(NOTE);
    await renderIt(NOTE, again.api);
    const editor = await screen.findByRole('textbox', { name: 'Note text' }, WAIT);
    expect(EditorView.findFromDOM(editor as HTMLElement)!.state.doc.toString()).toContain(
      '* Herons',
    );
  });

  it('a map with a Notes heading and no entries still shows its title beside its actions', async () => {
    const empty: NoteResponse = { ...MOC, text: MOC_TEXT.replace('- [[id:note-1][Pond]]\n', '') };
    const { api } = memoryApi(empty);
    await renderIt(empty, api);
    expect(screen.getByRole('heading', { level: 2, name: 'Notes' })).toBeTruthy();
    expect(screen.getByRole('button', { name: 'More actions for “Notes”' })).toBeTruthy();
  });
});

/** The section field's toolbar gets the note view's index (link picker and tags). */
describe('link picker from a note-view section field (t_fe1ed8a7)', () => {
  const index = {
    rev: 'r1',
    builtAt: '2026-12-25T00:00:00Z',
    links: [],
    nodes: [
      {
        id: 'pat-1',
        title: 'Pat Sample',
        aliases: [],
        file: 'people/pat_sample.org',
        level: 0,
        olp: null,
        tags: [],
        type: 'person' as const,
      },
    ],
  };

  async function openPicker(extra: Partial<Parameters<typeof NoteScreen>[0]>) {
    const { api } = memoryApi(NOTE);
    await renderIt(NOTE, api, extra);
    const user = userEvent.setup();
    const edit = screen.getAllByRole('button', { name: /^Edit “/u })[0] as HTMLElement;
    const name = edit.getAttribute('aria-label') as string;
    await user.click(edit);
    const view = await field(name);
    act(() => {
      view.dispatch({ selection: { anchor: view.state.doc.length } });
    });
    await user.click(screen.getByRole('button', { name: 'Insert link' }));
    const dialog = await screen.findByRole('dialog', { name: 'Insert link' });
    return { user, view, dialog };
  }

  it('lists notes, and a pick inserts the link into the field', async () => {
    const { user, view, dialog } = await openPicker({ index });
    const before = view.state.doc.toString();
    await user.type(within(dialog).getByRole('combobox'), 'Pat');
    await user.click(await within(dialog).findByRole('option', { name: /Pat Sample/u }, WAIT));
    expect(view.state.doc.toString()).toBe(`${before}[[id:pat-1][Pat Sample]]`);
  });

  it('offers a note opened on this device before anything is typed', async () => {
    const { dialog } = await openPicker({ index, viewed: [{ id: 'pat-1', at: null }] });
    const row = await within(dialog).findByRole('option', { name: /Pat Sample/u }, WAIT);
    expect(row.dataset.reason).toBe('recent');
  });

  it('a failed index says so, and Retry asks for it again', async () => {
    const onRetryIndex = vi.fn();
    const { user, dialog } = await openPicker({ indexError: true, onRetryIndex });
    expect(within(dialog).queryAllByText(LOADING_NOTES)).toHaveLength(0);
    await user.click(within(dialog).getByRole('button', { name: 'Retry' }));
    expect(onRetryIndex).toHaveBeenCalledTimes(1);
  });
});
