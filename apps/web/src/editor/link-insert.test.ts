/** @vitest-environment jsdom */
/**
 * Task 7.2: link insertion, one test per scenario of specs/link-picker that the
 * insert logic decides ("spec: <scenario>"), on a real EditorView with the
 * app's full extension set (ID lock, CRLF handling, `[[` trigger).
 */
import { EditorSelection, EditorState } from '@codemirror/state';
import { EditorView } from '@codemirror/view';
import { indexFile } from '@org-roam-pocket/org';
import { afterEach, describe, expect, it } from 'vitest';
import {
  cleanDescription,
  escapeLinkPath,
  insertLink,
  linkInsertion,
  orgIdLink,
  type LinkTrigger,
} from './link-insert';
import { createEditorState } from './setup';

const ID = 'watering-log-id';
/** An invented note in CRLF, with a file-level ID drawer. */
const CRLF_DOC = [
  ':PROPERTIES:',
  `:ID:       ${ID}`,
  ':END:',
  '#+title: Watering log',
  '',
  '* Beds',
  'See  for the layout.',
  '',
].join('\r\n');

let view: EditorView | undefined;
afterEach(() => {
  view?.destroy();
  view = undefined;
});

let lastTrigger: { query: string; at: LinkTrigger } | null = null;

function mount(doc: string, cursor: number) {
  lastTrigger = null;
  view = new EditorView({
    parent: document.body,
    state: createEditorState(doc, {
      onLink: (query, at) => {
        if (at) lastTrigger = { query, at };
      },
    }),
  });
  view.dispatch({ selection: EditorSelection.cursor(cursor) });
  return view;
}

/** Typed input, the way CodeMirror delivers it: through the inputHandler facet. */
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

const gap = CRLF_DOC.indexOf('See ') + 4;

describe('link insertion (task 7.2)', () => {
  it('spec: Insert by title', () => {
    const v = mount(CRLF_DOC, gap);
    expect(insertLink(v, { id: 'dddd-1', description: 'Sample Note' })).toBe(true);
    const link = '[[id:dddd-1][Sample Note]]';
    const doc = v.state.doc.toString();
    expect(doc).toBe(CRLF_DOC.slice(0, gap) + link + CRLF_DOC.slice(gap));
    // The cursor is after the link.
    expect(v.state.selection.main.empty).toBe(true);
    expect(v.state.selection.main.head).toBe(gap + link.length);
    // CRLF intact: every line break is still \r\n.
    expect(doc.match(/\r\n/g)?.length).toBe(CRLF_DOC.match(/\r\n/g)?.length);
    expect(doc.replace(/\r\n/g, '')).not.toContain('\n');
  });

  it('spec: Insert by alias', () => {
    const v = mount(CRLF_DOC, gap);
    insertLink(v, { id: 'dddd-1', description: 'SN' });
    expect(v.state.doc.toString()).toContain('See [[id:dddd-1][SN]] for the layout.');
  });

  it('spec: Picker opened by double brackets', () => {
    const v = mount(CRLF_DOC, gap);
    type(v, '[');
    type(v, '[');
    expect(lastTrigger).toEqual({ query: '', at: { from: gap, to: gap + 2 } });
    insertLink(v, { id: 'dddd-1', description: 'Sample Note' }, lastTrigger!.at);
    const doc = v.state.doc.toString();
    expect(doc).toContain('See [[id:dddd-1][Sample Note]] for the layout.');
    // Not duplicated: exactly one `[[` in the line.
    expect(v.state.doc.lineAt(gap).text.split('[[').length - 1).toBe(1);
    expect(v.state.selection.main.head).toBe(gap + '[[id:dddd-1][Sample Note]]'.length);
  });

  it('spec: Picker opened by double brackets (query typed with the brackets is replaced too)', () => {
    const v = mount(CRLF_DOC, gap);
    type(v, '[[samp');
    expect(lastTrigger).toEqual({ query: 'samp', at: { from: gap, to: gap + 6 } });
    insertLink(v, { id: 'dddd-1', description: 'Sample Note' }, lastTrigger!.at);
    expect(v.state.doc.toString()).toBe(
      CRLF_DOC.slice(0, gap) + '[[id:dddd-1][Sample Note]]' + CRLF_DOC.slice(gap),
    );
  });

  it('spec: Dismiss after typing brackets', () => {
    const v = mount(CRLF_DOC, gap);
    type(v, '[');
    type(v, '[');
    expect(lastTrigger).not.toBeNull();
    // Dismissed: nothing is inserted, so the typed `[[` stays as typed text.
    expect(v.state.doc.toString()).toBe(CRLF_DOC.slice(0, gap) + '[[' + CRLF_DOC.slice(gap));
  });

  it('spec: Journal target', () => {
    const v = mount(CRLF_DOC, gap);
    insertLink(v, { id: '2026-12-09', description: 'December, 09 2026 (Wed)' });
    expect(v.state.doc.toString()).toContain('See [[id:2026-12-09][December, 09 2026 (Wed)]] for');
  });

  it('spec: Create from the picker (the new note is linked by its ID)', () => {
    expect(orgIdLink({ id: 'eeee-9', description: 'Mulch depth' })).toBe(
      '[[id:eeee-9][Mulch depth]]',
    );
  });

  it('links by ID only: the title never becomes the link target', () => {
    const link = orgIdLink({ id: 'dddd-1', description: 'Sample Note' });
    expect(link.startsWith('[[id:dddd-1]')).toBe(true);
    expect(link).not.toContain('roam:');
  });

  it('the ID lock still applies: a cursor in the :ID: line inserts nothing', () => {
    const inId = CRLF_DOC.indexOf(ID) + 4;
    const v = mount(CRLF_DOC, inId);
    expect(insertLink(v, { id: 'dddd-1', description: 'Sample Note' })).toBe(false);
    expect(v.state.doc.toString()).toBe(CRLF_DOC);
  });

  it('a read-only editor (after a conflict) inserts nothing', () => {
    const ro = new EditorView({
      parent: document.body,
      state: createEditorState(CRLF_DOC, { extra: EditorState.readOnly.of(true) }),
    });
    expect(insertLink(ro, { id: 'x', description: 'y' })).toBe(false);
    expect(ro.state.doc.toString()).toBe(CRLF_DOC);
    ro.destroy();
  });

  it('a selection is kept: the link goes after it', () => {
    const v = mount(CRLF_DOC, gap);
    const from = CRLF_DOC.indexOf('the layout');
    v.dispatch({ selection: EditorSelection.range(from, from + 3) });
    insertLink(v, { id: 'dddd-1', description: 'Sample Note' });
    expect(v.state.doc.toString()).toContain('for the[[id:dddd-1][Sample Note]] layout.');
  });

  it('a trigger range that no longer holds `[[` falls back to the cursor', () => {
    const v = mount(CRLF_DOC, gap);
    const spec = linkInsertion(v.state, { id: 'a', description: 'B' }, { from: gap, to: gap + 2 });
    expect(spec.from).toBe(gap);
    expect(spec.changes).toEqual({ from: gap, to: gap, insert: '[[id:a][B]]' });
  });

  it('a quoted alias with escaped newlines is written on one line', () => {
    const note = [
      ':PROPERTIES:',
      ':ID:       alias-note',
      ':ROAM_ALIASES: "Garden\\n* New heading\\r\\nend"',
      ':END:',
      '#+title: Alias note',
      '',
    ].join('\n');
    const alias = indexFile(note, 'alias_note.org').nodes[0]!.aliases[0]!;
    expect(alias).toBe('Garden\n* New heading\r\nend');
    const v = mount(CRLF_DOC, gap);
    const lines = v.state.doc.lines;
    insertLink(v, { id: 'alias-note', description: alias });
    expect(v.state.doc.lines).toBe(lines);
    expect(v.state.doc.toString()).toContain('See [[id:alias-note][Garden * New heading end]] for');
  });

  it('escapes paths in one pass: a long backslash run is fast and matches org-link-escape', () => {
    const run = '\\'.repeat(40_000);
    const start = performance.now();
    expect(escapeLinkPath(`id:${run}a`)).toBe(`id:${run}a`);
    expect(escapeLinkPath(`id:${run}`)).toBe(`id:${run}${run}`);
    // The old regex took over 2 s for this run.
    expect(performance.now() - start).toBeLessThan(1000);
    expect(escapeLinkPath('id:a\\b')).toBe('id:a\\b');
    expect(escapeLinkPath('id:a\\[b')).toBe('id:a\\\\\\[b');
    expect(escapeLinkPath('id:]x[')).toBe('id:\\]x\\[');
  });

  it('writes the link as org-link-make-string does', () => {
    expect(cleanDescription('  Beds [north]  ')).toBe('Beds [north]​');
    expect(cleanDescription('a]]b')).toBe('a]​]b');
    expect(cleanDescription('   ')).toBe('');
    expect(orgIdLink({ id: 'x', description: '' })).toBe('[[id:x]]');
    expect(escapeLinkPath('id:a[b]c')).toBe('id:a\\[b\\]c');
    expect(escapeLinkPath('id:a\\')).toBe('id:a\\\\');
    expect(escapeLinkPath('id:2026-12-09')).toBe('id:2026-12-09');
  });
});
