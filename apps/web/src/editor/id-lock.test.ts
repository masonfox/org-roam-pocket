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
import {
  REMOTE,
  fileIdLockRanges,
  idLock,
  idLockRanges,
  idLockScanCount,
  pasteBelowDrawer,
} from './id-lock';

const FIXTURES = resolve(import.meta.dirname, '../../../../fixtures');

const ID = ':ID:       cccccccc-0000-4000-8000-0000000001';
const HID = ':ID:       cccccccc-0000-4000-8000-0000000002';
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

  it('a large note: the editor locks its drawer and scans it once per keystroke', () => {
    const body = Array.from({ length: 50_000 }, (_, i) => `Body line ${i}`).join('\n');
    for (const doc of [`${DRAWER}${body}`, `${DRAWER}${body}`.replace(/\n/gu, '\r\n')]) {
      let state = EditorState.create({
        doc,
        extensions: [EditorState.lineSeparator.of('\n'), idLock()],
      });
      const step = (from: number, insert: string) => {
        const before = idLockScanCount();
        state = state.update({ changes: { from, insert }, userEvent: 'input.type' }).state;
        return idLockScanCount() - before;
      };
      // Typing at the end of the body: kept, one scan.
      expect(step(state.doc.length, 'x')).toBe(1);
      expect(state.doc.toString()).toBe(`${doc}x`);
      // Typing in the ID value: refused.
      step(doc.indexOf('cccccccc') + 1, 'x');
      expect(state.doc.toString()).toBe(`${doc}x`);
      expect(fileIdLockRanges(state.doc.toString())).toEqual(fileIdLockRanges(doc));
    }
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

describe('scans per edit', () => {
  const stateOf = (doc: string) =>
    EditorState.create({ doc, extensions: [EditorState.lineSeparator.of('\n'), idLock()] });
  /** Full document scans made by one edit, its new state (and its decorations) included. */
  function scansFor(state: EditorState, from: number, to: number, insert: string) {
    const before = idLockScanCount();
    const next = state.update({ changes: { from, to, insert }, userEvent: 'input.type' }).state;
    return { scans: idLockScanCount() - before, next };
  }

  it('a keystroke scans the note at most once (the start document is cached)', () => {
    let state = stateOf(DOC);
    const alias = DOC.indexOf('Sample alias');
    // From the end backwards, so each offset into DOC still holds.
    const edits: [number, number, string][] = [
      [DOC.length, DOC.length, 'x'], // at the end
      [DOC.indexOf('Heading body.'), DOC.indexOf('Heading body.') + 1, ''], // a deletion
      [DOC.indexOf('* Heading') + 2, DOC.indexOf('* Heading') + 9, 'Renamed'], // a heading title
      [DRAWER.length, DRAWER.length, 'x'], // right below the file drawer
      [alias, alias, 'x'], // in an editable property
    ];
    for (const [from, to, insert] of edits) {
      const { scans, next } = scansFor(state, from, to, insert);
      expect(scans).toBe(1);
      expect(next.doc.length).toBe(state.doc.length + insert.length - (to - from));
      state = next;
    }
    // A refused keystroke (in the ID value) leaves the document as it was.
    const value = state.doc.toString().indexOf('cccccccc');
    const { scans, next } = scansFor(state, value + 2, value + 2, 'x');
    expect(next.doc).toBe(state.doc);
    expect(scans).toBeLessThanOrEqual(1);
  });

  it('a boundary edit the lock trims scans the note once too (glue found before scanning)', () => {
    const body = 'Body line\n'.repeat(5_000);
    // A selection replaced across a protected line: the heading's title and
    // the start of its :PROPERTIES: line ('Old\n:PRO' becomes 'A longer title',
    // so every line below, the ID line too, moves down the document).
    const heading = `* Old\n:PROPERTIES:\n:ID: old\n:END:\n${body}`;
    // The decorations of the trimmed result, as rendered: one label and one
    // muted line, on the (shifted) ID line and nowhere else.
    const labelsOn = (state: EditorState, idLine: string) => {
      const parent = document.createElement('div');
      document.body.appendChild(parent);
      const view = new EditorView({ state, parent });
      views.push(view);
      const labels = [...view.contentDOM.querySelectorAll('.cm-org-id-lock-label')];
      const muted = [...view.contentDOM.querySelectorAll('.cm-org-id-locked')];
      expect(labels).toHaveLength(1);
      expect(muted).toHaveLength(1);
      expect(labels[0]?.closest('.cm-line')).toBe(muted[0]);
      expect(muted[0]?.textContent).toBe(`${idLine}ID locked`);
      // The label sits at the end of the ID text.
      const at = view.posAtDOM(labels[0] as Node);
      expect(state.doc.sliceString(at - idLine.length, at)).toBe(idLine);
      return at;
    };
    let r = scansFor(stateOf(heading), 2, 10, 'A longer title');
    const trimmed = `* A longer title\n:PROPERTIES:\n:ID: old\n:END:\n${body}`;
    expect(r.next.doc.toString()).toBe(trimmed);
    expect(r.scans).toBe(1);
    // The ID line really moved, and the label is at the end of it where it is now.
    const idAt = trimmed.indexOf(':ID: old');
    expect(idAt).not.toBe(heading.indexOf(':ID: old'));
    expect(labelsOn(r.next, ':ID: old')).toBe(idAt + ':ID: old'.length);
    // A property value deleted through its line break, before :END:.
    const file = `:PROPERTIES:\n:ID: abc\n:FOO: bar\n:END:\n${body}`;
    const bar = file.indexOf('bar');
    r = scansFor(stateOf(file), bar, bar + 4, '');
    expect(r.next.doc.toString()).toBe(file.slice(0, bar) + file.slice(bar + 3));
    expect(r.scans).toBe(1);
    labelsOn(r.next, ':ID: abc');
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
    // The file's ID and the heading's ID (decision 22).
    expect(labels).toHaveLength(2);
    expect((labels[1] as HTMLElement).closest('.cm-line')?.textContent).toBe(`${HID}ID locked`);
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

    // A plain replacement transaction that starts inside the locked lines still
    // loses its text (CodeMirror drops it); a real paste goes below the drawer
    // instead (decision 35, tests below).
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

  it('decision 22: heading-level IDs are locked too (value, Backspace, Enter)', () => {
    const v = makeView(DOC);
    const value = DOC.indexOf('cccccccc-0000-4000-8000-0000000002');
    const lineEnd = DOC.indexOf('\n', value);
    for (const pos of [value, value + 10, lineEnd, DOC.indexOf(HID)]) {
      type(v, pos, 'x');
      expect(text(v)).toBe(DOC);
    }
    at(v, value + 5, deleteCharBackward);
    at(v, value + 5, insertNewlineAndIndent);
    at(v, lineEnd, deleteCharBackward);
    // Its :PROPERTIES: and :END: lines too.
    const props = DOC.indexOf(':PROPERTIES:', DOC.indexOf('* Heading'));
    type(v, props + 3, 'x');
    type(v, DOC.lastIndexOf(':END:') + 2, 'x');
    expect(text(v)).toBe(DOC);
    expect(idLockRanges(DOC).map((l) => [l.kind, DOC.slice(l.from, l.to)])).toEqual([
      ['properties', ':PROPERTIES:\n'],
      ['id', `${ID}\n`],
      ['end', ':END:\n'],
      ['properties', ':PROPERTIES:\n'],
      ['id', `${HID}\n`],
      ['end', ':END:\n'],
    ]);
  });

  it('decision 22: the heading stays a heading directly above its drawer', () => {
    const heading = DOC.indexOf('* Heading');
    const props = DOC.indexOf(':PROPERTIES:', heading);
    // Allowed: the title, a deeper level, a tag; text after the drawer.
    const allowed: [number, number, string][] = [
      [heading + 2, heading + 9, 'Renamed'],
      [heading, heading, '*'],
      [props - 1, props - 1, ' :tag:'],
      [DOC.indexOf('Heading body.'), DOC.indexOf('Heading body.'), 'More. '],
    ];
    for (const [from, to, insert] of allowed) {
      const v = makeView(DOC);
      v.dispatch({ changes: { from, to, insert } });
      expect(text(v)).toBe(DOC.slice(0, from) + insert + DOC.slice(to));
    }
    // Refused: removing the stars, emptying the heading line, a line between the
    // heading and its drawer (Enter at the end of the heading), joining them.
    const refused: [number, number, string][] = [
      [heading, heading + 2, ''],
      [heading, props - 1, ''],
      [props - 1, props - 1, '\n'],
      [props - 1, props - 1, '\nBody text'],
      [props - 1, props, ''],
    ];
    for (const [from, to, insert] of refused) {
      const v = makeView(DOC);
      v.dispatch({ changes: { from, to, insert } });
      expect(text(v)).toBe(DOC);
    }
  });

  it('decision 22: a heading drawer stays with its own heading', () => {
    const drawer = `:PROPERTIES:\n${HID}\n:END:\n`;
    const two = `* A\n* B\n${drawer}Body.\n`;
    const one = `* A\n${drawer}Body.\n`;
    const after = (doc: string, changes: { from: number; to?: number; insert?: string }) => {
      const v = makeView(doc);
      v.dispatch({ changes });
      return text(v);
    };
    // Refused: the heading line removed on its own (its drawer would pass to the
    // heading above), and a heading put between a heading and its drawer.
    expect(after(two, { from: 4, to: 8 })).toBe(two);
    expect(after(one, { from: 3, insert: '\n* B' })).toBe(one);
    expect(after(one, { from: 4, insert: '* B\n' })).toBe(one);
    // Refused: the heading line joined to the line above.
    const joined = `* A x\n* B\n${drawer}`;
    expect(after(joined, { from: 3, to: 8 })).toBe(joined);
    // Allowed: lines above the heading (Enter at its start, a heading above it),
    // the line above removed, and the heading's own title, level, keyword,
    // priority, tags and planning line.
    const allowed: [string, { from: number; to?: number; insert?: string }][] = [
      [one, { from: 0, insert: '\n' }],
      [one, { from: 0, insert: '* Above\n' }],
      [two, { from: 0, to: 4 }],
      [`* A\nbody\n* B\n${drawer}`, { from: 0, to: 9 }],
      [one, { from: 2, to: 3, insert: 'Renamed' }],
      [one, { from: 0, to: 3, insert: '* C' }],
      [one, { from: 0, insert: '*' }],
      [one, { from: 2, insert: 'TODO [#A] ' }],
      [one, { from: 3, insert: ' :tag:' }],
      [one, { from: 3, insert: '\nSCHEDULED: <2026-12-16 Wed>' }],
    ];
    for (const [doc, changes] of allowed) {
      const want =
        doc.slice(0, changes.from) + (changes.insert ?? '') + doc.slice(changes.to ?? changes.from);
      expect(after(doc, changes)).toBe(want);
    }
  });

  it('decision 22: two adjacent changes (heading line, then drawer) do not release the drawer', () => {
    const doc = '* Old\n:PROPERTIES:\n:ID: old\n:END:\n';
    const v = makeView(doc);
    v.dispatch({
      changes: [
        { from: 0, to: 6, insert: '* New\n' },
        { from: 6, to: doc.length, insert: ':PROPERTIES:\n:ID: changed\n:END:\n' },
      ],
    });
    expect(text(v)).toBe('* New\n:PROPERTIES:\n:ID: old\n:END:\n');
    // The same span as one change removes the heading with its drawer (option B).
    const w = makeView(doc);
    w.dispatch({ changes: { from: 0, to: doc.length, insert: 'Gone.\n' } });
    expect(text(w)).toBe('Gone.\n');
  });

  it('decision 22: adjacent pure deletions count as the one deletion CodeMirror makes of them', () => {
    // '* Old' is 0-6, ':PROPERTIES:' 6-19, ':ID: old' 19-28, ':END:' 28-34.
    const doc = '* Old\n:PROPERTIES:\n:ID: old\n:END:\nBody.\n';
    const after = (changes: { from: number; to: number }[]) => {
      const v = makeView(doc);
      v.dispatch({ changes });
      return text(v);
    };
    // CodeMirror joins adjacent deletions into one: the heading line, then its
    // whole drawer, is option B's one deletion (the heading and its ID go; the
    // ID passes to no other heading).
    expect(
      after([
        { from: 0, to: 6 },
        { from: 6, to: 34 },
      ]),
    ).toBe('Body.\n');
    expect(after([{ from: 0, to: 34 }])).toBe('Body.\n');
    // Adjacent deletions of the heading line only, or of the heading line and
    // part of the drawer: refused, as the same single deletion is.
    for (const changes of [
      [
        { from: 0, to: 3 },
        { from: 3, to: 6 },
      ],
      [
        { from: 0, to: 6 },
        { from: 6, to: 19 },
      ],
      [
        { from: 0, to: 6 },
        { from: 6, to: 28 },
      ],
      [{ from: 0, to: 19 }],
    ]) {
      expect(after(changes)).toBe(doc);
    }
  });

  it('decision 22: a planning line may sit between the heading and its drawer', () => {
    const doc = `* TODO Task\nSCHEDULED: <2026-12-16 Wed>\n:PROPERTIES:\n${HID}\n:END:\nBody.\n`;
    const v = makeView(doc);
    expect(v.contentDOM.querySelectorAll('.cm-org-id-lock-label')).toHaveLength(1);
    const value = doc.indexOf('cccccccc');
    type(v, value + 1, 'x');
    expect(text(v)).toBe(doc);
    // The planning date stays editable.
    const date = doc.indexOf('2026-12-16');
    v.dispatch({ changes: { from: date, to: date + 10, insert: '2026-12-17' } });
    expect(text(v)).toBe(doc.replace('2026-12-16 Wed', '2026-12-17 Wed'));
  });

  it('decision 22 (option B): one change removing the heading line and its whole drawer is allowed', () => {
    const heading = DOC.indexOf('* Heading');
    const endLine = DOC.lastIndexOf(':END:');
    // The heading line through the end of :END: (and on into the body).
    for (const to of [endLine + ':END:'.length, endLine + ':END:\n'.length, DOC.length]) {
      const v = makeView(DOC);
      v.dispatch({ changes: { from: heading, to } });
      expect(text(v)).toBe(DOC.slice(0, heading) + DOC.slice(to));
    }
    // From after the stars: the drawer is not released; `* ` with no title is
    // still a heading (as for the indexer), so the drawer and its locked lines stay.
    const props = DOC.indexOf(':PROPERTIES:', heading);
    const v = makeView(DOC);
    v.dispatch({ changes: { from: heading + 2, to: DOC.length } });
    expect(text(v)).toBe(
      `${DOC.slice(0, heading + 2)}\n${DOC.slice(props, endLine + ':END:\n'.length)}`,
    );
    // From the start of the line before the heading through the heading's
    // title (not its drawer): the drawer would lose its heading: refused.
    const u = makeView(DOC);
    u.dispatch({ changes: { from: DOC.indexOf('Body line'), to: props - 1 } });
    expect(text(u)).toBe(DOC);
    // Only the drawer selected: the locked lines stay (with their heading).
    const w = makeView(DOC);
    w.dispatch({ changes: { from: props, to: endLine + ':END:\n'.length } });
    expect(text(w)).toBe(DOC);
    // Select all and delete: heading sections go, the file drawer stays.
    const s = makeView(DOC);
    selectAll(s);
    deleteCharBackward(s);
    expect(text(s)).toBe(`:PROPERTIES:\n${ID}\n:END:\n`);
  });

  it('decision 22: an empty heading :ID: locks nothing until it has a value; remote text bypasses', () => {
    const empty = DOC.replace(HID, ':ID:');
    const v = makeView(empty);
    expect(v.contentDOM.querySelectorAll('.cm-org-id-lock-label')).toHaveLength(1);
    const idEnd = empty.lastIndexOf(':ID:') + 4;
    type(v, idEnd, ' new-heading-id');
    expect(text(v)).toBe(empty.slice(0, idEnd) + ' new-heading-id' + empty.slice(idEnd));
    expect(v.contentDOM.querySelectorAll('.cm-org-id-lock-label')).toHaveLength(2);
    type(v, idEnd + 2, 'x');
    expect(text(v)).toBe(empty.slice(0, idEnd) + ' new-heading-id' + empty.slice(idEnd));
    // A heading with its ID drawer pasted in is fine (and then locked).
    const w = makeView(DOC);
    const body = DOC.indexOf('Heading body.');
    const section = `* Pasted\n:PROPERTIES:\n:ID: pasted-id\n:END:\n`;
    paste(w, body, body, section);
    expect(text(w)).toBe(DOC.slice(0, body) + section + DOC.slice(body));
    expect(idLockRanges(text(w)).filter((l) => l.kind === 'id')).toHaveLength(3);
    // Server text folded in may change a heading ID.
    const r = makeView(DOC);
    const value = DOC.indexOf('cccccccc-0000-4000-8000-0000000002');
    r.dispatch({
      changes: { from: value, to: value + 8, insert: 'dddddddd' },
      annotations: REMOTE.of(true),
    });
    expect(text(r)).toBe(
      DOC.replace('cccccccc-0000-4000-8000-0000000002', 'dddddddd-0000-4000-8000-0000000002'),
    );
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
    // The label follows the new text (file and heading ID).
    expect(v.contentDOM.querySelectorAll('.cm-org-id-lock-label')).toHaveLength(2);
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
    for (const [doc, ids] of [
      [DOC.replace(/\n/gu, '\r'), 2],
      [`:PROPERTIES:\r\n${ID}\r${ALIASES}\n:END:\r#+title: T\r\nBody.\rMore.\n`, 1],
    ] as const) {
      const v = makeView(doc);
      expect(v.contentDOM.querySelectorAll('.cm-org-id-lock-label')).toHaveLength(ids);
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
    expect(v.contentDOM.querySelectorAll('.cm-org-id-lock-label')).toHaveLength(2);
    // The heading's ID line keeps its \r too.
    const hValue = crlf.indexOf('cccccccc-0000-4000-8000-0000000002');
    type(v, crlf.indexOf('\r\n', hValue), 'x');
    type(v, hValue + 2, 'x');
    expect(text(v)).toBe(crlf);
    selectAll(v);
    deleteCharBackward(v);
    expect(text(v)).toBe(`:PROPERTIES:\r\n${ID}\r\n:END:\r\n`);
  });
});

/** A paste as the browser delivers it: a `paste` event with clipboard text. */
function nativePaste(v: EditorView, from: number, to: number, clip: string): void {
  v.dispatch({ selection: { anchor: from, head: to } });
  const e = new Event('paste', { bubbles: true, cancelable: true });
  Object.defineProperty(e, 'clipboardData', {
    value: { getData: (type: string) => (type === 'text/plain' ? clip : '') },
  });
  v.contentDOM.dispatchEvent(e);
}

describe('decision 35: select all then paste goes below the file drawer', () => {
  it('select all then paste keeps the locked lines and puts the text below them', () => {
    const v = makeView(DOC);
    nativePaste(v, 0, DOC.length, 'Pasted line one.\nPasted line two.\n');
    expect(text(v)).toBe(`:PROPERTIES:\n${ID}\n:END:\nPasted line one.\nPasted line two.\n`);
    // The cursor is at the end of the pasted text.
    expect(v.state.selection.main.head).toBe(text(v).length);
  });

  it('a drawer that ends the file gets a line break before the pasted text', () => {
    const doc = `:PROPERTIES:\n${ID}\n:END:`;
    const v = makeView(doc);
    nativePaste(v, 0, doc.length, 'Text');
    expect(text(v)).toBe(`${doc}\nText`);
    // CRLF drawer: the break is the drawer's own.
    const crlf = `:PROPERTIES:\r\n${ID}\r\n:END:`;
    const w = makeView(crlf);
    nativePaste(w, 0, crlf.length, 'Text');
    expect(text(w)).toBe(`${crlf}\r\nText`);
  });

  it('with comment lines above the drawer and a CRLF file', () => {
    const doc = `# A comment\r\n${DOC.replace(/\n/gu, '\r\n')}`;
    const v = makeView(doc);
    nativePaste(v, 0, doc.length, 'P');
    expect(text(v)).toBe(`:PROPERTIES:\r\n${ID}\r\n:END:\r\nP`);
  });

  it('a selection ending at the last character of :END: (its break not selected), LF and CRLF', () => {
    for (const nl of ['\n', '\r\n']) {
      const doc = [':PROPERTIES:', ':A: foo', ':ID: f', ':END:', 'old'].join(nl);
      const endText = doc.indexOf(':END:') + ':END:'.length;
      // Up to the end of the :END: text, and (CRLF) between its \r and \n.
      for (const to of nl === '\n' ? [endText] : [endText, endText + 1]) {
        const v = makeView(doc);
        nativePaste(v, 0, to, 'P');
        // The selected property goes, the clipboard text lands below the drawer
        // on its own line, the body line stays.
        expect(text(v)).toBe([':PROPERTIES:', ':ID: f', ':END:', 'P', 'old'].join(nl));
        expect(v.state.selection.main.head).toBe(text(v).indexOf(`${nl}P${nl}`) + nl.length + 1);
      }
    }
  });

  it('other pastes are the ordinary paste', () => {
    // Inside the body: CodeMirror's own paste (not taken over).
    const body = DOC.indexOf('Body line');
    expect(pasteBelowDrawer(makeView(DOC).state, 'x')).toBeNull();
    const v = makeView(DOC);
    nativePaste(v, body, body + 4, 'Text');
    expect(text(v)).toBe(DOC.slice(0, body) + 'Text' + DOC.slice(body + 4));
    // A selection that ends inside the drawer (before :END:): unchanged rule.
    const w = makeView(DOC);
    w.dispatch({ selection: { anchor: 0, head: DOC.indexOf(':END:') } });
    expect(pasteBelowDrawer(w.state, 'x')).toBeNull();
    // No file drawer: ordinary paste.
    const plain = '#+title: Plain\nBody.\n';
    const p = makeView(plain);
    p.dispatch({ selection: { anchor: 0, head: plain.length } });
    expect(pasteBelowDrawer(p.state, 'x')).toBeNull();
  });
});
