/**
 * @vitest-environment jsdom
 */
/**
 * theme-families task 4.3: syntax highlighting of `src` blocks in the editor.
 * The nested language's parser state rides in `OrgLineState`; these tests
 * cover state carried across lines, the block end reset, `#+end_` look-alikes
 * inside a block, the size cap, no change to text/selection/undo, and the
 * tokenizer budget (median added cost under 8 ms per edited line at the cap).
 */
import { history, undo, undoDepth } from '@codemirror/commands';
import { ensureSyntaxTree } from '@codemirror/language';
import { EditorSelection, EditorState } from '@codemirror/state';
import { EditorView } from '@codemirror/view';
import { beforeAll, describe, expect, it } from 'vitest';
import { ensureParser, resetRegistryForTests } from '../highlight/registry';
import {
  copyOrgLineState,
  initialOrgLineState,
  orgLanguage,
  tokenizeOrgLine,
  type OrgLineState,
  type OrgToken,
} from './org-language';

/** Runs lines through the tokenizer in order, returning each line's tokens. */
function run(lines: string[], start: OrgLineState = initialOrgLineState()) {
  let state = start;
  const per = lines.map((line) => {
    const res = tokenizeOrgLine(line, state);
    state = res.state;
    return res.tokens;
  });
  return { per, state };
}

/** `[text, syn]` pairs of the coloured parts of one line. */
function syn(line: string, tokens: OrgToken[]): [string, string][] {
  return tokens
    .filter((t) => t.syn)
    .map((t) => [line.slice(t.from, t.to), t.syn as string] as [string, string]);
}

beforeAll(async () => {
  expect(await ensureParser('python')).toBe(true);
  expect(await ensureParser('emacs-lisp')).toBe(true);
});

describe('editor src-block highlighting: tokenizer', () => {
  it('carries the nested parser state across lines', () => {
    const lines = [
      '#+begin_src python',
      'x = """first',
      'def 42 "inside"',
      'end"""',
      'def f(): pass',
    ];
    const { per } = run(lines);
    // Line 1 opens a triple-quoted string: it is a string to the end of the line.
    expect(syn(lines[1] as string, per[1] as OrgToken[]).map(([, k]) => k)).toContain('string');
    // Line 2 is INSIDE that string: one string run, no keyword or number, because the state carried.
    expect(syn(lines[2] as string, per[2] as OrgToken[])).toEqual([[lines[2], 'string']]);
    // Line 3 closes the string.
    expect(syn(lines[3] as string, per[3] as OrgToken[])[0]).toEqual(['end"""', 'string']);
    // Line 4 is code again: `def` is a keyword.
    expect(syn(lines[4] as string, per[4] as OrgToken[])[0]).toEqual(['def', 'keyword']);
  });

  it('is the same line, same answer: tokenizing never mutates the state it is given', () => {
    const open = run(['#+begin_src python', 'x = """first']).state;
    const before = JSON.stringify(open.inner);
    const a = tokenizeOrgLine('still string def', open).tokens;
    const b = tokenizeOrgLine('still string def', open).tokens;
    expect(b).toEqual(a);
    expect(JSON.stringify(open.inner)).toBe(before);
    // A copy is independent of the original.
    const copy = copyOrgLineState(open);
    expect(copy.inner).not.toBe(open.inner);
    expect(copy).toEqual(open);
  });

  it('resets at the block end, and a new block starts fresh', () => {
    const lines = [
      '#+begin_src python',
      'x = """never closed',
      '#+end_src',
      'def f(): pass', // plain text now: no nested parser
      '#+begin_src python',
      'def g(): pass', // a fresh parser state: `def` is a keyword again
      '#+end_src',
    ];
    const { per, state } = run(lines);
    expect(state).toEqual(initialOrgLineState());
    expect(per[3]).toEqual([{ from: 0, to: 13, type: null }]);
    expect(syn(lines[5] as string, per[5] as OrgToken[])[0]).toEqual(['def', 'keyword']);
  });

  it('a heading closes the block and drops the nested state', () => {
    const { state } = run(['#+begin_src python', 'x = """open', '* Heading']);
    expect(state).toEqual(initialOrgLineState());
  });

  it('treats #+end_ look-alikes inside the block as body text', () => {
    const lines = [
      '#+begin_src python',
      'print("#+end_src")', // not at line start: body
      '#+end_example', // a different block name: body, not the end
      '  #+end_quote',
      'x = 1',
      '#+end_src',
    ];
    const { per, state } = run(lines);
    expect(per[1]?.every((t) => t.type === 'code')).toBe(true);
    expect(syn(lines[1] as string, per[1] as OrgToken[])).toContainEqual(['"#+end_src"', 'string']);
    expect(per[2]?.map((t) => t.type)).toEqual(['code']);
    expect(per[3]?.every((t) => t.type === 'code')).toBe(true);
    // Still inside the block with its state: `1` is a number.
    expect(syn(lines[4] as string, per[4] as OrgToken[])).toContainEqual(['1', 'number']);
    expect(per[5]?.map((t) => t.type)).toEqual(['block']);
    expect(state.rawBlock).toBeNull();
  });

  it('keeps an unknown language, example and export blocks as one code token', () => {
    for (const begin of [
      '#+begin_src cobol',
      '#+begin_src',
      '#+begin_example',
      '#+begin_export html',
    ]) {
      const { per } = run([begin, 'def f(): "x" 42']);
      expect(per[1]).toEqual([{ from: 0, to: 15, type: 'code' }]);
    }
  });

  it('a language whose chunk is not loaded stays plain (no state, no error)', () => {
    resetRegistryForTests();
    const { per, state } = run(['#+begin_src python', 'def f(): pass']);
    expect(per[1]).toEqual([{ from: 0, to: 13, type: 'code' }]);
    expect(state.inner).toBeNull();
  });

  it('stops colouring past the size cap (200 lines)', async () => {
    await ensureParser('python');
    const body = Array.from({ length: 205 }, () => 'def f(): pass');
    const { per } = run(['#+begin_src python', ...body]);
    expect(per[200]?.some((t) => t.syn)).toBe(true); // line 200 of the body
    expect(per[201]?.some((t) => t.syn)).toBe(false); // line 201: over the cap
    expect(per[205]?.map((t) => t.type)).toEqual(['code']);
  });

  it('keeps the covering invariant: tokens cover each line exactly, in order', () => {
    const lines = ['#+begin_src emacs-lisp', ';; hi', '(defun f (x) "s" 42)', '', '#+end_src'];
    const { per } = run(lines);
    lines.forEach((line, i) => {
      let pos = 0;
      for (const t of per[i] as OrgToken[]) {
        expect(t.from).toBe(pos);
        pos = t.to;
      }
      expect(pos).toBe(line.length);
    });
  });
});

/** An editor whose `src` block is not coloured until its language chunk loads. */
function mount(doc: string) {
  const parent = document.createElement('div');
  document.body.appendChild(parent);
  const view = new EditorView({
    state: EditorState.create({ doc, extensions: [history(), orgLanguage()] }),
    parent,
  });
  return { view, parent };
}

const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));

describe('editor src-block highlighting: the editor', () => {
  const DOC = '* Note\n#+begin_src python\ndef f(x):\n    return "s" + 42\n#+end_src\nafter\n';

  it('colours the block once its chunk loads, with no change to text, selection or undo', async () => {
    resetRegistryForTests();
    const { view, parent } = mount(DOC);
    view.dispatch({ selection: EditorSelection.single(30, 33) });
    const lineSpans = () =>
      (view.contentDOM.querySelectorAll('.cm-line')[2] as HTMLElement).querySelectorAll('span')
        .length;
    const spansBefore = lineSpans();
    const text = view.state.doc.toString();
    const sel = view.state.selection.toJSON();
    const depth = undoDepth(view.state);

    // The loader plugin fetches the chunk and swaps in a fresh language.
    for (let i = 0; i < 50 && lineSpans() === spansBefore; i++) await sleep(20);
    expect(lineSpans()).toBeGreaterThan(spansBefore);

    expect(view.state.doc.toString()).toBe(text);
    expect(view.state.selection.toJSON()).toEqual(sel);
    expect(undoDepth(view.state)).toBe(depth);
    expect(view.contentDOM.textContent).toBe(text.replace(/\n/gu, ''));
    view.destroy();
    parent.remove();
  });

  it('typing in a block keeps the cursor and undo history intact', async () => {
    await ensureParser('python');
    const { view, parent } = mount(DOC);
    const at = DOC.indexOf('def f') + 3;
    view.dispatch({ selection: { anchor: at } });
    view.dispatch({
      changes: { from: at, insert: 'X' },
      selection: { anchor: at + 1 },
      userEvent: 'input.type',
    });
    expect(view.state.selection.main.head).toBe(at + 1);
    expect(undoDepth(view.state)).toBe(1);
    ensureSyntaxTree(view.state, view.state.doc.length, 1000);
    expect(view.state.selection.main.head).toBe(at + 1);
    expect(undo(view)).toBe(true);
    expect(view.state.doc.toString()).toBe(DOC);
    view.destroy();
    parent.remove();
  });
});

describe('editor src-block highlighting: budget (task 4.2 / 4.3)', () => {
  /** A 200-line, 20 KB python block: the size cap. */
  const LINE = (n: number) => {
    const head = `def fn_${n}(a, b="str", c=42):  # comment `;
    return head + 'x'.repeat(99 - head.length);
  };
  const body = Array.from({ length: 200 }, (_, n) => LINE(n));
  const block = ['#+begin_src python', ...body, '#+end_src'];
  const median = (xs: number[]) =>
    [...xs].sort((a, b) => a - b)[Math.floor(xs.length / 2)] as number;

  it('the block is at the cap', () => {
    expect(body).toHaveLength(200);
    expect(body.join('\n').length).toBeLessThanOrEqual(20 * 1024);
    // Every body line is coloured (none dropped by the cap).
    const { per } = run(block);
    expect(per[200]?.some((t) => t.syn)).toBe(true);
  });

  it('median added cost per edited line is under 8 ms (line tokenizer)', async () => {
    await ensureParser('python');
    const time = (lines: string[]) => {
      const samples: number[] = [];
      for (let rep = 0; rep < 15; rep++) {
        let state = initialOrgLineState();
        for (const line of lines) {
          const t0 = performance.now();
          state = tokenizeOrgLine(line, state).state;
          samples.push(performance.now() - t0);
        }
      }
      return median(samples);
    };
    const plain = time(['#+begin_src cobol', ...body, '#+end_src']);
    const colored = time(block);
    const added = colored - plain;
    console.log(
      `4.3 line tokenizer: plain ${plain.toFixed(4)} ms, colored ${colored.toFixed(4)} ms, added ${added.toFixed(4)} ms median per line`,
    );
    expect(added).toBeLessThan(8);
  });

  it('median added cost of re-parsing the whole capped block after an edit is under 8 ms per line', async () => {
    await ensureParser('python');
    const run1 = (lang: string) => {
      const doc = ['#+begin_src ' + lang, ...body, '#+end_src', ''].join('\n');
      let state = EditorState.create({ doc, extensions: [orgLanguage()] });
      const samples: number[] = [];
      for (let i = 0; i < 20; i++) {
        // Worst case: an edit on the first body line invalidates the rest of the block.
        const from = state.doc.line(2).from;
        state = state.update({ changes: { from, insert: i % 2 ? '' : ' ' } }).state;
        const t0 = performance.now();
        ensureSyntaxTree(state, state.doc.length, 5000);
        samples.push(performance.now() - t0);
        if (i % 2 === 0) state = state.update({ changes: { from, to: from + 1 } }).state;
      }
      return median(samples);
    };
    const plain = run1('cobol');
    const colored = run1('python');
    const perLine = (colored - plain) / 200;
    console.log(
      `4.3 full re-parse of the capped block: plain ${plain.toFixed(2)} ms, colored ${colored.toFixed(2)} ms, added ${(colored - plain).toFixed(2)} ms per edit (${perLine.toFixed(4)} ms per line)`,
    );
    expect(perLine).toBeLessThan(8);
    expect(colored - plain).toBeLessThan(8 * 200);
  });
});
