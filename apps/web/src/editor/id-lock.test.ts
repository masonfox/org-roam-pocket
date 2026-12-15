/**
 * @vitest-environment jsdom
 */
import { deleteCharBackward, insertNewlineAndIndent, selectAll } from '@codemirror/commands';
import { EditorSelection, EditorState } from '@codemirror/state';
import { EditorView } from '@codemirror/view';
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { afterEach, describe, expect, it } from 'vitest';
import { findFileIdDrawer } from '@org-roam-pocket/org';
import { REMOTE, fileIdLockRanges, fileIdLockRangesOf, idLock } from './id-lock';

const FIXTURES = resolve(import.meta.dirname, '../../../../fixtures');

const ID = ':ID:       cccccccc-0000-4000-8000-0000000001';
const ALIASES = ':ROAM_ALIASES: "Sample alias"';
const DRAWER = `:PROPERTIES:\n${ID}\n${ALIASES}\n:END:\n`;
const DOC =
  DRAWER +
  '#+title: Sample note\n' +
  '\n' +
  'Body line with words.\n' +
  '* Heading\n' +
  ':PROPERTIES:\n' +
  ':ID:       cccccccc-0000-4000-8000-0000000002\n' +
  ':END:\n' +
  'Heading body.\n';

const views: EditorView[] = [];
afterEach(() => {
  for (const v of views.splice(0)) {
    v.dom.parentElement?.remove();
    v.destroy();
  }
});

function makeView(doc: string): EditorView {
  const parent = document.createElement('div');
  document.body.appendChild(parent);
  const view = new EditorView({
    state: EditorState.create({
      doc,
      extensions: [EditorState.lineSeparator.of('\n'), idLock()],
    }),
    parent,
  });
  views.push(view);
  return view;
}

const text = (v: EditorView) => v.state.doc.toString();

function type(v: EditorView, at: number, insert: string): void {
  v.dispatch({
    changes: { from: at, insert },
    selection: { anchor: at + insert.length },
    userEvent: 'input.type',
  });
}

function paste(v: EditorView, from: number, to: number, insert: string): void {
  v.dispatch({ selection: { anchor: from, head: to } });
  v.dispatch(v.state.replaceSelection(insert), { userEvent: 'input.paste' });
}

/** Run a command with the cursor at `at`. */
function at(v: EditorView, pos: number, cmd: (v: EditorView) => boolean): void {
  v.dispatch({ selection: EditorSelection.cursor(pos) });
  cmd(v);
}

describe('fileIdLockRanges', () => {
  it('finds the file-level drawer lines, each with its line break', () => {
    const r = fileIdLockRanges(DOC);
    expect(r.map((l) => [l.kind, DOC.slice(l.from, l.to)])).toEqual([
      ['properties', ':PROPERTIES:\n'],
      ['id', `${ID}\n`],
      ['end', ':END:\n'],
    ]);
  });

  it('accepts lines ending in \\r\\n', () => {
    const crlf = DOC.replace(/\n/gu, '\r\n');
    expect(fileIdLockRanges(crlf).map((l) => crlf.slice(l.from, l.to))).toEqual([
      ':PROPERTIES:\r\n',
      `${ID}\r\n`,
      ':END:\r\n',
    ]);
  });

  it('splits lines on a lone \\r and mixed endings, like the indexer', () => {
    const cr = ':PROPERTIES:\r:ID: a\r:END:\rbody';
    expect(fileIdLockRanges(cr).map((l) => [l.kind, cr.slice(l.from, l.to)])).toEqual([
      ['properties', ':PROPERTIES:\r'],
      ['id', ':ID: a\r'],
      ['end', ':END:\r'],
    ]);
    const mixed = `# c\r:PROPERTIES:\r\n${ID}\r${ALIASES}\n:END:\r\nbody\r* H\n`;
    expect(fileIdLockRanges(mixed).map((l) => mixed.slice(l.from, l.to))).toEqual([
      ':PROPERTIES:\r\n',
      `${ID}\r`,
      ':END:\r\n',
    ]);
    // :END: at the very end after a lone \r line, and a trailing lone \r.
    const tail = `:PROPERTIES:\r${ID}\r:END:\r`;
    expect(fileIdLockRanges(tail).map((l) => tail.slice(l.from, l.to))).toEqual([
      ':PROPERTIES:\r',
      `${ID}\r`,
      ':END:\r',
    ]);
    // Same answer as the indexer's own rules on every variant.
    const docs = [
      cr,
      mixed,
      tail,
      `:PROPERTIES:\r\r${ID}\n:END:\n`, // a blank line inside: no drawer
      `Prose\r${DRAWER}`, // prose before the drawer
      `\r\n\r# c\n${DRAWER}`,
      `:PROPERTIES:\n${ID}\r:END:`,
    ];
    for (const doc of docs) {
      const lines = doc.replace(/\r\n?/gu, '\n').split('\n');
      const drawer = findFileIdDrawer(lines);
      const want = drawer ? [drawer.start, ...drawer.idLines, drawer.end].map((i) => lines[i]) : [];
      const got = fileIdLockRanges(doc).map((l) => doc.slice(l.from, l.to).replace(/\r?\n?$/u, ''));
      expect(got).toEqual(want);
    }
  });

  it('reads only as many lines as the leading drawer needs', () => {
    const body = Array.from({ length: 50_000 }, (_, i) => `Body line ${i}`).join('\n');
    const count = (doc: string) => {
      let read = 0;
      const pieces = function* () {
        for (const p of doc.split('\n')) {
          read++;
          yield p;
        }
      };
      const ranges = fileIdLockRangesOf(pieces(), doc.length);
      return { read, ranges };
    };
    expect(count(`${DRAWER}${body}`)).toMatchObject({ read: 4 });
    expect(count(`${DRAWER}${body}`).ranges).toEqual(fileIdLockRanges(`${DRAWER}${body}`));
    expect(count(`# one\n\n# two\n${DRAWER}${body}`).read).toBe(7);
    expect(count(`Prose first\n${DRAWER}${body}`)).toEqual({ read: 1, ranges: [] });
    expect(count(body)).toEqual({ read: 1, ranges: [] });
    // An unclosed drawer: reading stops at the first line that cannot be in it.
    expect(count(`:PROPERTIES:\n${ID}\n${body}`)).toEqual({ read: 3, ranges: [] });
    // Lone-CR files are one editor line: still cut short inside it.
    expect(count(`${DRAWER}${body}`.replace(/\n/gu, '\r')).ranges).toHaveLength(3);
  });

  it('gives the indexer rules answer on malformed and unusual drawers', () => {
    const body = '\nBody.\n* Heading\n:PROPERTIES:\n:ID: h\n:END:\n';
    const docs = [
      DRAWER,
      `# c\n#\n \t\n${DRAWER}`,
      `#not-a-comment\n${DRAWER}`,
      `\u0085\n\u001c\u001f\n\u00a0\u3000\n${DRAWER}`,
      `\ufeff\n${DRAWER}`, // U+FEFF is not Python whitespace
      `x :PROPERTIES:\n${ID}\n:END:\n`,
      `  :properties:  \n${ID}\n  :end:\t\n`,
      `:PROPERTIES:\n${ID}\n\n:END:\n`, // blank line inside
      `:PROPERTIES:\n${ID}\nnot a property\n:END:\n`,
      `:PROPERTIES:\n${ID}\n:END: x\n:END:\n`,
      `:PROPERTIES:\n${ID}\n`, // unclosed
      `:PROPERTIES:\n:ID:\n:END:\n`, // empty ID
      `:PROPERTIES:\n:ID: a\n:ID+: b\n:id: c\n:END:\n`,
      `:PROPERTIES:\n:ID+: a\n:END:\n`,
      `* Heading first\n${DRAWER}`,
      `:PROPERTIES:\n:ROAM_ALIASES: x\n:END:\n`,
      '',
    ];
    for (const head of docs) {
      for (const doc of [head, `${head}${body}`, `${head}${body}`.replace(/\n/gu, '\r\n')]) {
        const lines = doc.replace(/\r\n?/gu, '\n').split('\n');
        const drawer = findFileIdDrawer(lines);
        const want = drawer
          ? [drawer.start, ...drawer.idLines, drawer.end].map((i) => lines[i])
          : [];
        const got = fileIdLockRanges(doc).map((l) =>
          doc.slice(l.from, l.to).replace(/\r?\n?$/u, ''),
        );
        expect(got, JSON.stringify(doc)).toEqual(want);
      }
    }
  });

  it('ends at the document end when :END: is the last line', () => {
    const doc = `:PROPERTIES:\n${ID}\n:END:`;
    expect(fileIdLockRanges(doc).at(-1)).toEqual({
      from: doc.length - 5,
      to: doc.length,
      kind: 'end',
    });
  });

  it('allows blank and comment lines before the drawer, like the indexer', () => {
    const doc = `# comment\n\n${DRAWER}`;
    expect(fileIdLockRanges(doc).map((l) => l.kind)).toEqual(['properties', 'id', 'end']);
    expect(fileIdLockRanges(`Prose first\n${DRAWER}`)).toEqual([]);
  });
});

describe('ID lock', () => {
  it('typing in the ID value is refused (start, middle, end)', () => {
    const v = makeView(DOC);
    const value = DOC.indexOf('cccccccc');
    const lineEnd = DOC.indexOf('\n', value);
    for (const pos of [value, value + 10, lineEnd, DOC.indexOf(':ID:')]) {
      type(v, pos, 'x');
      expect(text(v)).toBe(DOC);
    }
    // Deleting inside the value (Backspace) and Enter inside it are refused too.
    at(v, value + 5, deleteCharBackward);
    at(v, value + 5, insertNewlineAndIndent);
    at(v, lineEnd, deleteCharBackward);
    expect(text(v)).toBe(DOC);
  });

  it('shows ID locked label', () => {
    const v = makeView(DOC);
    const labels = v.contentDOM.querySelectorAll('.cm-org-id-lock-label');
    expect(labels).toHaveLength(1);
    const label = labels[0] as HTMLElement;
    expect(label.textContent).toBe('ID locked');
    expect(label.getAttribute('aria-label')).toBe('ID locked, read-only');
    const line = label.closest('.cm-line') as HTMLElement;
    expect(line.classList.contains('cm-org-id-locked')).toBe(true);
    expect(line.textContent).toBe(`${ID}ID locked`);
    // The label is display only: it is not part of the document.
    expect(text(v)).toBe(DOC);
  });

  it('spec: select all and delete keeps drawer and ID line', () => {
    const v = makeView(DOC);
    selectAll(v);
    deleteCharBackward(v);
    expect(text(v)).toBe(`:PROPERTIES:\n${ID}\n:END:\n`);
    // A second select all and delete changes nothing more.
    selectAll(v);
    deleteCharBackward(v);
    expect(text(v)).toBe(`:PROPERTIES:\n${ID}\n:END:\n`);
  });

  it('paste over the ID keeps it', () => {
    const v = makeView(DOC);
    const from = DOC.indexOf('Sample alias') + 3;
    const to = DOC.indexOf('line with');
    paste(v, from, to, 'PASTED');
    expect(text(v)).toBe(
      `:PROPERTIES:\n${ID}\n:ROAM_ALIASES: "SamPASTED\n:END:\nline with words.\n` +
        DOC.slice(DOC.indexOf('* Heading')),
    );

    // From a comment line above the drawer, across the ID, into the body.
    const doc2 = `# A comment\n${DOC}`;
    const v2 = makeView(doc2);
    paste(v2, 2, doc2.indexOf('Body line'), 'Note');
    expect(text(v2)).toBe(
      `# Note\n:PROPERTIES:\n${ID}\n:END:\n` + doc2.slice(doc2.indexOf('Body line')),
    );
    expect(fileIdLockRanges(text(v2)).map((l) => l.kind)).toEqual(['properties', 'id', 'end']);

    // Select all then paste, with the drawer at the very top: the replacement starts
    // inside the locked lines, so CodeMirror drops its text and only the deletion
    // around the lock is kept (open item: the pasted text is lost).
    const v3 = makeView(DOC);
    paste(v3, 0, DOC.length, 'PASTED');
    expect(text(v3)).toBe(`:PROPERTIES:\n${ID}\n:END:\n`);
  });

  it('aliases in the drawer stay editable', () => {
    const v = makeView(DOC);
    const value = DOC.indexOf('"Sample alias"');
    v.dispatch({
      changes: { from: value, to: value + '"Sample alias"'.length, insert: '"Other"' },
    });
    expect(text(v)).toBe(DOC.replace('"Sample alias"', '"Other"'));
    // Enter at the end of the alias line adds a property line inside the drawer.
    const aliasEnd = text(v).indexOf('"Other"') + '"Other"'.length;
    type(v, aliasEnd, '\n:ROAM_REFS: [[https://refs.example.com]]');
    expect(text(v)).toContain('"Other"\n:ROAM_REFS: [[https://refs.example.com]]\n:END:\n');
    // The whole alias line can be selected and deleted.
    const aliasLine = v.state.doc.line(3);
    v.dispatch({ changes: { from: aliasLine.from, to: aliasLine.to + 1 } });
    expect(text(v).startsWith(`:PROPERTIES:\n${ID}\n:ROAM_REFS:`)).toBe(true);
  });

  it('heading-level IDs are not locked', () => {
    const v = makeView(DOC);
    const headingId = DOC.indexOf('cccccccc-0000-4000-8000-0000000002');
    type(v, headingId, 'x');
    expect(text(v)).toBe(DOC.slice(0, headingId) + 'x' + DOC.slice(headingId));
  });

  it('edge insertions', () => {
    const endLineEnd = DRAWER.length; // just after the :END: line break
    const idValueEnd = DOC.indexOf('\n', DOC.indexOf('cccccccc'));
    const aliasEnd = DOC.indexOf(ALIASES) + ALIASES.length;

    const accepted: [number, string][] = [
      [0, '\n'], // a blank line before :PROPERTIES:
      [0, '# note\n'], // a comment line before it
      [endLineEnd, 'x'], // after the :END: line break
      [aliasEnd, 'x'], // end of an editable line inside the drawer
    ];
    for (const [pos, insert] of accepted) {
      const v = makeView(DOC);
      type(v, pos, insert);
      expect(text(v)).toBe(DOC.slice(0, pos) + insert + DOC.slice(pos));
    }

    const refused: [number, string][] = [
      [idValueEnd, 'x'], // end of the ID value, before its line break
      [0, 'x'], // in front of :PROPERTIES: on the same line
      [0, 'Prose\n'], // a prose line would stop the drawer being file-level
      [endLineEnd - 1, 'x'], // end of the :END: line
      [DOC.indexOf(':END:'), 'x'], // start of the :END: line
      // Enter at the end of the alias line: a blank line ends the drawer for org,
      // so the file would lose its ID (open item: type a new property in one go).
      [aliasEnd, '\n'],
    ];
    for (const [pos, insert] of refused) {
      const v = makeView(DOC);
      type(v, pos, insert);
      expect(text(v)).toBe(DOC);
    }

    // Backspace at the start of the line after :END: and at the start of :END:
    // would join protected lines to their neighbours: refused.
    const v = makeView(DOC);
    at(v, endLineEnd, deleteCharBackward);
    at(v, DOC.indexOf(':END:'), deleteCharBackward);
    expect(text(v)).toBe(DOC);
  });

  it('remote annotation bypasses the lock', () => {
    const v = makeView(DOC);
    const value = DOC.indexOf('cccccccc');
    v.dispatch({
      changes: { from: value, to: value + 8, insert: 'dddddddd' },
      annotations: REMOTE.of(true),
    });
    expect(text(v)).toBe(
      DOC.replace('cccccccc-0000-4000-8000-0000000001', 'dddddddd-0000-4000-8000-0000000001'),
    );
    // The label follows the new text.
    expect(v.contentDOM.querySelectorAll('.cm-org-id-lock-label')).toHaveLength(1);
  });

  it('file without ID locks nothing', () => {
    const emptyId = readFileSync(`${FIXTURES}/edge-notes/sub/empty-id.org`, 'utf8');
    expect(fileIdLockRanges(emptyId)).toEqual([]);
    const v = makeView(emptyId);
    expect(v.contentDOM.querySelectorAll('.cm-org-id-lock-label')).toHaveLength(0);
    const idEnd = emptyId.indexOf(':ID:') + 4;
    type(v, idEnd, ' x');
    expect(text(v)).toBe(emptyId.replace(':ID:\n', ':ID: x\n'));
    // Once it has a value, that ID is the file's ID and is locked.
    expect(v.contentDOM.querySelectorAll('.cm-org-id-lock-label')).toHaveLength(1);
    const fresh = makeView(emptyId);
    selectAll(fresh);
    deleteCharBackward(fresh);
    expect(text(fresh)).toBe('');

    const noDrawer = '#+title: Plain\n* Heading\n';
    expect(fileIdLockRanges(noDrawer)).toEqual([]);
  });

  it('locks the drawer of a lone-CR file and of a mixed file; other bytes stay exact', () => {
    for (const doc of [
      DOC.replace(/\n/gu, '\r'),
      `:PROPERTIES:\r\n${ID}\r${ALIASES}\n:END:\r#+title: T\r\nBody.\rMore.\n`,
    ]) {
      const v = makeView(doc);
      expect(v.contentDOM.querySelectorAll('.cm-org-id-lock-label')).toHaveLength(1);
      const value = doc.indexOf('cccccccc');
      type(v, value + 3, 'x');
      type(v, value + ID.length - ':ID:       '.length, 'x'); // between the value and its \r
      at(v, value + 3, deleteCharBackward);
      paste(v, value + 2, value + 6, 'P');
      expect(text(v)).toBe(doc);
      // Text after the drawer stays editable, byte for byte.
      const body = doc.indexOf('Body');
      type(v, body, 'Z');
      expect(text(v)).toBe(`${doc.slice(0, body)}Z${doc.slice(body)}`);
      // Select all and delete keeps the locked lines with their own separators.
      selectAll(v);
      deleteCharBackward(v);
      const kept = fileIdLockRanges(doc)
        .map((l) => doc.slice(l.from, l.to))
        .join('');
      expect(text(v)).toBe(kept);
      // Backspace at the start of :PROPERTIES:'s next line cannot glue it on.
      at(v, kept.indexOf(':ID:'), deleteCharBackward);
      expect(text(v)).toBe(kept);
    }
  });

  it('locks the drawer of a CRLF file (lines end in \\r)', () => {
    const crlf = DOC.replace(/\n/gu, '\r\n');
    const v = makeView(crlf);
    const value = crlf.indexOf('cccccccc');
    type(v, value + 3, 'x');
    type(v, crlf.indexOf('\r\n', value), 'x'); // between the value and its \r
    expect(text(v)).toBe(crlf);
    expect(v.contentDOM.querySelectorAll('.cm-org-id-lock-label')).toHaveLength(1);
    selectAll(v);
    deleteCharBackward(v);
    expect(text(v)).toBe(`:PROPERTIES:\r\n${ID}\r\n:END:\r\n`);
  });
});
