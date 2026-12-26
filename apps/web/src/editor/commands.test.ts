/** @vitest-environment jsdom */
import { EditorSelection, EditorState } from '@codemirror/state';
import { EditorView } from '@codemirror/view';
import { afterEach, describe, expect, it, vi } from 'vitest';
import {
  ACTIONS,
  addTag,
  applyChanges,
  behindHeading,
  blockQuote,
  bold,
  italic,
  OFFLINE_ACTIONS,
  cycleTodo,
  editorKeymap,
  headingDown,
  headingUp,
  listItem,
  newSiblingHeading,
  runAction,
  runTransform,
  sanitizeTag,
  shortcutText,
  type Transform,
} from './commands';

/**
 * Runs a transform on a document written with `|` marking the cursor and
 * returns the new document with `|` at the new cursor.
 */
function run(fn: Transform, input: string): string {
  const at = input.indexOf('|');
  const doc = input.slice(0, at) + input.slice(at + 1);
  const result = fn(doc, { anchor: at, head: at });
  const out = applyChanges(doc, result.changes);
  expect(result.selection.anchor).toBe(result.selection.head);
  const c = result.selection.head;
  return out.slice(0, c) + '|' + out.slice(c);
}

const crlf = (s: string) => s.replace(/\n/g, '\r\n');

/** Asserts the LF case and the same case with every line ending CRLF. */
function check(fn: Transform, input: string, expected: string) {
  expect(run(fn, input)).toBe(expected);
  expect(run(fn, crlf(input))).toBe(crlf(expected));
}

describe('headings', () => {
  it('spec: H+ on `** Topic`', () => {
    check(headingUp, '** To|pic\n', '* To|pic\n');
    check(headingUp, 'intro\n** |Topic\nbody\n', 'intro\n* |Topic\nbody\n');
    // Cursor before the stars stays there.
    check(headingUp, '|** Topic', '|* Topic');
  });

  it('H−', () => {
    check(headingDown, '* To|pic\n', '** To|pic\n');
    check(headingDown, '** Topic :a:\nbo|dy', '** Topic :a:\n*** bo|dy');
  });

  it('H+ at level 1', () => {
    check(headingUp, '* To|pic\n', '* To|pic\n');
    const r = headingUp('* Topic', { anchor: 3, head: 3 });
    expect(r.changes).toEqual([]);
  });

  it('non-heading line', () => {
    // Preamble: level 1.
    check(headingUp, '#+title: x\nsome |text\n', '#+title: x\n* some |text\n');
    check(headingDown, 'some |text', '* some |text');
    // Below a level-2 heading: level 3; indentation replaced by the stars.
    check(headingUp, '* A\n** B\n  li|ne\n', '* A\n** B\n*** li|ne\n');
    // `**bold**` is not a heading.
    check(headingDown, '* A\n**bo|ld**', '* A\n** **bo|ld**');
  });

  it('keeps a mixed-ending neighbour untouched', () => {
    expect(run(headingUp, 'a\r\n** T|\nb\r\n')).toBe('a\r\n* T|\nb\r\n');
  });
});

describe('new sibling heading', () => {
  it('spec: new sibling heading after subtree', () => {
    check(
      newSiblingHeading,
      '* A\n** B|\nbody\n*** C\nmore\n** D\n',
      '* A\n** B\nbody\n*** C\nmore\n** |\n** D\n',
    );
    // From the body of a heading, before a higher-level heading.
    check(newSiblingHeading, '* A\n** B\nbo|dy\n* E\n', '* A\n** B\nbody\n** |\n* E\n');
  });

  it('subtree running to the end of the file', () => {
    check(newSiblingHeading, '* A|\nbody\n', '* A\nbody\n* |\n');
    check(newSiblingHeading, '* A|\nbody', '* A\nbody\n* |');
  });

  it('from the preamble: level 1 before the first heading', () => {
    check(newSiblingHeading, '#+title: x|\n\n* A\n', '#+title: x\n\n* |\n* A\n');
    // One line without a line break: nothing to copy, LF.
    expect(run(newSiblingHeading, 'te|xt')).toBe('text\n* |');
    expect(run(newSiblingHeading, '|')).toBe('* |');
  });
});

describe('list item', () => {
  it('list item rules', () => {
    // Empty line.
    check(listItem, 'a\n|\nb', 'a\n- |\nb');
    check(listItem, 'a\n  |\nb', 'a\n  - |\nb');
    // List item: next line, same indent and bullet.
    check(listItem, '  - o|ne\nb\n', '  - one\n  - |\nb\n');
    expect(run(listItem, '+ one|')).toBe('+ one\n+ |');
    check(listItem, 'a\n+ one|', 'a\n+ one\n+ |');
    check(listItem, '1. one|\n', '1. one\n2. |\n');
    check(listItem, '- [X] done|\n', '- [X] done\n- [ ] |\n');
    // Other text line: `- ` after the indentation.
    check(listItem, '  some te|xt\n', '  - some te|xt\n');
    // Heading: a new item on the line below.
    check(listItem, '* Hea|d\nbody\n', '* Head\n- |\nbody\n');
  });
});

describe('TODO', () => {
  it('spec: TODO toggle cycles', () => {
    let doc = '* Ta|sk';
    const seen: string[] = [];
    for (let i = 0; i < 3; i++) {
      doc = run(cycleTodo, doc);
      seen.push(doc);
    }
    expect(seen).toEqual(['* TODO Ta|sk', '* DONE Ta|sk', '* Ta|sk']);
    check(cycleTodo, '* Task\nbo|dy\n', '* TODO Task\nbo|dy\n');
    check(cycleTodo, 'pre|amble\n* Task\n', 'pre|amble\n* Task\n');
    check(cycleTodo, '*|', '* TODO|');
    // A word starting with TODO is not the keyword.
    check(cycleTodo, '* TODOS| list', '* TODO TODOS| list');
  });

  it('keeps priority and tags', () => {
    check(cycleTodo, '** [#A] Ta|sk :a:b:\n', '** TODO [#A] Ta|sk :a:b:\n');
    check(cycleTodo, '** TODO [#A] Ta|sk :a:b:\n', '** DONE [#A] Ta|sk :a:b:\n');
    check(cycleTodo, '** DONE [#A] Ta|sk :a:b:\n', '** [#A] Ta|sk :a:b:\n');
  });
});

describe('tags', () => {
  it('tag appended in org syntax', () => {
    check(addTag('tag'), '* To|pic\n', '* To|pic :tag:\n');
    check(addTag('tag'), '* To|pic :a:\n', '* To|pic :a:tag:\n');
    check(addTag('tag'), '* Topic :a:b:  \nbo|dy\n', '* Topic :a:b:tag:  \nbo|dy\n');
    // Already there: unchanged.
    check(addTag('a'), '* To|pic :a:\n', '* To|pic :a:\n');
    // A section field (`headingOnly`): a heading takes the tag as usual; with no
    // heading in the text it is never turned into a file-level #+filetags line.
    check(addTag('tag', { headingOnly: true }), '* To|pic\nbody\n', '* To|pic :tag:\nbody\n');
    check(addTag('tag', { headingOnly: true }), 'just a |line\n', 'just a |line\n');
    check(addTag('tag', { headingOnly: true }), '#+title: T\n|body\n', '#+title: T\n|body\n');
    // Characters outside org's tag set are removed.
    check(addTag('my tag!'), '* To|pic\n', '* To|pic :mytag:\n');
    expect(sanitizeTag('a-b c@d#e%f_g')).toBe('abc@d#e%f_g');
    expect(addTag('!!')('* T', { anchor: 0, head: 0 }).changes).toEqual([]);
    // A colon in the title is not a tag group.
    check(addTag('t'), '* At 10:3|0:\n', '* At 10:3|0: :t:\n');
  });

  it('filetags in preamble', () => {
    const drawer = ':PROPERTIES:\n:ID: 00000000-aaaa\n:END:\n';
    // Appended to an existing line.
    check(
      addTag('new'),
      `${drawer}#+title: Sample\n#+filetags: :one:\nte|xt\n* H\n`,
      `${drawer}#+title: Sample\n#+filetags: :one:new:\nte|xt\n* H\n`,
    );
    check(addTag('new'), '#+FILETAGS:|\n', '#+FILETAGS: :new:|\n');
    check(addTag('one'), '#+filetags: :one:\n|', '#+filetags: :one:\n|');
    // A new line after #+title:.
    check(
      addTag('new'),
      `${drawer}#+title: Sample\nte|xt\n`,
      `${drawer}#+title: Sample\n#+filetags: :new:\nte|xt\n`,
    );
    expect(run(addTag('new'), '#+title: Sample|')).toBe('#+title: Sample|\n#+filetags: :new:');
    check(addTag('new'), ':P:\n#+title: Sample|', ':P:\n#+title: Sample|\n#+filetags: :new:');
    // No title: after the file drawer, else at the top.
    check(addTag('new'), `${drawer}te|xt\n`, `${drawer}#+filetags: :new:\nte|xt\n`);
    check(addTag('new'), 'te|xt\n', '#+filetags: :new:\nte|xt\n');
  });
});

describe('CRLF', () => {
  it('never drops or moves a \\r and only touches the edited spot', () => {
    const doc = '#+title: T\r\n* A\r\n** B\r\nbody\r\n* C\r\n';
    const lines = (s: string) => s.split('\n');
    for (const fn of [
      headingUp,
      headingDown,
      newSiblingHeading,
      listItem,
      cycleTodo,
      addTag('x'),
    ]) {
      for (let pos = 0; pos <= doc.length; pos++) {
        const r = fn(doc, { anchor: pos, head: pos });
        const out = applyChanges(doc, r.changes);
        // Every line still ends in \r (except the final empty one).
        const ls = lines(out);
        expect(
          ls.slice(0, -1).every((l) => l.endsWith('\r') && !l.slice(0, -1).includes('\r')),
        ).toBe(true);
        // A common prefix and suffix cover everything outside the changes.
        for (const c of r.changes) {
          expect(out.startsWith(doc.slice(0, r.changes[0]?.from))).toBe(true);
          expect(out.endsWith(doc.slice(c.to))).toBe(true);
        }
        expect(r.selection.head).toBeLessThanOrEqual(out.length);
      }
    }
  });
});

describe('actions metadata', () => {
  it('lists the bar actions in order with names', () => {
    expect(ACTIONS.map((a) => a.id)).toEqual([
      'link',
      'headingDown',
      'headingUp',
      'sibling',
      'list',
      'todo',
      'tag',
      'bold',
      'italic',
      'quote',
    ]);
    expect(ACTIONS.every((a) => a.name.length > 0)).toBe(true);
    expect(shortcutText('Mod-k', true)).toBe('⌘K');
    expect(shortcutText('Mod-Alt-t', false)).toBe('Ctrl+Alt+T');
    expect(shortcutText('Alt-ArrowLeft', false)).toBe('Alt+←');
  });
});

describe('CodeMirror wrappers', () => {
  let view: EditorView | undefined;
  afterEach(() => {
    view?.destroy();
    view = undefined;
  });

  function mount(doc: string, cursor: number, extensions = [] as never[]) {
    view = new EditorView({
      parent: document.body,
      state: EditorState.create({
        doc,
        selection: EditorSelection.cursor(cursor),
        extensions: [EditorState.lineSeparator.of('\n'), ...extensions],
      }),
    });
    return view;
  }

  it('runTransform dispatches an input transaction and keeps CRLF', () => {
    const events: (string | undefined)[] = [];
    const spy = EditorView.updateListener.of((u) => {
      for (const tr of u.transactions) events.push(tr.isUserEvent('input') ? 'input' : undefined);
    });
    const v = mount('* A\r\n** To\r\n', 9, [spy as never]);
    expect(runTransform(v, headingUp)).toBe(true);
    expect(v.state.doc.toString()).toBe('* A\r\n* To\r\n');
    expect(v.state.selection.main.head).toBe(8);
    expect(events).toEqual(['input']);
  });

  it('runTransform goes through change filters (ID lock)', () => {
    const lock = EditorState.changeFilter.of(() => [0, 4]);
    const v = mount('** A\n', 4, [lock as never]);
    runTransform(v, headingUp);
    expect(v.state.doc.toString()).toBe('** A\n');
  });

  it('runTransform and the heading shortcuts do nothing on a read-only editor', () => {
    const v = mount('** A\n', 4, [
      EditorState.readOnly.of(true) as never,
      editorKeymap({ onLink: () => undefined, onSave: () => undefined }) as never,
    ]);
    expect(runTransform(v, headingUp)).toBe(true);
    expect(runAction(v, 'todo', { onLink: () => undefined })).toBe(true);
    v.contentDOM.dispatchEvent(
      new KeyboardEvent('keydown', { key: 'ArrowLeft', altKey: true, bubbles: true }),
    );
    expect(v.state.doc.toString()).toBe('** A\n');
  });

  it('keymap with `actions`: only the listed actions keep their shortcuts', () => {
    const onLink = vi.fn();
    const v = mount('** Task', 4, [
      editorKeymap({
        onLink,
        onSave: () => undefined,
        actions: ['link', 'list', 'todo', 'tag'],
      }) as never,
    ]);
    const key = (init: KeyboardEventInit) =>
      v.contentDOM.dispatchEvent(
        new KeyboardEvent('keydown', { bubbles: true, cancelable: true, ...init }),
      );
    // No heading level change; Mod-Enter is not a new sibling heading.
    key({ key: 'ArrowLeft', altKey: true });
    key({ key: 'ArrowRight', altKey: true });
    expect(v.state.doc.toString()).toBe('** Task');
    key({ key: 'Enter', ctrlKey: true });
    expect(
      v.state.doc
        .toString()
        .split('\n')
        .filter((l) => l.startsWith('*')),
    ).toEqual(['** Task']);
    // TODO and link keep theirs.
    key({ key: 't', code: 'KeyT', ctrlKey: true, altKey: true });
    expect(v.state.doc.toString().startsWith('** TODO Task')).toBe(true);
    key({ key: 'k', ctrlKey: true });
    expect(onLink).toHaveBeenCalledTimes(1);
  });

  it('keymap: shortcuts run commands and handlers', () => {
    const onLink = vi.fn();
    const onSave = vi.fn();
    const v = mount('** Task', 4, [editorKeymap({ onLink, onSave }) as never]);
    const key = (init: KeyboardEventInit) =>
      v.contentDOM.dispatchEvent(
        new KeyboardEvent('keydown', { bubbles: true, cancelable: true, ...init }),
      );
    key({ key: 'ArrowLeft', altKey: true });
    expect(v.state.doc.toString()).toBe('* Task');
    key({ key: 'ArrowRight', altKey: true });
    expect(v.state.doc.toString()).toBe('** Task');
    key({ key: 't', code: 'KeyT', ctrlKey: true, altKey: true });
    expect(v.state.doc.toString()).toBe('** TODO Task');
    key({ key: 'Enter', ctrlKey: true });
    expect(v.state.doc.toString()).toBe('** TODO Task\n** ');
    key({ key: 'k', ctrlKey: true });
    expect(onLink).toHaveBeenCalledTimes(1);
    const save = new KeyboardEvent('keydown', {
      key: 's',
      ctrlKey: true,
      bubbles: true,
      cancelable: true,
    });
    v.contentDOM.dispatchEvent(save);
    expect(onSave).toHaveBeenCalledTimes(1);
    expect(save.defaultPrevented).toBe(true);
  });

  it('runAction: link and tag call handlers, others edit', () => {
    const v = mount('* Task', 2);
    const onLink = vi.fn();
    const onTag = vi.fn();
    runAction(v, 'link', { onLink, onTag });
    runAction(v, 'tag', { onLink, onTag });
    expect(onLink).toHaveBeenCalledOnce();
    expect(onTag).toHaveBeenCalledOnce();
    runAction(v, 'todo', { onLink, onTag });
    expect(v.state.doc.toString()).toBe('* TODO Task');
  });
});

/** Runs `fn` on a text with the selection between `[` and `]` (or a cursor at `|`). */
function mark(fn: Transform, input: string): string {
  const cursor = input.indexOf('|');
  const from = cursor >= 0 ? cursor : input.indexOf('[[sel]]');
  const to = cursor >= 0 ? cursor : input.indexOf('[[/sel]]') - '[[sel]]'.length;
  const doc = input.replace('|', '').replace('[[sel]]', '').replace('[[/sel]]', '');
  const result = fn(doc, { anchor: from, head: to });
  const out = applyChanges(doc, result.changes);
  const { anchor, head } = result.selection;
  const a = Math.min(anchor, head);
  const b = Math.max(anchor, head);
  if (a === b) return `${out.slice(0, a)}|${out.slice(a)}`;
  return `${out.slice(0, a)}[[sel]]${out.slice(a, b)}[[/sel]]${out.slice(b)}`;
}
const s = (text: string) => `[[sel]]${text}[[/sel]]`;

describe.each([
  ['bold', bold, '*'],
  ['italic', italic, '/'],
])('%s', (_name, fn, m) => {
  it('wraps a selection and unwraps it again, byte for byte', () => {
    for (const nl of ['\n', '\r\n']) {
      const plain = `* T${nl}Water ${s('early')} today.${nl}`;
      const wrapped = `* T${nl}Water ${m}${s('early')}${m} today.${nl}`;
      expect(mark(fn, plain)).toBe(wrapped);
      expect(mark(fn, wrapped)).toBe(plain);
    }
  });

  it('unwraps when the markers are selected too', () => {
    expect(mark(fn, `a ${s(`${m}b c${m}`)} d`)).toBe(`a ${s('b c')} d`);
  });

  it('inserts a pair at the cursor, and removes it again', () => {
    expect(mark(fn, 'a |')).toBe(`a ${m}|${m}`);
    expect(mark(fn, `a ${m}|${m}`)).toBe('a |');
    expect(mark(fn, '|')).toBe(`${m}|${m}`);
    expect(mark(fn, `${m}|${m}`)).toBe('|');
  });

  it('unwraps the word the cursor is in', () => {
    expect(mark(fn, `a ${m}fro|st${m} b`)).toBe('a fro|st b');
  });

  it('keeps outer spaces, stars, keywords, bullets and tags outside', () => {
    expect(mark(fn, `a${s(' b ')}c`)).toBe(`a ${m}${s('b')}${m} c`);
    expect(mark(fn, s('** TODO Plot :garden:'))).toBe(`** TODO ${m}${s('Plot')}${m} :garden:`);
    expect(mark(fn, s('- [ ] seed'))).toBe(`- [ ] ${m}${s('seed')}${m}`);
  });

  it('marks each selected line on its own, and unmarks them together', () => {
    const plain = `${s('- one\n- two')}\n`;
    const wrapped = `- ${m}${s(`one${m}\n- ${m}two`)}${m}\n`;
    expect(mark(fn, plain)).toBe(wrapped);
    expect(mark(fn, wrapped)).toBe(`- ${s('one\n- two')}\n`);
  });
});

describe('emphasis is not fooled by other markers', () => {
  it('a slash in a URL is not italic', () => {
    expect(mark(italic, 'https://exa|mple.org/a')).toBe('https://exa/|/mple.org/a');
  });
  it('a selection cutting into two spans makes one, with no stray markers', () => {
    expect(mark(bold, `*a${s('aa* x *bb')}b*`)).toBe(`*${s('aaa x bbb')}*`);
    expect(mark(bold, s('*a* and *b*'))).toBe(`*${s('a and b')}*`);
    expect(mark(italic, `/a${s('a/ x')} y`)).toBe(`/${s('aa x')}/ y`);
    expect(mark(italic, `y ${s('x /a')}a/`)).toBe(`y /${s('x aa')}/`);
  });
});

describe('block quote', () => {
  it('quotes the selected lines and takes the quote off again, byte for byte', () => {
    for (const nl of ['\n', '\r\n']) {
      for (const end of [nl, '']) {
        const plain = `* T${nl}Water early.${nl}Then mulch.${end}`;
        const at = plain.indexOf('Water');
        const sel = { anchor: at, head: plain.indexOf('mulch') };
        const on = blockQuote(plain, sel);
        const quoted = applyChanges(plain, on.changes);
        expect(quoted).toBe(
          `* T${nl}#+begin_quote${nl}Water early.${nl}Then mulch.${nl}#+end_quote${end}`,
        );
        const off = blockQuote(quoted, on.selection);
        expect(applyChanges(quoted, off.changes)).toBe(plain);
        expect(off.selection).toEqual(sel);
      }
    }
  });

  it('on an empty line leaves the cursor inside', () => {
    expect(mark(blockQuote, 'a\n|')).toBe('a\n#+begin_quote\n|\n#+end_quote');
  });

  it('on a heading goes below it and its planning and drawer', () => {
    expect(mark(blockQuote, '* T|')).toBe('* T\n#+begin_quote\n|\n#+end_quote');
    expect(mark(blockQuote, '* T|\n:PROPERTIES:\n:ID: x\n:END:\nbody\n')).toBe(
      '* T\n:PROPERTIES:\n:ID: x\n:END:\n#+begin_quote\n|\n#+end_quote\nbody\n',
    );
  });

  it('never goes around a heading in the selection', () => {
    expect(mark(blockQuote, `${s('* A\none\n** B\ntwo')}\n`)).toContain(
      `* A\n#+begin_quote\n${s('one')}\n#+end_quote\n** B\ntwo\n`,
    );
  });

  it('a selection ending at a line start leaves that line out', () => {
    expect(mark(blockQuote, `${s('one\n')}two`)).toContain('#+end_quote\ntwo');
  });

  it('takes a whole other block with it', () => {
    expect(mark(blockQuote, '#+begin_src\nx|\n#+end_src\n')).toContain(
      '#+begin_quote\n#+begin_src\n',
    );
  });

  it('never widens over a heading to close another block', () => {
    expect(mark(blockQuote, '#+begin_src\ncode|\n* B\nmore\n#+end_src\n')).toBe(
      '#+begin_src\n#+begin_quote\ncode|\n#+end_quote\n* B\nmore\n#+end_src\n',
    );
  });

  it('toggles off from a marker line', () => {
    expect(mark(blockQuote, '#+BEGIN_QUOTE|\nq\n#+END_QUOTE\n')).toBe('|q\n');
  });
});

describe('a new entry (behind a virtual heading)', () => {
  const at = (fn: Transform, input: string, level = 2) => mark(behindHeading(fn, level), input);
  it('TODO and tag go on the first line, a list item below it', () => {
    expect(at(cycleTodo, 'Frogs|')).toBe('TODO Frogs|');
    expect(at(addTag('pond'), 'Frogs|')).toBe('Frogs :pond:|');
    expect(at(listItem, 'Frogs|')).toBe('Frogs\n- |');
  });
  it('a new sibling is at the entry level, H− on a body line makes a child', () => {
    expect(at(newSiblingHeading, 'Frogs|')).toBe('Frogs\n** |');
    expect(at(headingDown, 'Frogs\nspawn|')).toBe('Frogs\n*** spawn|');
  });
  it('the first line keeps its level', () => {
    expect(at(headingDown, 'Frogs|')).toBe('Frogs|');
    expect(at(headingUp, 'Frogs|')).toBe('Frogs|');
  });
});

it('offline drops only the link', () => {
  expect(OFFLINE_ACTIONS).toEqual(ACTIONS.map((a) => a.id).slice(1));
});
