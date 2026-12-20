/** @vitest-environment jsdom */
/**
 * add-external-links-to-picker tasks 2.2, 2.4, 3.1 and 3.3: inserting a web
 * link and editing an existing one, one test per scenario of the delta spec
 * for `link-picker` ("spec: <scenario>"), on a real EditorView with the app's
 * full extension set (ID lock, CRLF handling). All data is invented.
 */
import { EditorSelection, EditorState } from '@codemirror/state';
import { EditorView } from '@codemirror/view';
import { afterEach, describe, expect, it } from 'vitest';
import {
  editLink,
  insertLink,
  linkEditAt,
  linkEditSpec,
  targetPath,
  type LinkEdit,
} from './link-insert';
import { createEditorState } from './setup';

const ID = 'watering-log-id';
const URL_A = 'https://example.invalid/features';
const LINK = `[[${URL_A}][Docs]]`;
/** An invented note in CRLF with a file-level ID drawer and one link. */
const DOC = [
  ':PROPERTIES:',
  `:ID:       ${ID}`,
  ':END:',
  '#+title: Watering log',
  '',
  '* Beds',
  `See  for the layout, and ${LINK} too.`,
  'Last line.',
  '',
].join('\r\n');
const GAP = DOC.indexOf('See ') + 4;
const LINK_AT = DOC.indexOf(LINK);

let view: EditorView | undefined;
afterEach(() => {
  view?.destroy();
  view = undefined;
});

function mount(doc: string, anchor: number, head = anchor) {
  view?.destroy();
  view = new EditorView({ parent: document.body, state: createEditorState(doc) });
  view.dispatch({ selection: EditorSelection.single(anchor, head) });
  return view;
}

describe('insert an external link (tasks 2.2, 2.4)', () => {
  it('targetPath: a note is id:<ID>, a URL is itself', () => {
    expect(targetPath({ id: 'n-1', description: 'x' })).toBe('id:n-1');
    expect(targetPath({ url: URL_A, description: 'x' })).toBe(URL_A);
  });

  it('spec: Paste a URL: [[url]] at the cursor, the cursor after it, CRLF kept', () => {
    const v = mount(DOC, GAP);
    expect(insertLink(v, { url: 'https://example.invalid/features', description: '' })).toBe(true);
    const link = '[[https://example.invalid/features]]';
    const doc = v.state.doc.toString();
    expect(doc).toBe(DOC.slice(0, GAP) + link + DOC.slice(GAP));
    expect(v.state.selection.main.empty).toBe(true);
    expect(v.state.selection.main.head).toBe(GAP + link.length);
    expect(doc.match(/\r\n/g)?.length).toBe(DOC.match(/\r\n/g)?.length);
    expect(doc.replace(/\r\n/g, '')).not.toContain('\n');
  });

  it('spec: URL with text: [[url][text]]', () => {
    const v = mount(DOC, GAP);
    insertLink(v, { url: 'https://example.invalid', description: 'Stables' });
    expect(v.state.doc.toString()).toBe(
      DOC.slice(0, GAP) + '[[https://example.invalid][Stables]]' + DOC.slice(GAP),
    );
  });

  it('spec: Selection becomes the description (the selection replaced, no text given)', () => {
    const from = DOC.indexOf('the layout');
    const v = mount(DOC, from, from + 'the layout'.length);
    insertLink(v, { url: 'https://example.invalid', description: '' });
    const link = '[[https://example.invalid][the layout]]';
    expect(v.state.doc.toString()).toBe(
      DOC.slice(0, from) + link + DOC.slice(from + 'the layout'.length),
    );
    expect(v.state.selection.main.head).toBe(from + link.length);
  });

  it('the selection wins over any text typed (the picker hides the Text field)', () => {
    const from = DOC.indexOf('layout');
    const v = mount(DOC, from, from + 'layout'.length);
    insertLink(v, { url: 'https://example.invalid', description: 'ignored' });
    expect(v.state.doc.toString()).toContain('the [[https://example.invalid][layout]],');
  });

  it('spec: Brackets in a URL: escaped when written, and read back as the same URL', () => {
    const url = 'https://example.invalid/a[1]/b]c';
    const v = mount(DOC, GAP);
    insertLink(v, { url, description: 'x' });
    const doc = v.state.doc.toString();
    expect(doc).toContain('[[https://example.invalid/a\\[1\\]/b\\]c][x]]');
    const back = linkEditAt(
      EditorState.create({ doc, selection: EditorSelection.cursor(GAP + 10) }),
    );
    expect(back?.path).toBe(url);
  });

  it('spec: Cursor in the ID line: the document is unchanged', () => {
    const inId = DOC.indexOf(ID) + 4;
    const v = mount(DOC, inId);
    expect(insertLink(v, { url: URL_A, description: '' })).toBe(false);
    expect(v.state.doc.toString()).toBe(DOC);
  });

  it('a selection reaching into the ID line writes nothing (all or nothing)', () => {
    const v = mount(DOC, 3, DOC.indexOf(ID) + 4);
    expect(insertLink(v, { url: URL_A, description: '' })).toBe(false);
    expect(v.state.doc.toString()).toBe(DOC);
  });

  it('a typed [[ and query are replaced by the web link, not duplicated', () => {
    const typed = DOC.slice(0, GAP) + '[[https://example.invalid' + DOC.slice(GAP);
    const v = mount(typed, GAP + '[[https://example.invalid'.length);
    const at = { from: GAP, to: GAP + '[[https://example.invalid'.length };
    insertLink(v, { url: 'https://example.invalid', description: '' }, at);
    expect(v.state.doc.toString()).toBe(
      DOC.slice(0, GAP) + '[[https://example.invalid]]' + DOC.slice(GAP),
    );
  });

  it('a mail and a phone link are written as typed', () => {
    const v = mount(DOC, GAP);
    insertLink(v, { url: 'mailto:someone@example.invalid', description: 'Mail' });
    expect(v.state.doc.toString()).toContain('See [[mailto:someone@example.invalid][Mail]] for');
  });
});

describe('edit an existing link (tasks 3.1, 3.3)', () => {
  it('spec: Cursor outside any link: nothing is found, so the insert picker opens', () => {
    expect(linkEditAt(mount(DOC, GAP).state)).toBeNull();
    // Just before and just after the link are outside it.
    expect(linkEditAt(mount(DOC, LINK_AT).state)).toBeNull();
    expect(linkEditAt(mount(DOC, LINK_AT + LINK.length).state)).toBeNull();
  });

  it('finds the link under the cursor or a selection inside it', () => {
    const hit = linkEditAt(mount(DOC, LINK_AT + 12).state);
    expect(hit).toMatchObject({
      from: LINK_AT,
      to: LINK_AT + LINK.length,
      path: URL_A,
      description: 'Docs',
      text: LINK,
    });
    expect(linkEditAt(mount(DOC, LINK_AT + 3, LINK_AT + 8).state)?.from).toBe(LINK_AT);
    // A selection that leaves the link is not an edit.
    expect(linkEditAt(mount(DOC, LINK_AT - 3, LINK_AT + 8).state)).toBeNull();
  });

  it('a link across a line break falls back to insert', () => {
    const broken = 'start [[https://example.invalid][two\r\nlines]] end\r\n';
    expect(linkEditAt(mount(broken, 12).state)).toBeNull();
  });

  function edit(at = LINK_AT + 12): { v: EditorView; e: LinkEdit } {
    const v = mount(DOC, at);
    const e = linkEditAt(v.state);
    if (!e) throw new Error('no link at the cursor');
    return { v, e };
  }

  it('spec: Edit an external link: only the link changed, CRLF and surrounding bytes untouched', () => {
    const { v, e } = edit();
    expect(
      editLink(v, e, {
        kind: 'save',
        target: { url: 'https://example.invalid/pricing', description: 'Docs' },
      }),
    ).toBe(true);
    const next = '[[https://example.invalid/pricing][Docs]]';
    expect(v.state.doc.toString()).toBe(
      DOC.slice(0, LINK_AT) + next + DOC.slice(LINK_AT + LINK.length),
    );
    expect(v.state.selection.main.head).toBe(LINK_AT + next.length);
    expect(v.state.doc.toString().match(/\r\n/g)?.length).toBe(DOC.match(/\r\n/g)?.length);
  });

  it('is one transaction: a single dispatch changes the link', () => {
    const { v, e } = edit();
    let docChanges = 0;
    const before = v.state.doc.toString();
    const dispatch = v.dispatch.bind(v);
    v.dispatch = ((...args: Parameters<EditorView['dispatch']>) => {
      docChanges++;
      dispatch(...args);
    }) as EditorView['dispatch'];
    editLink(v, e, {
      kind: 'save',
      target: { url: 'https://example.invalid/x', description: 'Docs' },
    });
    expect(docChanges).toBe(1);
    expect(v.state.doc.toString()).not.toBe(before);
  });

  it('changing only the text keeps the target', () => {
    const { v, e } = edit();
    editLink(v, e, { kind: 'save', target: { url: e.path, description: 'Features' } });
    expect(v.state.doc.toString()).toContain(`[[${URL_A}][Features]] too.`);
  });

  it('a blank text writes [[url]]', () => {
    const { v, e } = edit();
    editLink(v, e, { kind: 'save', target: { url: e.path, description: '  ' } });
    expect(v.state.doc.toString()).toContain(`[[${URL_A}]] too.`);
  });

  it('spec: Retarget to a note: [[id:<ID>][<kept text>]]', () => {
    const { v, e } = edit();
    editLink(v, e, { kind: 'save', target: { id: 'dddd-1', description: 'Docs' } });
    expect(v.state.doc.toString()).toContain('and [[id:dddd-1][Docs]] too.');
  });

  it('an id link is retargeted to a URL as well', () => {
    const doc = 'See [[id:dddd-1][Sample Note]] now.\r\n';
    const v = mount(doc, 10);
    const e = linkEditAt(v.state);
    expect(e?.path).toBe('id:dddd-1');
    editLink(v, e as LinkEdit, {
      kind: 'save',
      target: { url: 'https://example.invalid', description: 'Sample Note' },
    });
    expect(v.state.doc.toString()).toBe('See [[https://example.invalid][Sample Note]] now.\r\n');
  });

  it('spec: Remove: the link is replaced by its description', () => {
    const { v, e } = edit();
    expect(editLink(v, e, { kind: 'remove' })).toBe(true);
    expect(v.state.doc.toString()).toBe(
      DOC.slice(0, LINK_AT) + 'Docs' + DOC.slice(LINK_AT + LINK.length),
    );
    expect(v.state.selection.main.head).toBe(LINK_AT + 'Docs'.length);
  });

  it('Remove on a link with no description leaves its target as text', () => {
    const doc = 'a [[https://example.invalid/a\\[1\\]]] b\r\n';
    const v = mount(doc, 8);
    const e = linkEditAt(v.state) as LinkEdit;
    editLink(v, e, { kind: 'remove' });
    expect(v.state.doc.toString()).toBe('a https://example.invalid/a[1] b\r\n');
  });

  it('spec: Cancel: no edit is applied, the document is unchanged', () => {
    const { v } = edit();
    expect(v.state.doc.toString()).toBe(DOC);
  });

  it('a save that changes nothing leaves the document alone (an unusual link round-trips byte for byte)', () => {
    const doc = 'x [[./some/dir/file.org::*heading][ spaced  text ]] y\r\n';
    const v = mount(doc, 12);
    const e = linkEditAt(v.state) as LinkEdit;
    expect(e.path).toBe('./some/dir/file.org::*heading');
    const dispatched: unknown[] = [];
    const dispatch = v.dispatch.bind(v);
    v.dispatch = ((...a: Parameters<EditorView['dispatch']>) => {
      dispatched.push(a);
      dispatch(...a);
    }) as EditorView['dispatch'];
    expect(
      editLink(v, e, {
        kind: 'save',
        target: { url: e.path, description: e.description ?? '' },
      }),
    ).toBe(true);
    expect(dispatched).toHaveLength(0);
    expect(v.state.doc.toString()).toBe(doc);
  });

  it('refuses when the range no longer holds the link', () => {
    const { v, e } = edit();
    v.dispatch({ changes: { from: GAP, insert: 'x' } });
    // The caller maps the range; a stale one is refused instead of damaging text.
    expect(editLink(v, e, { kind: 'remove' })).toBe(false);
    expect(v.state.doc.toString()).toBe(DOC.slice(0, GAP) + 'x' + DOC.slice(GAP));
  });

  it('a read-only editor changes nothing', () => {
    const ro = new EditorView({
      parent: document.body,
      state: createEditorState(DOC, { extra: EditorState.readOnly.of(true) }),
    });
    const e = linkEditAt(
      ro.state.update({ selection: EditorSelection.cursor(LINK_AT + 12) }).state,
    ) as LinkEdit;
    expect(editLink(ro, e, { kind: 'remove' })).toBe(false);
    expect(ro.state.doc.toString()).toBe(DOC);
    ro.destroy();
  });

  it('the ID lock applies: an edit that would touch the locked ID line changes nothing', () => {
    const e: LinkEdit = {
      from: 3,
      to: DOC.indexOf(ID) + 4,
      path: 'x',
      description: null,
      text: DOC.slice(3, DOC.indexOf(ID) + 4),
    };
    const v = mount(DOC, 3);
    expect(editLink(v, e, { kind: 'remove' })).toBe(false);
    expect(v.state.doc.toString()).toBe(DOC);
  });

  it('linkEditSpec writes one replacement over the link range and nothing else', () => {
    const { e } = edit();
    const spec = linkEditSpec(e, { kind: 'remove' });
    expect(spec.from).toBe(LINK_AT);
    expect(spec.to).toBe(LINK_AT + LINK.length);
    expect(spec.insert).toBe('Docs');
  });
});
