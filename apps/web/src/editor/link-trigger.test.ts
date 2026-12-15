/** @vitest-environment jsdom */
import { EditorSelection, EditorState } from '@codemirror/state';
import { EditorView } from '@codemirror/view';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { linkQueryAfterInput, linkTrigger } from './link-trigger';

let view: EditorView | undefined;
afterEach(() => {
  view?.destroy();
  view = undefined;
});

/** Simulates typed input the way CodeMirror does: through the inputHandler facet. */
function type(v: EditorView, text: string) {
  const { from, to } = v.state.selection.main;
  const insert = () =>
    v.state.update({
      changes: { from, to, insert: text },
      selection: EditorSelection.cursor(from + text.length),
      userEvent: 'input.type',
    });
  const handled = v.state.facet(EditorView.inputHandler).some((h) => h(v, from, to, text, insert));
  if (!handled) v.dispatch(insert());
}

function mount(doc: string, onLinkTrigger: (q: string) => void) {
  view = new EditorView({
    parent: document.body,
    state: EditorState.create({
      doc,
      selection: EditorSelection.cursor(doc.length),
      extensions: [EditorState.lineSeparator.of('\n'), linkTrigger(onLinkTrigger)],
    }),
  });
  return view;
}

describe('link trigger', () => {
  it('typing [[ calls the trigger and keeps the text', () => {
    const trigger = vi.fn();
    const v = mount('* Topic\r\nsee ', trigger);
    type(v, '[');
    expect(trigger).not.toHaveBeenCalled();
    type(v, '[');
    expect(trigger).toHaveBeenCalledExactlyOnceWith('', { from: 13, to: 15 });
    expect(v.state.doc.toString()).toBe('* Topic\r\nsee [[');
    expect(v.state.selection.main.head).toBe(v.state.doc.length);
    // Typing on after the trigger does not open it again.
    type(v, 'a');
    expect(trigger).toHaveBeenCalledOnce();
  });

  it('one input inserting [[ and more passes the rest as the query', () => {
    const trigger = vi.fn();
    const v = mount('x ', trigger);
    type(v, '[[comp');
    expect(trigger).toHaveBeenCalledExactlyOnceWith('comp', { from: 2, to: 8 });
  });

  it('pure rule', () => {
    expect(linkQueryAfterInput('see [[', 1)).toBe('');
    expect(linkQueryAfterInput('see [', 1)).toBeNull();
    expect(linkQueryAfterInput('see [[a]] [', 1)).toBeNull();
    expect(linkQueryAfterInput('[[a', 1)).toBeNull();
    expect(linkQueryAfterInput('[[a]][[', 1)).toBe('');
  });
});
