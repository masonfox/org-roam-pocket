/** @vitest-environment jsdom */
/**
 * The textarea adapter behind the composers' toolbar: the editor's own
 * transforms run on a textarea's text (first line = heading) and the result
 * goes back as plain text with the caret where an editor would put it.
 */
import { afterEach, describe, expect, it } from 'vitest';
import { addTag, listItem, runAction, runTransform } from './commands';
import { editLink, insertLink, linkEditAt } from './link-insert';
import { TextareaView, virtualHeading } from './textarea-view';

let field: HTMLTextAreaElement;

afterEach(() => {
  field?.remove();
});

/** A textarea with `text` and the caret at `from`..`to`, and the adapter over it (state kept like React's: shown at once). */
function make(text: string, from: number, to = from, readOnly = false) {
  field = document.createElement('textarea');
  document.body.append(field);
  field.value = text;
  field.setSelectionRange(from, to);
  const host = { text, readOnly, changes: 0 };
  const view = new TextareaView({
    field,
    text: () => host.text,
    readOnly: () => host.readOnly,
    setText: (t) => {
      host.text = t;
      host.changes++;
      // What React does on the next render: the field shows the text.
      field.value = t;
      view.settle();
    },
  });
  return { view, host };
}

const caret = () => [field.selectionStart, field.selectionEnd];

describe('TextareaView', () => {
  it('shows the editor the text behind a virtual heading, with the field’s selection', () => {
    const { view } = make('Buy milk', 3, 8);
    const { state } = view;
    expect(state.doc.toString()).toBe(`${virtualHeading(1)}Buy milk`);
    expect(state.selection.main.from).toBe(5);
    expect(state.selection.main.to).toBe(10);
    expect(state.readOnly).toBe(false);
  });

  it('TODO cycles the first line and keeps the caret in the same word', () => {
    const { view, host } = make('Buy milk', 3);
    runAction(view.asEditorView(), 'todo', { onLink: () => undefined });
    expect(host.text).toBe('TODO Buy milk');
    expect(caret()).toEqual([8, 8]);
    runAction(view.asEditorView(), 'todo', { onLink: () => undefined });
    expect(host.text).toBe('DONE Buy milk');
    runAction(view.asEditorView(), 'todo', { onLink: () => undefined });
    expect(host.text).toBe('Buy milk');
    expect(caret()).toEqual([3, 3]);
  });

  it('TODO on an empty field writes the keyword', () => {
    const { view, host } = make('', 0);
    runAction(view.asEditorView(), 'todo', { onLink: () => undefined });
    expect(host.text).toBe('TODO');
  });

  it('the tag goes to the end of the first line, even from a caret in the body', () => {
    const { view, host } = make('Title\nthe body', 9);
    runTransform(view.asEditorView(), addTag('home'));
    expect(host.text).toBe('Title :home:\nthe body');
    expect(caret()).toEqual([16, 16]);
    runTransform(view.asEditorView(), addTag('yard'));
    expect(host.text).toBe('Title :home:yard:\nthe body');
  });

  it('a list item on the first line starts a body line; on a list line it continues the list', () => {
    const { view, host } = make('Title', 5);
    runTransform(view.asEditorView(), listItem);
    expect(host.text).toBe('Title\n- ');
    expect(caret()).toEqual([8, 8]);
    host.text = 'Title\n- one';
    field.value = host.text;
    field.setSelectionRange(host.text.length, host.text.length);
    runTransform(view.asEditorView(), listItem);
    expect(host.text).toBe('Title\n- one\n- ');
  });

  it('never leaks the virtual heading into the text', () => {
    const { view, host } = make('Title\n- one', 11);
    runTransform(view.asEditorView(), listItem);
    runAction(view.asEditorView(), 'todo', { onLink: () => undefined });
    expect(host.text.startsWith('*')).toBe(false);
    expect(host.text).not.toContain(virtualHeading(1).trim() + ' Title');
  });

  it('drops a change that would reach the virtual heading', () => {
    const { view, host } = make('Title', 2);
    view.dispatch({ changes: { from: 0, to: 1, insert: '' } });
    expect(host.text).toBe('Title');
    expect(host.changes).toBe(0);
  });

  it('changes nothing while read-only', () => {
    const { view, host } = make('Title', 5, 5, true);
    expect(view.state.readOnly).toBe(true);
    runTransform(view.asEditorView(), listItem);
    expect(host.text).toBe('Title');
    expect(host.changes).toBe(0);
  });

  it('inserts a link at the caret, and a selection becomes its description', () => {
    const { view, host } = make('See ', 4);
    expect(insertLink(view.asEditorView(), { id: 'abc', description: 'Plants' })).toBe(true);
    expect(host.text).toBe('See [[id:abc][Plants]]');
    const sel = make('See Plants today', 4, 10);
    expect(insertLink(sel.view.asEditorView(), { id: 'abc', description: 'Other' })).toBe(true);
    expect(sel.host.text).toBe('See [[id:abc][Plants]] today');
  });

  it('finds the link under the caret and edits it', () => {
    const text = 'See [[id:abc][Plants]] now';
    const { view, host } = make(text, 12);
    const edit = linkEditAt(view.state);
    expect(edit?.path).toBe('id:abc');
    expect(editLink(view.asEditorView(), edit!, { kind: 'remove' })).toBe(true);
    expect(host.text).toBe('See Plants now');
  });

  it('keeps a backward selection backward when the caret is put back', () => {
    const { view } = make('Buy milk', 8, 3);
    field.setSelectionRange(3, 8, 'backward');
    runAction(view.asEditorView(), 'todo', { onLink: () => undefined });
    expect(field.value).toBe('TODO Buy milk');
    expect(field.selectionDirection).toBe('backward');
    expect([field.selectionStart, field.selectionEnd]).toEqual([8, 13]);
  });

  it('a change of the selection alone moves the caret without touching the text', () => {
    const { view, host } = make('Title\nbody', 0);
    // Positions are the editor's: two past the field's (the virtual heading).
    view.dispatch({ selection: { anchor: 8 } });
    expect(host.changes).toBe(0);
    expect(caret()).toEqual([6, 6]);
  });

  it('refuses a change itself while read-only, whoever calls it', () => {
    const { view, host } = make('Title', 5, 5, true);
    view.dispatch({ changes: { from: 7, insert: 'x' } });
    expect(host.text).toBe('Title');
    expect(host.changes).toBe(0);
  });

  it('has no screen position for the caret (the picker is a sheet on a phone)', () => {
    const { view } = make('x', 1);
    expect(view.coordsAtPos()).toBeNull();
  });

  it('reports the field as its content and its focus', () => {
    const { view } = make('x', 1);
    expect(view.contentDOM).toBe(field);
    expect(view.hasFocus).toBe(false);
    field.focus();
    expect(view.hasFocus).toBe(true);
  });
});
