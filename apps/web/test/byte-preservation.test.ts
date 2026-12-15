/** @vitest-environment jsdom */
/**
 * Task 6.5 (AC17): the editor never rewrites bytes it was not asked to
 * change. Every `.org` file under `fixtures/` is found at run time (so a new
 * fixture is covered without touching this test), opened in the real editor
 * with the app's full extension set, edited on one line, and compared with
 * the original: only that line may differ. Each file is also tried with CRLF,
 * mixed line endings, no final newline and trailing whitespace. A second case
 * saves one edited line of every indexed fixture through the real API and
 * compares the committed blob.
 */
import { execFileSync } from 'node:child_process';
import { readdirSync, readFileSync } from 'node:fs';
import { join, relative } from 'node:path';
import { cursorLineEnd, deleteCharBackward, deleteCharForward, undo } from '@codemirror/commands';
import { EditorView } from '@codemirror/view';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { fileIdLockRanges } from '../src/editor/id-lock';
import { editorExtensions } from '../src/editor/setup';
import { EditorState } from '@codemirror/state';
import { EDGE_NOTES, READ_VIEW, startFixtureApi, type FixtureApi } from './fixture-api';

const FIXTURES = join(import.meta.dirname, '..', '..', '..', 'fixtures');
const TYPED = 'Z';

/** Every `.org` file under `dir`, dot-files and dot-directories included. */
function orgFiles(dir: string): string[] {
  const out: string[] = [];
  for (const e of readdirSync(dir, { withFileTypes: true })) {
    const p = join(dir, e.name);
    if (e.isDirectory()) out.push(...orgFiles(p));
    else if (e.isFile() && e.name.endsWith('.org')) out.push(p);
  }
  return out.sort();
}

const FILES = orgFiles(FIXTURES);

/** Lines split on `\n` only, so a `\r` stays at the end of its line. */
const lines = (s: string) => s.split('\n');

interface Variant {
  name: string;
  make: (s: string) => string;
}
const toLf = (s: string) => s.replace(/\r\n/g, '\n');
const VARIANTS: Variant[] = [
  { name: 'as stored', make: (s) => s },
  { name: 'CRLF', make: (s) => toLf(s).replace(/\n/g, '\r\n') },
  {
    name: 'mixed CRLF and LF',
    make: (s) =>
      lines(toLf(s))
        .map((l, i, all) => (i < all.length - 1 && i % 2 === 0 ? `${l}\r` : l))
        .join('\n'),
  },
  { name: 'no final newline', make: (s) => s.replace(/(\r?\n)+$/, '') },
  {
    name: 'trailing whitespace',
    make: (s) =>
      lines(s)
        .map((l) => {
          const cr = l.endsWith('\r');
          const body = cr ? l.slice(0, -1) : l;
          return body.trim() === '' ? l : `${body}  \t${cr ? '\r' : ''}`;
        })
        .join('\n'),
  },
];

/**
 * The first non-blank line outside the file-level property drawer (the ID
 * lock guards its lines, and a partial edit there that would break the drawer
 * is refused by design), as a line index, and the
 * offset to type at: the end of its text, before any `\r`.
 */
function target(text: string): { index: number; pos: number } | null {
  const locked = fileIdLockRanges(text);
  const drawer =
    locked.length > 0
      ? { from: Math.min(...locked.map((r) => r.from)), to: Math.max(...locked.map((r) => r.to)) }
      : null;
  let from = 0;
  const ls = lines(text);
  for (let i = 0; i < ls.length; i++) {
    const l = ls[i]!;
    const body = l.endsWith('\r') ? l.slice(0, -1) : l;
    const end = from + body.length;
    const inLock = drawer !== null && from >= drawer.from && from < drawer.to;
    if (body.trim() !== '' && !inLock) return { index: i, pos: end };
    from += l.length + 1;
  }
  return null;
}

/** Opens `text` in a real EditorView, types one character at `pos`, returns the document. */
function typeAt(text: string, pos: number): string {
  const parent = document.createElement('div');
  document.body.appendChild(parent);
  const view = new EditorView({
    parent,
    state: EditorState.create({ doc: text, extensions: editorExtensions() }),
  });
  try {
    expect(view.state.doc.toString()).toBe(text);
    view.dispatch({
      changes: { from: pos, insert: TYPED },
      selection: { anchor: pos + 1 },
      userEvent: 'input.type',
    });
    return view.state.doc.toString();
  } finally {
    view.destroy();
    parent.remove();
  }
}

/** Runs `steps` in a real EditorView on `text` with the cursor at `cursor`. */
function withView<T>(text: string, cursor: number, steps: (view: EditorView) => T): T {
  const parent = document.createElement('div');
  document.body.appendChild(parent);
  const view = new EditorView({
    parent,
    state: EditorState.create({
      doc: text,
      selection: { anchor: cursor },
      extensions: editorExtensions(),
    }),
  });
  try {
    return steps(view);
  } finally {
    view.destroy();
    parent.remove();
  }
}

const docOf = (view: EditorView) => view.state.doc.toString();

/**
 * Real commands on the target line: End then typing, Backspace, Delete at
 * the line end (a join), paste over the line, and undo after each.
 */
function expectCommandsKeepBytes(text: string, t: { index: number; pos: number }) {
  const lineStart = lines(text)
    .slice(0, t.index)
    .reduce((n, l) => n + l.length + 1, 0);
  const typed = `${text.slice(0, t.pos)}${TYPED}${text.slice(t.pos)}`;
  withView(text, lineStart, (view) => {
    cursorLineEnd(view);
    view.dispatch(view.state.replaceSelection(TYPED), { userEvent: 'input.type' });
    expect(docOf(view)).toBe(typed);
    undo(view);
    expect(docOf(view)).toBe(text);
  });
  // Backspace at the line end removes text before the cursor only.
  withView(text, lineStart, (view) => {
    cursorLineEnd(view);
    deleteCharBackward(view);
    const doc = docOf(view);
    const tail = text.slice(t.pos);
    expect(doc.length).toBeLessThan(text.length);
    expect(doc.endsWith(tail)).toBe(true);
    expect(text.startsWith(doc.slice(0, doc.length - tail.length))).toBe(true);
    undo(view);
    expect(docOf(view)).toBe(text);
  });
  const ending = /^(\r\n|\n|\r)/.exec(text.slice(t.pos))?.[1];
  if (ending) {
    // A join that would glue the next line, a locked :PROPERTIES: line, to
    // this one is refused by the ID lock.
    const next = t.pos + ending.length;
    const joined = fileIdLockRanges(text).some((l) => l.from === next)
      ? text
      : text.slice(0, t.pos) + text.slice(next);
    withView(text, lineStart, (view) => {
      cursorLineEnd(view);
      deleteCharForward(view);
      expect(docOf(view)).toBe(joined);
      undo(view);
      expect(docOf(view)).toBe(text);
    });
  }
  // Paste over the line up to the editor's line end (after any \r): the ending
  // stays. A comment line keeps a leading drawer file-level.
  withView(text, lineStart, (view) => {
    const lineEnd = view.state.doc.lineAt(lineStart).to;
    view.dispatch({ selection: { anchor: lineStart, head: lineEnd } });
    view.dispatch(view.state.replaceSelection('# P'), { userEvent: 'input.paste' });
    expect(docOf(view)).toBe(`${text.slice(0, lineStart)}# P${text.slice(t.pos)}`);
    undo(view);
    expect(docOf(view)).toBe(text);
  });
}

function expectOnlyLineChanged(original: string, edited: string, index: number) {
  const a = lines(original);
  const b = lines(edited);
  expect(b.length).toBe(a.length);
  for (let i = 0; i < a.length; i++) {
    if (i === index) continue;
    expect(b[i], `line ${i + 1}`).toBe(a[i]);
  }
  const line = a[index]!;
  const want = line.endsWith('\r') ? `${line.slice(0, -1)}${TYPED}\r` : `${line}${TYPED}`;
  expect(b[index]).toBe(want);
  // Byte level: everything before and after the typed character is identical.
  const ob = Buffer.from(original, 'utf8');
  const eb = Buffer.from(edited, 'utf8');
  expect(eb.length).toBe(ob.length + Buffer.byteLength(TYPED));
}

describe('byte preservation (6.5)', () => {
  it('found at least 26 fixtures', () => {
    expect(FILES.length).toBeGreaterThanOrEqual(26);
  });

  for (const file of FILES) {
    const name = relative(FIXTURES, file).replace(/\\/g, '/');
    for (const v of VARIANTS) {
      it(`${name} (${v.name}): only the edited line differs`, () => {
        const raw = readFileSync(file);
        const stored = raw.toString('utf8');
        // The fixture decodes and re-encodes losslessly, so string equality is byte equality.
        expect(Buffer.from(stored, 'utf8').equals(raw)).toBe(true);
        const text = v.make(stored);
        const t = target(text);
        if (!t) {
          // A file with nothing editable outside the lock (none today) still must open unchanged.
          expect(typeAt(text, 0).slice(TYPED.length)).toBe(text);
          return;
        }
        const edited = typeAt(text, t.pos);
        expectOnlyLineChanged(text, edited, t.index);
        expect(edited.slice(0, t.pos)).toBe(text.slice(0, t.pos));
        expect(edited.slice(t.pos + TYPED.length)).toBe(text.slice(t.pos));
      });

      it(`${name} (${v.name}): End, typing, Backspace, Delete, paste and undo keep every other byte`, () => {
        const text = v.make(readFileSync(file, 'utf8'));
        const t = target(text);
        if (t) expectCommandsKeepBytes(text, t);
      });
    }
  }
});

describe('byte preservation end to end through the API (6.5)', () => {
  const apis: FixtureApi[] = [];
  beforeAll(async () => {
    apis.push(await startFixtureApi(EDGE_NOTES), await startFixtureApi(READ_VIEW));
  });
  afterAll(async () => {
    for (const a of apis) await a.close();
  });

  it('end to end through the API: the committed blob differs only on the edited line', async () => {
    let saved = 0;
    for (const fx of apis) {
      const index = await fx.api.getIndex();
      for (const node of index.nodes.filter((n) => n.level === 0)) {
        const note = await fx.api.getNote(node.id);
        const t = target(note.text);
        if (!t) continue;
        const edited = typeAt(note.text, t.pos);
        expectOnlyLineChanged(note.text, edited, t.index);
        const res = await fx.app.inject({
          method: 'POST',
          url: `/api/notes/${encodeURIComponent(node.id)}/save`,
          payload: { text: edited, baseRev: note.rev, device: 'Browser' },
        });
        expect(res.statusCode, node.file).toBe(200);
        const blob = execFileSync('git', ['-C', fx.remote.bare, 'show', `main:${node.file}`]);
        expect(blob.equals(Buffer.from(edited, 'utf8')), node.file).toBe(true);
        saved++;
      }
    }
    expect(saved).toBeGreaterThanOrEqual(15);
  });
});
