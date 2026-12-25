/** @vitest-environment jsdom */
/**
 * Task 6.5 (AC17): the editor never rewrites bytes it was not asked to
 * change. Every `.org` file under `fixtures/` is found at run time (so a new
 * fixture is covered without touching this test), opened in the real editor
 * with the app's full extension set, edited on one line, and compared with
 * the original: only that line may differ. Each file is also tried with CRLF,
 * mixed line endings, no final newline and trailing whitespace, and edited
 * with real commands (End, typing, Backspace, Delete, paste, undo). The API
 * case seeds each fixture set as stored, as CRLF and with mixed endings (one
 * remote each), checks that the exact set of file nodes is served, that GET
 * returns the source bytes, and that saving one typed character commits the
 * source with that character spliced in. Batch 7: a link inserted from the
 * picker (at the cursor, and replacing a typed `[[` and query) changes only
 * the bytes of the link. Review decisions 4–7: a link replacing a selection
 * (decision 54) changes only the selected bytes, and select all then paste
 * (decision 35) leaves exactly the file drawer's locked lines, byte for byte,
 * with the pasted text below them. Batch 8: creating a note (each template)
 * adds exactly one file and leaves every other file byte-identical; creating
 * from a missing `roam:` link changes only that link's bytes in its note.
 * Batch 9: a journal write for a day with no file adds exactly that file;
 * a topic appended to a day, and a subtopic added under one of its topics, change
 * only the added bytes of that day (in its own line breaks) and no other file;
 * a heading edited in place on Today (the note save with one section spliced
 * in) changes only that section's bytes. Batch 10: every conflict resolution
 * path, as stored, CRLF and mixed: Keep mine commits mine byte for byte; Keep
 * other side commits nothing and its Undo returns the exact bytes of mine;
 * Merge by hand commits exactly the text left once the marker lines are gone.
 * Batch 12: a link to a MOC changes
 * only the note's parent and filetags lines and the MOC's entry (or appended
 * heading), at bytes computed here, and every other blob stays the same; Undo
 * restores the whole tree, for the fixture set as stored, CRLF and mixed. Q155:
 * repairing a missing MOC entry changes only that entry in the MOC.
 * Batch 11: replayed queue entries (as the queue sends them), as stored, CRLF
 * and mixed: a topic and a subtopic change only their added bytes, a replay
 * seen before (already applied) changes nothing, a day file Emacs created
 * meanwhile keeps its bytes with the entry after them, and an entry whose
 * topic is gone adds only the fallback topic at the end.
 */
import { execFileSync } from 'node:child_process';
import { cpSync, mkdtempSync, readdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { basename, join, relative } from 'node:path';
import { cursorLineEnd, deleteCharBackward, deleteCharForward, undo } from '@codemirror/commands';
import { EditorView } from '@codemirror/view';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import {
  headingSections,
  journalHeadings,
  linkDisplayFormat,
  newJournalText,
  orgIdLink,
  sectionText,
  spliceSection,
} from '@org-roam-pocket/org';
import { fileIdLockRanges, idLockRanges } from '../src/editor/id-lock';
import { insertLink } from '../src/editor/link-insert';
import { editorExtensions } from '../src/editor/setup';
import { EditorState } from '@codemirror/state';
import {
  EDGE_NOTES,
  MOC_LINK,
  MOC_LINK_ROOT,
  READ_VIEW,
  startFixtureApi,
  type FixtureApi,
} from './fixture-api';
import { cleanup, fireEvent, screen } from '@testing-library/react';
import {
  deleteDraft,
  readDraft,
  restoreSetAside,
  unhideDraft,
  writeDraft,
  type Draft,
} from '../src/editor/drafts';
import { ConflictScreen, type KeptTheirs } from '../src/sync/ConflictScreen';
import { linesOf, markerText } from '../src/sync/conflict-text';
import { renderWithQuery } from '../src/test-utils';
import { requestOf, type QueueEntry } from '../src/offline/queue';
import { createElement } from 'react';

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
    const inLock =
      (drawer !== null && from >= drawer.from && from < drawer.to) ||
      // A heading drawer's locked lines (decision 22).
      idLockRanges(text).some((r) => from >= r.from && from < r.to);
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

/**
 * `old` with `lines` appended as the journal appends them (a blank line on each
 * side), computed here rather than by the code under test.
 */
function appended(old: string, eol: string, ...lines: string[]): string {
  const head = old === '' || old.endsWith('\n') ? old : old + eol;
  const blank = head === '' || /(^|\n)[ \t]*\r?\n$/.test(head);
  return `${head}${blank ? '' : eol}${lines.join(eol)}${eol}${eol}`;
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

      it(`${name} (${v.name}): a picked link (task 7.2), by cursor and by \`[[\`, changes only that line`, () => {
        const text = v.make(readFileSync(file, 'utf8'));
        const t = target(text);
        if (!t) return;
        const link = '[[id:2026-12-09][December, 09 2026 (Wed)]]';
        const want = text.slice(0, t.pos) + link + text.slice(t.pos);
        // At the cursor.
        withView(text, t.pos, (view) => {
          expect(
            insertLink(view, { id: '2026-12-09', description: 'December, 09 2026 (Wed)' }),
          ).toBe(true);
          expect(docOf(view)).toBe(want);
        });
        // Replacing a typed \`[[\` and query.
        const typed = text.slice(0, t.pos) + '[[dec' + text.slice(t.pos);
        withView(typed, t.pos + 5, (view) => {
          const trigger = { from: t.pos, to: t.pos + 5 };
          insertLink(view, { id: '2026-12-09', description: 'December, 09 2026 (Wed)' }, trigger);
          expect(docOf(view)).toBe(want);
        });
      });

      it(`${name} (${v.name}): a link replacing a selection (decision 54) changes only the selected bytes`, () => {
        const text = v.make(readFileSync(file, 'utf8'));
        const t = target(text);
        if (!t) return;
        // The last word of the target line, selected.
        const lineStart = text.lastIndexOf('\n', t.pos - 1) + 1;
        const body = text.slice(lineStart, t.pos).trimEnd();
        const from = lineStart + body.search(/\S+$/u);
        const to = lineStart + body.length;
        const selected = text.slice(from, to);
        const link = orgIdLink({ id: '2026-12-09', description: linkDisplayFormat(selected) });
        withView(text, from, (view) => {
          view.dispatch({ selection: { anchor: from, head: to } });
          expect(
            insertLink(view, { id: '2026-12-09', description: 'December, 09 2026 (Wed)' }),
          ).toBe(true);
          expect(docOf(view)).toBe(text.slice(0, from) + link + text.slice(to));
        });
      });

      it(`${name} (${v.name}): select all then paste (decision 35) keeps the locked lines byte for byte, text below`, () => {
        const text = v.make(readFileSync(file, 'utf8'));
        const pasted = 'Pasted text.\nSecond line.';
        const locked = fileIdLockRanges(text);
        withView(text, 0, (view) => {
          view.dispatch({ selection: { anchor: 0, head: text.length } });
          const e = new Event('paste', { bubbles: true, cancelable: true });
          Object.defineProperty(e, 'clipboardData', {
            value: { getData: (type: string) => (type === 'text/plain' ? pasted : '') },
          });
          view.contentDOM.dispatchEvent(e);
          if (locked.length === 0) {
            // No file drawer: the ordinary paste replaces everything.
            expect(docOf(view)).toBe(pasted);
            return;
          }
          const kept = locked.map((r) => text.slice(r.from, r.to)).join('');
          const brk =
            /(\r\n|\r|\n)$/u.exec(text.slice(locked[0]!.from, locked[0]!.to))?.[1] ?? '\n';
          const sep = /[\r\n]$/u.test(kept) ? '' : brk;
          expect(docOf(view)).toBe(kept + sep + pasted);
        });
      });

      it(`${name} (${v.name}): End, typing, Backspace, Delete, paste and undo keep every other byte`, () => {
        const text = v.make(readFileSync(file, 'utf8'));
        const t = target(text);
        if (t) expectCommandsKeepBytes(text, t);
      });
    }
  }
});

/**
 * Every fixture file the API serves as a file node, by fixture set: the API
 * case below must save each of them (no silent skips). A fixture added with a
 * file-level ID must be listed here.
 */
const SAVEABLE: Record<string, readonly string[]> = {
  'edge-notes': [
    'aliases.org',
    'constructs/blocks.org',
    'constructs/drawers.org',
    'constructs/file-links.org',
    'constructs/headings.org',
    'journal/2026-12-13.org',
    'literature/sample_novel.org',
    'maps/sample_topic.org',
    'parent.org',
    'people/sample_person.org',
    'permanent/sample_idea.org',
    'permanent/tagged_map.org',
    'sub/notitle.org',
  ],
  'read-view': [
    'journal/2026-12-10.org',
    'journal/2026-12-12.org',
    'literature/garden_book.org',
    'maps/garden_sample.org',
    'people/pat_sample.org',
    'permanent/compost_basics.org',
    'permanent/raised_beds.org',
    'permanent/seed_starting.org',
  ],
};

/** The API variants: each is seeded into its own remote, so IDs never repeat within one. */
const API_VARIANTS = VARIANTS.filter((v) =>
  ['as stored', 'CRLF', 'mixed CRLF and LF'].includes(v.name),
);

/** A copy of fixture set `dir` with every `.org` file rewritten by `make`, in a temp directory. */
function variantCopy(dir: string, make: (s: string) => string): { dir: string; cleanup(): void } {
  const root = mkdtempSync(join(tmpdir(), 'orp-bytes-'));
  const out = join(root, basename(dir));
  cpSync(dir, out, { recursive: true });
  for (const file of orgFiles(out)) writeFileSync(file, make(readFileSync(file, 'utf8')));
  return { dir: out, cleanup: () => rmSync(root, { recursive: true, force: true }) };
}

describe('byte preservation end to end through the API (6.5)', () => {
  const runs: { set: string; variant: string; source: string; fx: FixtureApi }[] = [];
  const cleanups: (() => void)[] = [];
  beforeAll(async () => {
    for (const set of [EDGE_NOTES, READ_VIEW]) {
      for (const v of API_VARIANTS) {
        const copy = variantCopy(set, v.make);
        cleanups.push(copy.cleanup);
        const fx = await startFixtureApi(copy.dir);
        runs.push({ set: basename(set), variant: v.name, source: copy.dir, fx });
      }
    }
  }, 120_000);
  afterAll(async () => {
    for (const r of runs) await r.fx.close();
    for (const c of cleanups) c();
  });

  // One test per remote (fixture set × variant): each saves every file node of
  // its own remote with a real git commit and push, so the time limit covers
  // one remote's saves, not all six (one test for all ran past its limit in
  // full parallel runs on Windows).
  const CASES = [EDGE_NOTES, READ_VIEW].flatMap((dir) =>
    API_VARIANTS.map((v) => ({ set: basename(dir), variant: v.name })),
  );
  it.for(CASES)(
    'every file node of $set ($variant): GET returns the source bytes, and the committed blob is the source with one character spliced in',
    { timeout: 120_000 },
    async (c) => {
      expect(runs).toHaveLength(CASES.length);
      const run = runs.find((r) => r.set === c.set && r.variant === c.variant);
      expect(run, `${c.set} (${c.variant})`).toBeDefined();
      if (!run) return;
      {
        const { set, variant, source, fx } = run;
        const index = await fx.api.getIndex();
        const nodes = index.nodes.filter((n) => n.level === 0);
        const where = `${set} (${variant})`;
        expect(nodes.map((n) => n.file).sort(), where).toEqual(SAVEABLE[set]);
        for (const node of nodes) {
          const at = `${where} ${node.file}`;
          const src = readFileSync(join(source, ...node.file.split('/')));
          const note = await fx.api.getNote(node.id);
          // GET serves the file's exact bytes (no newline, CR or whitespace changes).
          expect(Buffer.from(note.text, 'utf8').equals(src), at).toBe(true);
          const text = src.toString('utf8');
          const t = target(text);
          expect(t, at).not.toBeNull();
          if (!t) continue;
          // The expected file, spliced independently of the editor.
          const want = Buffer.concat([
            src.subarray(0, Buffer.byteLength(text.slice(0, t.pos), 'utf8')),
            Buffer.from(TYPED, 'utf8'),
            src.subarray(Buffer.byteLength(text.slice(0, t.pos), 'utf8')),
          ]);
          const edited = typeAt(note.text, t.pos);
          expect(Buffer.from(edited, 'utf8').equals(want), at).toBe(true);
          const res = await fx.app.inject({
            method: 'POST',
            url: `/api/notes/${encodeURIComponent(node.id)}/save`,
            payload: { text: edited, baseRev: note.rev, device: 'Browser' },
          });
          expect(res.statusCode, at).toBe(200);
          const blob = execFileSync('git', ['-C', fx.remote.bare, 'show', `main:${node.file}`]);
          expect(blob.equals(want), at).toBe(true);
        }
      }
    },
  );
});

/** `path → blob id` of every file on the remote's main branch. */
function treeOf(bare: string): Map<string, string> {
  const out = execFileSync('git', ['-C', bare, 'ls-tree', '-r', '-z', 'main'], {
    encoding: 'utf8',
  });
  const m = new Map<string, string>();
  for (const entry of out.split('\0').filter(Boolean)) {
    const [meta = '', path = ''] = entry.split('\t');
    m.set(path, meta.split(' ')[2] ?? '');
  }
  return m;
}

describe('byte preservation through note creation (batch 8)', () => {
  const runs: { set: string; variant: string; source: string; fx: FixtureApi }[] = [];
  const cleanups: (() => void)[] = [];
  beforeAll(async () => {
    for (const set of [EDGE_NOTES, READ_VIEW]) {
      for (const v of API_VARIANTS) {
        const copy = variantCopy(set, v.make);
        cleanups.push(copy.cleanup);
        const fx = await startFixtureApi(copy.dir);
        runs.push({ set: basename(set), variant: v.name, source: copy.dir, fx });
      }
    }
  }, 120_000);
  afterAll(async () => {
    for (const r of runs) await r.fx.close();
    for (const c of cleanups) c();
  });

  const CASES = [EDGE_NOTES, READ_VIEW].flatMap((dir) =>
    API_VARIANTS.map((v) => ({ set: basename(dir), variant: v.name })),
  );
  it.for(CASES)(
    '$set ($variant): each template adds one file and every other file stays byte-identical; a roam link rewrite changes only that link',
    { timeout: 120_000 },
    async (c) => {
      const run = runs.find((r) => r.set === c.set && r.variant === c.variant);
      expect(run).toBeDefined();
      if (!run) return;
      const { fx, set, variant } = run;
      const where = `${set} (${variant})`;
      const post = (payload: Record<string, unknown>) =>
        fx.app.inject({
          method: 'POST',
          url: '/api/notes',
          payload: { now: '2026-12-15T09:30', device: 'Browser', ...payload },
        });
      for (const kind of ['note', 'literature', 'moc', 'person'] as const) {
        const before = treeOf(fx.remote.bare);
        const res = await post({ kind, title: `Byte Check ${kind}` });
        expect(res.statusCode, `${where} ${kind}`).toBe(201);
        const after = treeOf(fx.remote.bare);
        const added = [...after.keys()].filter((p) => !before.has(p));
        expect(added, `${where} ${kind}`).toEqual([res.json().path]);
        for (const [path, blob] of before) expect(after.get(path), `${where} ${path}`).toBe(blob);
      }
      const blobOf = (file: string) =>
        execFileSync('git', ['-C', fx.remote.bare, 'show', `main:${file}`]).toString('utf8');
      /**
       * Creates the note for site `ordinal` of `file` and checks the source
       * became `want(id)` (computed by the caller, not by the production
       * locator), one file was added and every other blob is unchanged.
       */
      const rewrite = async (
        file: string,
        kind: 'note' | 'literature',
        title: string,
        ordinal: number,
        raw: string,
        want: (id: string) => string,
      ) => {
        const at = `${where} ${file} #${ordinal}`;
        const node = (await fx.api.getIndex()).nodes.find((n) => n.level === 0 && n.file === file);
        expect(node, at).toBeDefined();
        const note = await fx.api.getNote(node!.id);
        const before = treeOf(fx.remote.bare);
        const res = await post({
          kind,
          title,
          roam: { sourceId: node!.id, baseRev: note.rev, ordinal, raw },
        });
        expect(res.statusCode, `${at}: ${res.body}`).toBe(201);
        const { id, path } = res.json();
        expect(blobOf(file), at).toBe(want(id));
        const after = treeOf(fx.remote.bare);
        for (const [pth, blob] of before) {
          if (pth !== file) expect(after.get(pth), `${at} ${pth}`).toBe(blob);
        }
        expect(
          [...after.keys()].filter((pth) => !before.has(pth)),
          at,
        ).toEqual([path]);
      };
      /** `text` with its one occurrence of `from` replaced (asserts it is there once). */
      const once = (text: string, from: string, to: string) => {
        expect(text.split(from).length - 1, from).toBe(1);
        return text.replace(from, () => to);
      };

      // Pinned roam links of the fixtures: ordinal, link text and a unique context.
      const PINNED: Record<string, [string, number, string, string, string, string][]> = {
        'edge-notes': [
          [
            'aliases.org',
            0,
            '[[roam:Some Roam Title]]',
            'Some Roam Title',
            '- list [[roam:Some Roam Title]]',
            '- list [[id:%][Some Roam Title]]',
          ],
        ],
        'read-view': [
          [
            'people/pat_sample.org',
            0,
            '[[roam:Soil Test Kit][soil test kit]]',
            'Soil Test Kit',
            'Lend the [[roam:Soil Test Kit][soil test kit]]',
            'Lend the [[id:%][soil test kit]]',
          ],
          // A later link of the file first, then the first one.
          [
            'permanent/compost_basics.org',
            1,
            '[[roam:Worm Bin]]',
            'Worm Bin',
            'Missing link to [[roam:Worm Bin]] and',
            'Missing link to [[id:%][Worm Bin]] and',
          ],
          [
            'permanent/compost_basics.org',
            0,
            '[[roam:Leaf Mould][leaf mould]]',
            'Leaf Mould',
            '[[roam:Leaf Mould][leaf mould]] for the',
            '[[id:%][leaf mould]] for the',
          ],
        ],
      };
      const pinned = PINNED[set] ?? [];
      expect(pinned.length, where).toBeGreaterThan(0);
      for (const [file, ordinal, raw, title, context, replaced] of pinned) {
        const src = blobOf(file);
        await rewrite(file, 'note', title, ordinal, raw, (id) =>
          once(src, context, replaced.replace('%', id)),
        );
      }

      // The same link twice in one paragraph of a fresh source, in this variant's line endings:
      // the later occurrence, then (source restored) the first one.
      const make = API_VARIANTS.find((v) => v.name === variant)!.make;
      const TWICE = make(
        [
          ':PROPERTIES:',
          ':ID:       twice-source-1',
          ':END:',
          '#+title: Twice Source',
          '',
          // Both in one paragraph, so the locator must tell them apart.
          'First [[roam:Twice Target]] here and',
          'second [[roam:Twice Target]] there.',
          '',
        ].join('\n'),
      );
      const LINK = '[[roam:Twice Target]]';
      const first = TWICE.indexOf(LINK);
      const second = TWICE.indexOf(LINK, first + LINK.length);
      expect(first, where).toBeGreaterThan(0);
      expect(second, where).toBeGreaterThan(first);
      const splice = (at: number, id: string) =>
        TWICE.slice(0, at) + `[[id:${id}][Twice Target]]` + TWICE.slice(at + LINK.length);
      const fresh = async () => {
        await fx.remote.emacs.commit('permanent/twice_source.org', TWICE);
        const synced = await fx.app.inject({ method: 'POST', url: '/api/sync' });
        expect(synced.statusCode, where).toBe(200);
      };
      await fresh();
      await rewrite('permanent/twice_source.org', 'note', 'Twice Target', 1, LINK, (id) =>
        splice(second, id),
      );
      await fresh();
      await rewrite('permanent/twice_source.org', 'literature', 'Twice Target', 0, LINK, (id) =>
        splice(first, id),
      );
    },
  );
});

describe('byte preservation through journal writes (batch 9)', () => {
  const runs: { set: string; variant: string; fx: FixtureApi }[] = [];
  const cleanups: (() => void)[] = [];
  beforeAll(async () => {
    for (const set of [EDGE_NOTES, READ_VIEW]) {
      for (const v of API_VARIANTS) {
        const copy = variantCopy(set, v.make);
        cleanups.push(copy.cleanup);
        const fx = await startFixtureApi(copy.dir);
        runs.push({ set: basename(set), variant: v.name, fx });
      }
    }
  }, 120_000);
  afterAll(async () => {
    for (const r of runs) await r.fx.close();
    for (const c of cleanups) c();
  });

  // The existing day of each set, and the unique end of its topic's last line.
  const DAYS: Record<string, { date: string; topic: string; lastLine: string }> = {
    'edge-notes': {
      date: '2026-12-13',
      topic: '* Reading',
      lastLine: 'books.example.com/sample-novel.',
    },
    'read-view': { date: '2026-12-10', topic: '* Garden', lastLine: 'compost]] bays.' },
  };
  const CASES = [EDGE_NOTES, READ_VIEW].flatMap((dir) =>
    API_VARIANTS.map((v) => ({ set: basename(dir), variant: v.name })),
  );
  it.for(CASES)(
    '$set ($variant): a new day adds one file; a topic, subtopics at levels 1 and 2 and a section edited in place change only those bytes of that day',
    { timeout: 120_000 },
    async (c) => {
      const run = runs.find((r) => r.set === c.set && r.variant === c.variant);
      expect(run).toBeDefined();
      if (!run) return;
      const { fx, set, variant } = run;
      const where = `${set} (${variant})`;
      const day = DAYS[set]!;
      const file = `journal/${day.date}.org`;
      const blobOf = (path: string) =>
        execFileSync('git', ['-C', fx.remote.bare, 'show', `main:${path}`]).toString('utf8');
      const headOf = () =>
        execFileSync('git', ['-C', fx.remote.bare, 'rev-parse', 'main'], {
          encoding: 'utf8',
        }).trim();
      const post = (payload: Record<string, unknown>, url = '/api/journal') =>
        fx.app.inject({ method: 'POST', url, payload: { device: 'Browser', ...payload } });
      /** Posts, then checks that only `changed` differs and that it now reads `want`. */
      const write = async (
        what: string,
        payload: Record<string, unknown>,
        status: number,
        changed: string,
        want: (old: string | undefined) => string,
        url?: string,
      ) => {
        const at = `${where} ${what}`;
        const before = treeOf(fx.remote.bare);
        const old = before.has(changed) ? blobOf(changed) : undefined;
        const res = await post(payload, url);
        expect(res.statusCode, `${at}: ${res.body}`).toBe(status);
        const after = treeOf(fx.remote.bare);
        expect(
          [...after.keys()].filter((p) => !before.has(p)),
          at,
        ).toEqual(old === undefined ? [changed] : []);
        for (const [path, blob] of before) {
          if (path !== changed) expect(after.get(path), `${at} ${path}`).toBe(blob);
        }
        expect(blobOf(changed), at).toBe(want(old));
      };

      // A day with no file: exactly one new file, the journal file text.
      await write(
        'new day',
        { date: '2026-12-20', topic: { heading: 'Byte check', body: 'First line.' } },
        201,
        'journal/2026-12-20.org',
        () => newJournalText('2026-12-20', { heading: 'Byte check', body: 'First line.' }),
      );

      // A topic on the existing day: its old bytes, then the topic (in the
      // file's first line break), computed here rather than by appendTopic.
      await write(
        'topic',
        { date: day.date, topic: { heading: 'Byte check', body: 'Typed line.' } },
        200,
        file,
        (old = '') => {
          const eol = /\r?\n/.exec(old)?.[0] ?? '\n';
          return appended(old, eol, '* Byte check', 'Typed line.');
        },
      );

      // A subtopic under the day's (level-1) topic (Mason, 2026-12-16): `** `
      // and the first typed line, then its text, inserted after the topic's
      // last non-blank line; every other byte kept (the topic added above is a
      // later topic, so this also places it before that one).
      const text = blobOf(file);
      const target = journalHeadings(text).find((h) => h.line.replace(/\r$/, '') === day.topic);
      expect(target, where).toBeDefined();
      await write(
        'under',
        {
          date: day.date,
          under: {
            ordinal: target!.ordinal,
            line: target!.line,
            baseRev: headOf(),
            text: 'Under the topic\nIts text.',
          },
        },
        200,
        file,
        (old = '') => {
          const end = old.indexOf(day.lastLine);
          expect(end, where).toBeGreaterThan(0);
          expect(old.indexOf(day.lastLine, end + 1), where).toBe(-1);
          const lineEnd = old.indexOf('\n', end) + 1;
          const eol = /\r?\n/.exec(old)?.[0] ?? '\n';
          return `${old.slice(0, lineEnd)}${eol}** Under the topic${eol}Its text.${eol}${old.slice(lineEnd)}`;
        },
      );

      // A plus on a level-2 heading (Mason, 2026-12-16): `*** ` after that
      // subtopic's last line, every other byte kept.
      const deeper = journalHeadings(blobOf(file)).find(
        (h) => h.line.replace(/\r$/, '') === '** Under the topic',
      );
      expect(deeper, where).toBeDefined();
      await write(
        'under a level-2 heading',
        {
          date: day.date,
          under: {
            ordinal: deeper!.ordinal,
            line: deeper!.line,
            baseRev: headOf(),
            text: 'Deeper',
          },
        },
        200,
        file,
        (old = '') => {
          const eol = /\r?\n/.exec(old)?.[0] ?? '\n';
          const after = old.indexOf(`Its text.${eol}`) + `Its text.${eol}`.length;
          expect(after, where).toBeGreaterThan(0);
          return `${old.slice(0, after)}${eol}*** Deeper${eol}${old.slice(after)}`;
        },
      );

      // Edit a heading in place (Mason, 2026-12-16): the note save with one
      // section spliced in. The topic's own section ends before its new
      // subtopic; a line typed at its end lands just above that subtopic, and
      // a last section (the topic added above) changes only its own line.
      const id = (await fx.api.getIndex()).nodes.find((n) => n.file === file && n.level === 0)?.id;
      expect(id, where).toBeDefined();
      const saveUrl = `/api/notes/${encodeURIComponent(id!)}/save`;
      const editSection = async (
        what: string,
        heading: string,
        edit: (field: string, eol: string) => string,
        want: (old: string, eol: string) => string,
      ) => {
        const current = blobOf(file);
        const h = headingSections(current).find((x) => x.line.replace(/\r$/, '') === heading);
        expect(h, `${where} ${what}`).toBeDefined();
        // The break that ends the section (files may mix CRLF and LF).
        const eol = current.slice(h!.end, h!.to) || '\n';
        const sent = spliceSection(current, h!, edit(sectionText(current, h!), eol));
        await write(
          what,
          { text: sent, baseRev: headOf() },
          200,
          file,
          (old = '') => want(old, eol),
          saveUrl,
        );
      };
      await editSection(
        'section with a child',
        day.topic,
        (field, eol) => `${field}${eol}Section edit.`,
        (old, eol) => {
          const at = old.indexOf('** Under the topic');
          return `${old.slice(0, at)}Section edit.${eol}${old.slice(at)}`;
        },
      );
      await editSection(
        'last section',
        '* Byte check',
        (field) => field.replace('Typed line.', 'Typed line, edited.'),
        (old) => {
          expect(old.split('Typed line.').length, where).toBe(2);
          return old.replace('Typed line.', 'Typed line, edited.');
        },
      );
    },
  );

  it(
    'refused, every blob kept: a day that is not UTF-8, and a text .gitattributes would change (round 1)',
    {
      timeout: 120_000,
    },
    async () => {
      const fx = runs[0]?.fx;
      if (!fx) throw new Error('no run');
      const post = (payload: Record<string, unknown>) =>
        fx.app.inject({
          method: 'POST',
          url: '/api/journal',
          payload: { device: 'Browser', ...payload },
        });
      // A day with a Latin-1 byte (0xE9) in its body.
      const latin1 = Buffer.concat([
        Buffer.from(':PROPERTIES:\n:ID:       2026-12-21\n:END:\n#+title: Sample\n* Seeds\n'),
        Buffer.from([0x43, 0x61, 0x66, 0xe9, 0x0a]),
      ]);
      await fx.remote.emacs.commit('journal/2026-12-21.org', latin1 as unknown as string);
      await fx.remote.emacs.commit('.gitattributes', '*.org ident\n');
      const before = treeOf(fx.remote.bare);
      const a = await post({ date: '2026-12-21', topic: { heading: 'Another' } });
      expect(a.statusCode, a.body).toBe(409);
      const b = await post({
        date: DAYS['edge-notes']!.date,
        topic: { heading: 'Tag $Id: sample $' },
      });
      expect(b.statusCode, b.body).toBe(400);
      expect(treeOf(fx.remote.bare)).toEqual(before);
      expect(
        execFileSync('git', [
          '-C',
          fx.remote.bare,
          'cat-file',
          'blob',
          'main:journal/2026-12-21.org',
        ]),
      ).toEqual(latin1);
    },
  );
});

describe('byte preservation through conflict resolution (batch 10)', () => {
  const FILE = 'permanent/sample_idea.org';
  const runs: { variant: string; fx: FixtureApi }[] = [];
  const cleanups: (() => void)[] = [];
  beforeAll(async () => {
    for (const v of API_VARIANTS) {
      const copy = variantCopy(EDGE_NOTES, v.make);
      cleanups.push(copy.cleanup);
      runs.push({ variant: v.name, fx: await startFixtureApi(copy.dir) });
    }
  }, 120_000);
  afterAll(async () => {
    for (const r of runs) await r.fx.close();
    for (const c of cleanups) c();
    cleanup();
    localStorage.clear();
  });

  it.for(API_VARIANTS.map((v) => ({ variant: v.name })))(
    '$variant: Keep mine commits mine byte for byte; Keep other side commits nothing and Undo returns the exact bytes of mine; Merge by hand commits exactly the merged text',
    { timeout: 120_000 },
    async (c) => {
      const run = runs.find((r) => r.variant === c.variant);
      expect(run).toBeDefined();
      if (!run) return;
      const { fx } = run;
      const id = (await fx.api.getIndex()).nodes.find((n) => n.level === 0 && n.file === FILE)!.id;
      const blob = () => execFileSync('git', ['-C', fx.remote.bare, 'show', `main:${FILE}`]);
      /** `text` with `word` typed at the end of the first editable line. */
      const typed = (text: string, word: string) => {
        const t = target(text)!;
        return `${text.slice(0, t.pos)}${word}${text.slice(t.pos)}`;
      };
      /** Emacs and this device change the same line: the save comes back as a conflict. */
      const conflict = async (k: number) => {
        const note = await fx.api.getNote(id);
        const theirs = typed(note.text, ` theirs${k}`);
        const mine = typed(note.text, ` mine${k}`);
        await fx.remote.emacs.commit(FILE, theirs);
        const res = await fx.app.inject({
          method: 'POST',
          url: `/api/notes/${encodeURIComponent(id)}/save`,
          payload: { text: mine, baseRev: note.rev, device: 'Browser' },
        });
        expect(res.statusCode, res.body).toBe(409);
        const conflictId = String((res.json() as { conflictId: string }).conflictId);
        const record = await fx.api.getConflict!(conflictId);
        // The record holds both versions exactly (sync-and-conflict: Both versions kept).
        expect(record.mine).toBe(mine);
        expect(record.theirs).toBe(theirs);
        expect(blob().toString('utf8')).toBe(theirs);
        return { conflictId, mine, theirs, theirsRev: record.theirsRev, base: note.text };
      };
      const resolve = (
        text: string,
        theirsRev: string,
        kind: 'mine' | 'merged',
        conflictId: string,
      ) => fx.api.resolveNote!(id, { text, theirsRev, kind, conflictId, device: 'Browser' });

      // Keep mine: the committed blob is mine, byte for byte, and nothing else changed.
      const one = await conflict(1);
      let before = treeOf(fx.remote.bare);
      const kept = await resolve(one.mine, one.theirsRev, 'mine', one.conflictId);
      expect(kept).toMatchObject({ kind: 'resolved', changed: true });
      expect(blob().equals(Buffer.from(one.mine, 'utf8'))).toBe(true);
      let after = treeOf(fx.remote.bare);
      for (const [path, b] of before) if (path !== FILE) expect(after.get(path), path).toBe(b);

      // Keep other side, through the conflict view: nothing is committed, and
      // Undo (the shell writes the kept draft back) returns mine exactly.
      const two = await conflict(2);
      const draft: Draft = {
        v: 1,
        noteId: id,
        file: FILE,
        baseRev: two.theirsRev,
        baseText: two.base,
        text: two.mine,
        updatedAt: 1,
        conflictId: two.conflictId,
      };
      writeDraft(localStorage, draft);
      before = treeOf(fx.remote.bare);
      let keptTheirs: KeptTheirs | null = null;
      renderWithQuery(
        createElement(ConflictScreen, {
          api: fx.api,
          id: two.conflictId,
          now: () => new Date(),
          onResolved: () => undefined,
          onConflictAgain: () => undefined,
          onKeepTheirs: (k) => (keptTheirs = k),
          onSettled: () => undefined,
        }),
      );
      fireEvent.click(await screen.findByRole('button', { name: 'Keep Emacs · desktop' }));
      expect(keptTheirs).not.toBeNull();
      expect(readDraft(localStorage, id)).toBeNull();
      expect(treeOf(fx.remote.bare)).toEqual(before);
      // Undo (as the shell does): the draft was set aside in its own slot (round 2, MA).
      unhideDraft(id);
      restoreSetAside(localStorage, keptTheirs!.draft!);
      expect(readDraft(localStorage, id)?.text).toBe(two.mine);
      expect(
        Buffer.from(readDraft(localStorage, id)!.text, 'utf8').equals(
          Buffer.from(two.mine, 'utf8'),
        ),
      ).toBe(true);
      // The server record keeps mine too, until the Undo window has passed.
      expect((await fx.api.getConflict!(two.conflictId)).mine).toBe(two.mine);
      cleanup();
      deleteDraft(localStorage, id);
      expect(
        await fx.api.discardConflict!(two.conflictId, { path: FILE, theirsRev: two.theirsRev }),
      ).toEqual({ ok: true });
      expect(blob().toString('utf8')).toBe(two.theirs);

      // Merge by hand: marker lines in the file's own line breaks; the user
      // deletes only the marker lines (keeping both lines); exactly that is committed.
      const three = await conflict(3);
      const marked = markerText(three.mine, three.theirs, 'Your edit · Browser', 'Emacs · desktop');
      const refused = await resolve(marked, three.theirsRev, 'merged', three.conflictId);
      expect(refused).toMatchObject({ kind: 'refused', status: 400 });
      expect(blob().toString('utf8')).toBe(three.theirs);
      const merged = linesOf(marked)
        .filter((l) => !/^(?:<{7}|={7}|>{7})(?:[ \t\r\n]|$)/.test(l))
        .join('');
      // Independently: the base with the mine line, then the theirs line, each in its own break.
      const t = target(three.base)!;
      const ls = three.base.split('\n');
      const eol = ls[t.index]!.endsWith('\r') ? '\r\n' : '\n';
      const bodyOf = (s: string) => s.split('\n')[t.index]!.replace(/\r$/, '');
      ls.splice(
        t.index,
        1,
        `${bodyOf(three.mine)}${eol}${bodyOf(three.theirs)}${eol === '\r\n' ? '\r' : ''}`,
      );
      expect(merged).toBe(ls.join('\n'));
      before = treeOf(fx.remote.bare);
      const done = await resolve(merged, three.theirsRev, 'merged', three.conflictId);
      expect(done).toMatchObject({ kind: 'resolved', changed: true });
      expect(blob().equals(Buffer.from(merged, 'utf8'))).toBe(true);
      after = treeOf(fx.remote.bare);
      for (const [path, b] of before) if (path !== FILE) expect(after.get(path), path).toBe(b);
      expect(await fx.api.listConflicts!()).toEqual([]);
    },
  );
});

describe('byte preservation through link to MOC and Undo (batch 12)', () => {
  const runs: { variant: string; fx: FixtureApi }[] = [];
  const cleanups: (() => void)[] = [];
  beforeAll(async () => {
    for (const v of API_VARIANTS) {
      const copy = variantCopy(MOC_LINK, v.make);
      cleanups.push(copy.cleanup);
      const fx = await startFixtureApi(copy.dir, { rootNotePath: MOC_LINK_ROOT });
      runs.push({ variant: v.name, fx });
    }
  }, 120_000);
  afterAll(async () => {
    for (const r of runs) await r.fx.close();
    for (const c of cleanups) c();
  });

  const ID = (n: string) => `ffffffff-1200-4000-8000-0000000000${n}`;
  const F = {
    root: 'maps/sample_root.org',
    herb: 'maps/herb_garden.org',
    kitchen: 'maps/kitchen_map.org',
    seed: 'maps/seed_map.org',
    spice: 'maps/spice_rack.org',
    sauce: 'maps/sauce_shelf.org',
    basil: 'permanent/basil_cuttings.org',
    chive: 'permanent/chive_flowers.org',
    mint: 'permanent/mint_runners.org',
  };

  it.for(API_VARIANTS.map((v) => ({ variant: v.name })))(
    'moc-link ($variant): each link changes only its two files (a repair only the MOC, Q155), at the computed bytes, and Undo restores every blob',
    { timeout: 120_000 },
    async (c) => {
      const run = runs.find((r) => r.variant === c.variant);
      expect(run).toBeDefined();
      if (!run) return;
      const { fx, variant } = run;
      const blobOf = (path: string) =>
        execFileSync('git', ['-C', fx.remote.bare, 'show', `main:${path}`]).toString('utf8');
      /** The file's first line break (new lines are written in it). */
      const eolOf = (s: string) => /\r?\n/.exec(s)?.[0] ?? '\n';
      /** `old` with `add` inserted after the full line (break included) that starts with `line`. */
      const after = (old: string, line: string, add: string) => {
        const at = old.indexOf(`${line}`);
        expect(at, line).toBeGreaterThanOrEqual(0);
        expect(old.indexOf(line, at + 1), line).toBe(-1);
        const end = old.indexOf('\n', at) + 1;
        return `${old.slice(0, end)}${add}${old.slice(end)}`;
      };
      /** `old` with its one line starting `line` replaced by `to` (its own break kept). */
      const swap = (old: string, line: string, to: string) => {
        const at = old.indexOf(line);
        expect(at, line).toBeGreaterThanOrEqual(0);
        const end = old.indexOf('\n', at);
        const body = old.slice(at, end).replace(/\r$/, '');
        return `${old.slice(0, at)}${to}${old.slice(at + body.length)}`;
      };
      /**
       * Links `note` to `moc`, then checks the two files read `want` and every
       * other blob is unchanged; Undo then restores the whole tree, and the
       * link is made again (so later steps build on it). Returns nothing.
       */
      const link = async (
        what: string,
        noteFile: string,
        mocFile: string,
        want: (noteOld: string, mocOld: string) => [string, string],
      ) => {
        const at = `${variant} ${what}`;
        const index = await fx.api.getIndex();
        const node = (file: string) => index.nodes.find((n) => n.level === 0 && n.file === file)!;
        const payload = { noteId: node(noteFile).id, mocId: node(mocFile).id, baseRev: index.rev };
        const before = treeOf(fx.remote.bare);
        const [noteWant, mocWant] = want(blobOf(noteFile), blobOf(mocFile));
        const res = await fx.app.inject({ method: 'POST', url: '/api/link', payload });
        expect(res.statusCode, `${at}: ${res.body}`).toBe(200);
        expect(blobOf(noteFile), `${at} note`).toBe(noteWant);
        expect(blobOf(mocFile), `${at} MOC`).toBe(mocWant);
        const afterLink = treeOf(fx.remote.bare);
        expect([...afterLink.keys()].sort(), at).toEqual([...before.keys()].sort());
        for (const [path, blob] of before) {
          if (path !== noteFile && path !== mocFile)
            expect(afterLink.get(path), `${at} ${path}`).toBe(blob);
        }
        // Undo: a new commit whose tree is exactly the one before the link.
        const undone = await fx.app.inject({
          method: 'POST',
          url: '/api/link/undo',
          payload: { rev: res.json().rev },
        });
        expect(undone.statusCode, `${at} undo: ${undone.body}`).toBe(200);
        expect(treeOf(fx.remote.bare), `${at} undo`).toEqual(before);
        // Linked again, the bytes are the same as the first time.
        const again = await fx.app.inject({
          method: 'POST',
          url: '/api/link',
          payload: { ...payload, baseRev: (await fx.api.getIndex()).rev },
        });
        expect(again.statusCode, `${at} again: ${again.body}`).toBe(200);
        expect(treeOf(fx.remote.bare), `${at} again`).toEqual(afterLink);
      };

      // No parent yet, the MOC has its Notes heading: one parent line after
      // the header lines, one entry after the heading's last entry.
      await link('basil to Herb Garden', F.basil, F.herb, (n, m) => [
        after(
          n,
          '#+filetags: :herbs:',
          `#+parent: [[id:${ID('02')}][Herb Garden (MOC)]]${eolOf(n)}`,
        ),
        after(
          m,
          `- [[id:${ID('15')}][Thyme drying]]`,
          `- [[id:${ID('11')}][Basil cuttings]]${eolOf(m)}`,
        ),
      ]);
      // A MOC with no Notes heading (CRLF as stored): the heading and entry
      // appended after one blank line.
      await link('chive to Kitchen Map', F.chive, F.kitchen, (n, m) => {
        const eol = eolOf(m);
        return [
          after(
            n,
            '#+filetags: :herbs:',
            `#+parent: [[id:${ID('03')}][Kitchen Map (MOC)]]${eolOf(n)}`,
          ),
          `${m}${eol}* Notes${eol}- [[id:${ID('16')}][Chive flowers]]${eol}`,
        ];
      });
      // A new parent (the old MOC is not edited), into a MOC with no final newline.
      const herb = blobOf(F.herb);
      await link('mint to Seed Map', F.mint, F.seed, (n, m) => {
        const eol = eolOf(m);
        expect(m.endsWith('\n'), variant).toBe(false);
        return [
          swap(n, '#+parent: ', `#+parent: [[id:${ID('04')}][Seed Map (MOC)]]`),
          `${m}${eol}- [[id:${ID('12')}][Mint runners]]${eol}`,
        ];
      });
      expect(blobOf(F.herb), `${variant} previous MOC`).toBe(herb);
      // A MOC under root: `top` added to its filetags, and it is listed under
      // Maps of Content.
      await link('Spice Rack under root', F.spice, F.root, (n, m) => [
        after(
          swap(n, '#+filetags: ', '#+filetags: :moc:kitchen:top:'),
          '#+filetags: ',
          `#+parent: [[id:${ID('01')}][Sample Index]]${eolOf(n)}`,
        ),
        after(
          m,
          `- [[id:${ID('05')}][Pantry Staples (MOC)]]`,
          `- [[id:${ID('06')}][Spice Rack (MOC)]]${eolOf(m)}`,
        ),
      ]);
      // Q155: the parent is already the root, the root does not list it: only
      // the entry is added (the note's bytes untouched, out of the commit);
      // Undo removes only that entry.
      await link('Sauce Shelf entry repaired under root', F.sauce, F.root, (n, m) => [
        n,
        after(
          m,
          `- [[id:${ID('06')}][Spice Rack (MOC)]]`,
          `- [[id:${ID('07')}][Sauce Shelf (MOC)]]${eolOf(m)}`,
        ),
      ]);
    },
  );
});

describe('byte preservation through replayed queue entries (batch 11)', () => {
  const runs: { set: string; variant: Variant; fx: FixtureApi }[] = [];
  const cleanups: (() => void)[] = [];
  beforeAll(async () => {
    for (const set of [EDGE_NOTES, READ_VIEW]) {
      for (const v of API_VARIANTS) {
        const copy = variantCopy(set, v.make);
        cleanups.push(copy.cleanup);
        const fx = await startFixtureApi(copy.dir);
        runs.push({ set: basename(set), variant: v, fx });
      }
    }
  }, 120_000);
  afterAll(async () => {
    for (const r of runs) await r.fx.close();
    for (const c of cleanups) c();
  });

  const DAYS: Record<string, { date: string; topic: string; name: string; lastLine: string }> = {
    'edge-notes': {
      date: '2026-12-13',
      topic: '* Reading',
      name: 'Reading',
      lastLine: 'books.example.com/sample-novel.',
    },
    'read-view': {
      date: '2026-12-10',
      topic: '* Garden',
      name: 'Garden',
      lastLine: 'compost]] bays.',
    },
  };
  const CASES = [EDGE_NOTES, READ_VIEW].flatMap((dir) =>
    API_VARIANTS.map((v) => ({ set: basename(dir), variant: v.name })),
  );
  let n = 0;
  /** A queued entry as the device stores it (11.2). */
  const entry = (date: string, text: string, under?: QueueEntry['under']): QueueEntry => ({
    v: 1,
    id: `byte-check-${(n += 1)}`,
    capturedAt: '2027-02-01T08:00:00',
    date,
    target: under ? 'journal-under-topic' : 'journal-new-topic',
    text,
    ...(under ? { under } : {}),
    device: 'Browser',
    order: n,
  });

  it.for(CASES)(
    '$set ($variant): each replayed entry changes only its added bytes; a replay seen before changes nothing',
    { timeout: 120_000 },
    async (c) => {
      const run = runs.find((r) => r.set === c.set && r.variant.name === c.variant);
      expect(run).toBeDefined();
      if (!run) return;
      const { fx, set, variant } = run;
      const where = `${set} (${variant.name})`;
      const day = DAYS[set]!;
      const file = `journal/${day.date}.org`;
      const blobOf = (path: string) =>
        execFileSync('git', ['-C', fx.remote.bare, 'show', `main:${path}`]).toString('utf8');
      const headOf = () =>
        execFileSync('git', ['-C', fx.remote.bare, 'rev-parse', 'main'], {
          encoding: 'utf8',
        }).trim();
      const eolOf = (s: string) => /\r?\n/.exec(s)?.[0] ?? '\n';
      /** Replays `e` as the queue does, then checks that only `changed` differs and reads `want`. */
      const replay = async (
        what: string,
        e: QueueEntry,
        status: number,
        changed: string | null,
        want?: (old: string | undefined) => string,
      ) => {
        const at = `${where} ${what}`;
        const before = treeOf(fx.remote.bare);
        const old = changed && before.has(changed) ? blobOf(changed) : undefined;
        const res = await fx.app.inject({
          method: 'POST',
          url: '/api/journal',
          payload: requestOf(e),
        });
        expect(res.statusCode, `${at}: ${res.body}`).toBe(status);
        const after = treeOf(fx.remote.bare);
        if (changed === null) {
          expect(after, at).toEqual(before);
          return res.json() as { status?: string };
        }
        expect(
          [...after.keys()].filter((p) => !before.has(p)),
          at,
        ).toEqual(old === undefined ? [changed] : []);
        for (const [path, blob] of before) {
          if (path !== changed) expect(after.get(path), `${at} ${path}`).toBe(blob);
        }
        expect(blobOf(changed), at).toBe(want!(old));
        return res.json() as { status?: string };
      };

      // A new topic on the existing day: only its bytes, in the file's line break.
      const topic = entry(day.date, 'Queued topic\nQueued body.');
      await replay('topic', topic, 200, file, (old = '') => {
        const eol = eolOf(old);
        return appended(old, eol, '* Queued topic', 'Queued body.');
      });
      // The same entry again (a crash after push): already applied, nothing changes.
      expect(await replay('topic again', topic, 200, null)).toMatchObject({
        status: 'already-applied',
      });

      // Under the day's topic: after its last line, every other byte kept.
      const target = journalHeadings(blobOf(file)).find(
        (h) => h.line.replace(/\r$/, '') === day.topic,
      );
      expect(target, where).toBeDefined();
      await replay(
        'under',
        entry(day.date, 'Queued under\nIts text.', {
          ordinal: target!.ordinal,
          line: target!.line,
          baseRev: headOf(),
          name: day.name,
        }),
        200,
        file,
        (old = '') => {
          const end = old.indexOf(day.lastLine);
          expect(end, where).toBeGreaterThan(0);
          const lineEnd = old.indexOf('\n', end) + 1;
          const eol = eolOf(old);
          return `${old.slice(0, lineEnd)}${eol}** Queued under${eol}Its text.${eol}${old.slice(lineEnd)}`;
        },
      );

      // The day's file created by Emacs while the device was offline (in
      // this variant's line breaks): the entry is appended after its bytes.
      const made = '2027-02-01';
      const madePath = `journal/${made}.org`;
      const emacsDay = variant.make(
        `:PROPERTIES:\n:ID:       ${made}\n:END:\n#+title: February, 01 2027 (Mon)\n* Weather\nGrey and still.\n`,
      );
      const queuedForMade = entry(made, 'Queued offline');
      await fx.remote.emacs.commit(madePath, emacsDay);
      await replay('day created meanwhile', queuedForMade, 200, madePath, (old = '') => {
        expect(old, where).toBe(emacsDay);
        const eol = eolOf(old);
        return appended(old, eol, '* Queued offline');
      });

      // The under-topic target is gone (Emacs renamed it meanwhile): a new
      // topic named after the original, the line under it, at the end.
      const weather = journalHeadings(blobOf(madePath)).find(
        (h) => h.line.replace(/\r$/, '') === '* Weather',
      );
      expect(weather, where).toBeDefined();
      const gone = entry(made, 'Rain later\nIts text.', {
        ordinal: weather!.ordinal,
        line: weather!.line,
        baseRev: headOf(),
        name: 'Weather',
      });
      await fx.remote.emacs.commit(madePath, blobOf(madePath).replace('* Weather', '* Sky'));
      await replay('under-topic target gone', gone, 200, madePath, (old = '') => {
        expect(old.includes('* Weather'), where).toBe(false);
        const eol = eolOf(old);
        return appended(old, eol, '* Weather', '', '** Rain later', 'Its text.');
      });
    },
  );
});
