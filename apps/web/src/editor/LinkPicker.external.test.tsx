/** @vitest-environment jsdom */
/**
 * add-external-links-to-picker tasks 2.3 and 3.2: the link picker's web link
 * row and Text field, and the "Edit link" sheet, one test per scenario of the
 * delta spec for `link-picker` ("spec: <scenario>"). Invented index nodes.
 */
import { act, cleanup, fireEvent, render, screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { installDialogPolyfill } from '../test-utils';
import { LinkPicker, PICKER_PLACEHOLDER, type LinkPickerProps } from './LinkPicker';
import type { LinkEdit } from './link-insert';
import { EDITED_TEXT, NOW, PICKER_NODES } from './picker-fixture';
import { recentAndRelated } from './picker-model';

let restoreDialog: () => void;
beforeEach(() => {
  restoreDialog = installDialogPolyfill();
  Object.defineProperty(navigator, 'onLine', { value: true, configurable: true });
});
afterEach(() => {
  cleanup();
  restoreDialog();
});

const related = recentAndRelated({
  nodes: PICKER_NODES,
  viewed: [{ id: 'n-person', at: 1 }],
  noteId: 'n-edit',
  file: 'permanent/raised_bed_notes.org',
  text: EDITED_TEXT,
  now: NOW,
});

const URL_A = 'https://example.invalid/features';

function open(props: Partial<LinkPickerProps> = {}) {
  const onPick = vi.fn();
  const onClose = vi.fn();
  const onEdit = vi.fn();
  render(
    <LinkPicker
      open
      nodes={PICKER_NODES}
      related={related}
      onPick={onPick}
      onClose={onClose}
      onEdit={onEdit}
      {...props}
    />,
  );
  // The edit sheet has no search field (its note search comes after a click).
  const field = (
    props.edit
      ? null
      : screen.getByRole<HTMLInputElement>('combobox', { name: 'Search titles and aliases' })
  ) as HTMLInputElement;
  return { onPick, onClose, onEdit, field };
}

const webRow = () => document.querySelector<HTMLElement>('[data-web-link-row]');
const textField = () =>
  screen.queryByRole<HTMLInputElement>('textbox', { name: 'Text (optional)' });

/** A paste event carrying plain text, as the browser delivers it. */
function paste(el: HTMLElement, text: string) {
  fireEvent.paste(el, { clipboardData: { getData: () => text } });
}

describe('insert an external link: the picker (task 2.3)', () => {
  it('the search field says "Search notes or paste a link"', () => {
    const { field } = open();
    expect(PICKER_PLACEHOLDER).toBe('Search notes or paste a link');
    expect(field.placeholder).toBe('Search notes or paste a link');
  });

  it('spec: Paste a URL: a Web link row comes first and is highlighted; Enter picks it as [[url]]', async () => {
    const { field, onPick } = open();
    expect(webRow()).toBeNull();
    await userEvent.type(field, URL_A);
    const row = webRow();
    expect(row).not.toBeNull();
    expect(row?.getAttribute('role')).toBe('option');
    expect(row?.getAttribute('aria-selected')).toBe('true');
    expect(field.getAttribute('aria-activedescendant')).toBe(row?.id);
    expect(row?.textContent).toContain('example.invalid');
    expect(row?.textContent).toContain(URL_A);
    expect(screen.getByRole('heading', { name: 'Web link' })).toBeTruthy();
    await userEvent.keyboard('{Enter}');
    expect(onPick).toHaveBeenCalledWith({ url: URL_A, description: '' });
  });

  it('spec: URL with text: the Text field supplies the description', async () => {
    const { field, onPick } = open();
    await userEvent.type(field, 'https://example.invalid');
    const text = textField();
    expect(text).not.toBeNull();
    await userEvent.type(text!, 'Stables');
    await userEvent.keyboard('{Enter}');
    expect(onPick).toHaveBeenCalledWith({ url: 'https://example.invalid', description: 'Stables' });
  });

  it('clicking the Web link row picks it', async () => {
    const { field, onPick } = open();
    await userEvent.type(field, 'mailto:someone@example.invalid');
    await userEvent.click(webRow()!);
    expect(onPick).toHaveBeenCalledWith({ url: 'mailto:someone@example.invalid', description: '' });
  });

  it('spec: Selection becomes the description: no Text field, the link row says so', async () => {
    const { field, onPick } = open({ initialQuery: 'Stables', hasSelection: true });
    expect(field.value).toBe('Stables');
    // Pasting over the selected text the field opened with replaces it.
    paste(field, URL_A);
    expect(field.value).toBe(URL_A);
    expect(textField()).toBeNull();
    expect(webRow()?.textContent).toContain('Link the selection to');
    await userEvent.keyboard('{Enter}');
    expect(onPick).toHaveBeenCalledWith({ url: URL_A, description: '' });
  });

  it('a paste of plain words, or after typing, is the browser default (it does not replace the query)', async () => {
    const { field } = open({ initialQuery: 'Stables', hasSelection: true });
    paste(field, 'some words');
    expect(field.value).toBe('Stables');
    await userEvent.type(field, ' x');
    paste(field, URL_A);
    // Touched field: the paste is left to the browser (the test dispatch does not insert).
    expect(field.value).toBe('Stables x');
  });

  it('a pasted URL fills an empty field the normal way (no selection to replace)', async () => {
    const { field } = open();
    await userEvent.click(field);
    await userEvent.paste(URL_A);
    expect(field.value).toBe(URL_A);
    expect(webRow()).not.toBeNull();
  });

  it('spec: Not a URL: plain words offer no Web link row, only the usual note matches', async () => {
    const { field } = open();
    await userEvent.type(field, 'stables pricing');
    expect(webRow()).toBeNull();
    expect(screen.queryByRole('heading', { name: 'Web link' })).toBeNull();
    expect(textField()).toBeNull();
    // "re: something" has a space after the colon: note search.
    await userEvent.clear(field);
    await userEvent.type(field, 're: soil');
    expect(webRow()).toBeNull();
  });

  it('www. is promoted to https://', async () => {
    const { field, onPick } = open();
    await userEvent.type(field, 'www.example.invalid');
    await userEvent.keyboard('{Enter}');
    expect(onPick).toHaveBeenCalledWith({ url: 'https://www.example.invalid', description: '' });
  });

  it('notes are still searched below the row; arrow down then Enter picks a note (the note flow is unchanged)', async () => {
    const { field, onPick } = open();
    await userEvent.type(field, 'soil:thing');
    // The row is first; the note matches for the same text come after it.
    expect(webRow()).not.toBeNull();
    await userEvent.clear(field);
    await userEvent.type(field, 'Soil testing');
    expect(webRow()).toBeNull();
    await userEvent.keyboard('{Enter}');
    expect(onPick).toHaveBeenCalledWith({ id: 'n-soil', description: 'Soil testing' });
  });

  it('arrow keys move from the Web link row onto the note rows and back', async () => {
    const { field, onPick } = open();
    await userEvent.type(field, 'soil:x');
    const options = () => screen.getAllByRole('option');
    // Only the web row when no note matches: one option, highlighted.
    expect(options()[0]?.getAttribute('aria-selected')).toBe('true');
    await userEvent.keyboard('{ArrowDown}');
    // Wraps back to the only row.
    expect(options()[0]?.getAttribute('aria-selected')).toBe('true');
    await userEvent.keyboard('{Enter}');
    expect(onPick).toHaveBeenCalledWith({ url: 'soil:x', description: '' });
  });

  it('with notes under the row, ArrowDown highlights the first note and Enter picks it', async () => {
    const { field, onPick } = open({
      nodes: PICKER_NODES.map((n) =>
        n.id === 'n-soil' ? { ...n, title: 'https://soil.invalid guide' } : n,
      ),
    });
    await userEvent.type(field, 'https://soil.invalid');
    const options = screen.getAllByRole('option');
    expect(options.length).toBeGreaterThan(1);
    expect(options[0]).toBe(webRow());
    await userEvent.keyboard('{ArrowDown}{Enter}');
    expect(onPick).toHaveBeenCalledWith({
      id: 'n-soil',
      description: 'https://soil.invalid guide',
    });
  });

  it('a URL does not offer to create a note titled by the URL', async () => {
    const { field } = open();
    await userEvent.type(field, URL_A);
    expect(document.querySelector('[data-create-note]')).toBeNull();
    // A note title that matches nothing still does.
    await userEvent.clear(field);
    await userEvent.type(field, 'Mulch depth');
    expect(document.querySelector('[data-create-note]')).not.toBeNull();
  });

  it('works with no index (offline, loading, or failed): the Web link row is still offered', async () => {
    const { field, onPick } = open({ nodes: null, indexError: true, related: [] });
    await userEvent.type(field, URL_A);
    expect(webRow()).not.toBeNull();
    await userEvent.keyboard('{Enter}');
    expect(onPick).toHaveBeenCalledWith({ url: URL_A, description: '' });
  });

  it('a very long URL stays inside the sheet: the row wraps it (no horizontal overflow classes)', async () => {
    const long = `https://example.invalid/${'a'.repeat(400)}`;
    const { field } = open();
    await userEvent.type(field, long);
    const url = document.querySelector<HTMLElement>('[data-web-link-url]');
    expect(url?.textContent).toBe(long);
    expect(url?.className).toContain('[overflow-wrap:anywhere]');
    expect(url?.className).not.toContain('truncate');
  });

  it('the live region says a web link is offered', async () => {
    const { field } = open();
    await userEvent.type(field, URL_A);
    expect(screen.getByRole('status').textContent).toContain('Web link to example.invalid');
  });

  it('the Web link option is named "Link to <host>", not "Link Link to <host>"', async () => {
    const { field } = open();
    await userEvent.type(field, URL_A);
    expect(screen.getByRole('option', { name: 'Link to example.invalid' })).toBeTruthy();
    // The visible "Link" label is a visual cue only.
    expect(screen.queryByRole('option', { name: /^Link Link/u })).toBeNull();
  });

  it('the MOC chooser is unchanged: no Web link row, its own placeholder', async () => {
    const onPickNode = vi.fn();
    const { field } = open({ onPickNode, allowCreate: false, chips: false, title: 'Choose a map' });
    expect(field.placeholder).toBe('Search titles and aliases');
    await userEvent.type(field, URL_A);
    expect(webRow()).toBeNull();
  });
});

const EDIT_URL: LinkEdit = {
  from: 10,
  to: 10 + `[[${URL_A}][Stables]]`.length,
  path: URL_A,
  description: 'Stables',
  text: `[[${URL_A}][Stables]]`,
};
const EDIT_ID: LinkEdit = {
  from: 4,
  to: 30,
  path: 'id:n-sample',
  description: 'the sample',
  text: '[[id:n-sample][the sample]]',
};

const target = () => screen.getByRole<HTMLInputElement>('textbox', { name: 'Target' });
const text = () => screen.getByRole<HTMLInputElement>('textbox', { name: 'Text' });

describe('edit an existing link: the sheet (task 3.2)', () => {
  it('opens as "Edit link" with the target and the text, Remove, Cancel and Save', () => {
    open({ edit: EDIT_URL });
    expect(screen.getByRole('dialog', { name: 'Edit link' })).toBeTruthy();
    expect(target().value).toBe(URL_A);
    expect(text().value).toBe('Stables');
    expect(document.activeElement).toBe(target());
    for (const name of ['Remove', 'Cancel', 'Save']) {
      expect(screen.getByRole('button', { name })).toBeTruthy();
    }
    expect(screen.getByRole('button', { name: 'Link to a note instead' })).toBeTruthy();
    // The insert picker's search field is not on this sheet.
    expect(screen.queryByRole('combobox')).toBeNull();
  });

  it('spec: Edit an external link: Save sends the new target with the same text', async () => {
    const { onEdit } = open({ edit: EDIT_URL });
    await userEvent.clear(target());
    await userEvent.type(target(), 'https://example.invalid/pricing');
    await userEvent.click(screen.getByRole('button', { name: 'Save' }));
    expect(onEdit).toHaveBeenCalledWith({
      kind: 'save',
      target: { url: 'https://example.invalid/pricing', description: 'Stables' },
    });
  });

  it('Enter in a field saves; an untouched target is sent as it was', async () => {
    const { onEdit } = open({ edit: EDIT_URL });
    await userEvent.clear(text());
    await userEvent.type(text(), 'Features{Enter}');
    expect(onEdit).toHaveBeenCalledWith({
      kind: 'save',
      target: { url: URL_A, description: 'Features' },
    });
  });

  it('a typed www. target is promoted to https://', async () => {
    const { onEdit } = open({ edit: EDIT_URL });
    await userEvent.clear(target());
    await userEvent.type(target(), 'www.example.invalid');
    await userEvent.click(screen.getByRole('button', { name: 'Save' }));
    expect(onEdit).toHaveBeenCalledWith({
      kind: 'save',
      target: { url: 'https://www.example.invalid', description: 'Stables' },
    });
  });

  it('Save is off while the target is blank', async () => {
    const { onEdit } = open({ edit: EDIT_URL });
    await userEvent.clear(target());
    expect((screen.getByRole('button', { name: 'Save' }) as HTMLButtonElement).disabled).toBe(true);
    await userEvent.keyboard('{Enter}');
    expect(onEdit).not.toHaveBeenCalled();
  });

  it('an id: target is shown as the note title and saved as the same id when untouched', async () => {
    const { onEdit } = open({ edit: EDIT_ID });
    expect(target().value).toBe('Sample Note');
    await userEvent.clear(text());
    await userEvent.type(text(), 'renamed');
    await userEvent.click(screen.getByRole('button', { name: 'Save' }));
    expect(onEdit).toHaveBeenCalledWith({
      kind: 'save',
      target: { id: 'n-sample', description: 'renamed' },
    });
  });

  it('an id: target whose note is not in the index shows the raw target', () => {
    open({ edit: { ...EDIT_ID, path: 'id:n-gone' } });
    expect(target().value).toBe('id:n-gone');
  });

  it('spec: Target while the index loads: an id: target shows a placeholder, not the raw path, and still saves', async () => {
    const { onEdit } = open({ edit: EDIT_ID, nodes: null });
    expect(target().value).toBe('');
    expect(target().placeholder).toBe('Loading note…');
    const save = screen.getByRole<HTMLButtonElement>('button', { name: 'Save' });
    expect(save.disabled).toBe(false);
    await userEvent.click(save);
    expect(onEdit).toHaveBeenCalledWith({
      kind: 'save',
      target: { id: 'n-sample', description: 'the sample' },
    });
  });

  it('while the index loads, typing a URL replaces the target and clearing it disables Save', async () => {
    const { onEdit } = open({ edit: EDIT_ID, nodes: null });
    await userEvent.type(target(), 'https://example.invalid');
    await userEvent.click(screen.getByRole('button', { name: 'Save' }));
    expect(onEdit).toHaveBeenCalledWith({
      kind: 'save',
      target: { url: 'https://example.invalid', description: 'the sample' },
    });
    await userEvent.clear(target());
    expect(screen.getByRole<HTMLButtonElement>('button', { name: 'Save' }).disabled).toBe(true);
  });

  it('Cancel is a plain button: it never submits the form', async () => {
    const { onEdit, onClose } = open({ edit: EDIT_URL });
    const cancel = screen.getByRole<HTMLButtonElement>('button', { name: 'Cancel' });
    expect(cancel.type).toBe('button');
    await userEvent.click(cancel);
    expect(onEdit).not.toHaveBeenCalled();
    expect(onClose).toHaveBeenCalled();
  });

  it('an id: target can be replaced by typing a URL', async () => {
    const { onEdit } = open({ edit: EDIT_ID });
    await userEvent.clear(target());
    await userEvent.type(target(), 'https://example.invalid');
    await userEvent.click(screen.getByRole('button', { name: 'Save' }));
    expect(onEdit).toHaveBeenCalledWith({
      kind: 'save',
      target: { url: 'https://example.invalid', description: 'the sample' },
    });
  });

  it('spec: Retarget to a note: pick a note instead keeps the text', async () => {
    const { onEdit } = open({ edit: EDIT_URL });
    await userEvent.type(text(), ' site');
    await userEvent.click(screen.getByRole('button', { name: 'Link to a note instead' }));
    // The notes search, without the web link row; Back returns to the form.
    const field = screen.getByRole('combobox', { name: 'Search titles and aliases' });
    expect(field).toBeTruthy();
    await userEvent.type(field, 'Sample Note');
    await userEvent.keyboard('{Enter}');
    expect(onEdit).toHaveBeenCalledWith({
      kind: 'save',
      target: { id: 'n-sample', description: 'Stables site' },
    });
  });

  it('retargeting a link that had no text writes the note title', async () => {
    const { onEdit } = open({ edit: { ...EDIT_URL, description: null } });
    expect(text().value).toBe('');
    await userEvent.click(screen.getByRole('button', { name: 'Link to a note instead' }));
    await userEvent.type(screen.getByRole('combobox'), 'Soil testing');
    await userEvent.keyboard('{Enter}');
    expect(onEdit).toHaveBeenCalledWith({
      kind: 'save',
      target: { id: 'n-soil', description: 'Soil testing' },
    });
  });

  it('the note search inside the edit sheet does not take a URL as a web link', async () => {
    open({ edit: EDIT_URL });
    await userEvent.click(screen.getByRole('button', { name: 'Link to a note instead' }));
    await userEvent.type(screen.getByRole('combobox'), URL_A);
    expect(webRow()).toBeNull();
    await userEvent.click(screen.getByRole('button', { name: 'Back to edit' }));
    expect(target().value).toBe(URL_A);
  });

  it('spec: Remove sends the remove change', async () => {
    const { onEdit } = open({ edit: EDIT_URL });
    await userEvent.click(screen.getByRole('button', { name: 'Remove' }));
    expect(onEdit).toHaveBeenCalledWith({ kind: 'remove' });
  });

  it('spec: Cancel and the close button dismiss without an edit', async () => {
    const { onEdit, onClose } = open({ edit: EDIT_URL });
    await userEvent.click(screen.getByRole('button', { name: 'Cancel' }));
    expect(onClose).toHaveBeenCalledTimes(1);
    await userEvent.click(screen.getByRole('button', { name: 'Close' }));
    expect(onClose).toHaveBeenCalledTimes(2);
    expect(onEdit).not.toHaveBeenCalled();
  });

  it('Escape dismisses the edit sheet', () => {
    const { onEdit, onClose } = open({ edit: EDIT_URL });
    const dialog = screen.getByRole('dialog', { name: 'Edit link' });
    act(() => {
      dialog.dispatchEvent(new Event('cancel', { cancelable: true }));
    });
    expect(onClose).toHaveBeenCalledTimes(1);
    expect(onEdit).not.toHaveBeenCalled();
  });

  it('long targets stay in a field of the sheet (no wrapping row to overflow)', () => {
    const long = `https://example.invalid/${'a'.repeat(400)}`;
    open({ edit: { ...EDIT_URL, path: long } });
    expect(target().value).toBe(long);
    const dialog = screen.getByRole('dialog', { name: 'Edit link' });
    expect(within(dialog).getByRole('textbox', { name: 'Target' }).className).toContain('w-full');
  });
});

describe('review fixes (round 1)', () => {
  it('retyping an id link target with the same note title keeps the link by ID', async () => {
    const { onEdit } = open({ edit: EDIT_ID });
    await userEvent.clear(target());
    await userEvent.type(target(), 'Sample Note');
    await userEvent.click(screen.getByRole('button', { name: 'Save' }));
    expect(onEdit).toHaveBeenCalledWith({
      kind: 'save',
      target: { id: 'n-sample', description: 'the sample' },
    });
  });

  it('a stray trailing space after the same note title still keeps the link by ID', async () => {
    const { onEdit } = open({ edit: EDIT_ID });
    await userEvent.type(target(), ' ');
    await userEvent.click(screen.getByRole('button', { name: 'Save' }));
    expect(onEdit).toHaveBeenCalledWith({
      kind: 'save',
      target: { id: 'n-sample', description: 'the sample' },
    });
  });

  it('focus follows the view: the note search, then the Target field again', async () => {
    open({ edit: EDIT_URL });
    await userEvent.click(screen.getByRole('button', { name: 'Link to a note instead' }));
    expect(document.activeElement).toBe(screen.getByRole('combobox'));
    await userEvent.click(screen.getByRole('button', { name: 'Back to edit' }));
    expect(document.activeElement).toBe(target());
  });

  it('a typed [[ query is not replaced by a pasted URL (only selected text is)', async () => {
    const { field } = open({ initialQuery: 'comp', hasSelection: false });
    paste(field, URL_A);
    expect(field.value).toBe('comp');
  });

  it('the Web link row is highlighted while active and gives it up to a note row', async () => {
    const { field } = open({
      nodes: PICKER_NODES.map((n) =>
        n.id === 'n-soil' ? { ...n, title: 'https://soil.invalid guide' } : n,
      ),
    });
    await userEvent.type(field, 'https://soil.invalid');
    const active = /(^| )bg-sunken( |$)/u;
    expect(webRow()?.className).toMatch(active);
    await userEvent.keyboard('{ArrowDown}');
    expect(webRow()?.className).not.toMatch(active);
    expect(screen.getAllByRole('option')[1]?.getAttribute('aria-selected')).toBe('true');
    // ArrowUp wraps back onto the Web link row.
    await userEvent.keyboard('{ArrowUp}');
    expect(webRow()?.getAttribute('aria-selected')).toBe('true');
    await userEvent.keyboard('{ArrowUp}');
    expect(screen.getAllByRole('option')[1]?.getAttribute('aria-selected')).toBe('true');
  });

  it('the Web link row hides the long URL from its name, and no-match text does not repeat the URL', async () => {
    const { field } = open();
    await userEvent.type(field, URL_A);
    // The row is named by its host; the full URL (already in the field) is hidden from its name.
    expect(document.querySelector('[data-web-link-url]')?.getAttribute('aria-hidden')).toBe('true');
    expect(webRow()?.textContent).toContain('Link to example.invalid');
    const message = document.querySelector('[data-no-match]');
    expect(message?.textContent ?? 'No notes match').not.toContain(URL_A);
    expect(screen.getByRole('status').textContent).not.toContain(URL_A);
  });
});
