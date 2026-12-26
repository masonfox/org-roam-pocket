/** @vitest-environment jsdom */
/**
 * The section field on a phone: edited in place, with its toolbar, Cancel and
 * Save in one bar on the keyboard, Save the rightmost action.
 * (Real layout is in e2e/section-toolbar.spec.ts; jsdom has none.) In-memory
 * API; the field is the real lazy SectionEditor under a note's read view.
 */
import { EditorView } from '@codemirror/view';
import { act, cleanup, fireEvent, renderHook, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import type { NoteResponse, NotesApi } from '../api/client';
import { useKeyboardUp } from '../editor/keyboard';
import { installDialogPolyfill, renderWithQuery as render } from '../test-utils';
import { buildLookup } from '../read/lookup';
import { NoteScreen } from '../read/NoteScreen';
import { NOTE } from '../read/note-fixture';

class FakeVisualViewport extends EventTarget {
  height = 800;
  offsetTop = 0;
  set(height: number, offsetTop = 0) {
    this.height = height;
    this.offsetTop = offsetTop;
    this.dispatchEvent(new Event('resize'));
  }
}

let vv: FakeVisualViewport;
let coarse: boolean;
let restoreDialog: () => void;

beforeAll(() => {
  const rect = () => ({ x: 0, y: 0, top: 0, left: 0, right: 0, bottom: 0, width: 0, height: 0 });
  Range.prototype.getClientRects = () => [] as unknown as DOMRectList;
  Range.prototype.getBoundingClientRect = () => rect() as DOMRect;
});
beforeEach(() => {
  localStorage.clear();
  vv = new FakeVisualViewport();
  Object.defineProperty(window, 'visualViewport', { value: vv, configurable: true });
  Object.defineProperty(window, 'innerHeight', { value: 800, configurable: true });
  coarse = true;
  window.matchMedia = ((query: string) => ({
    matches: query.includes('coarse') ? coarse : false,
    media: query,
    addEventListener: () => undefined,
    removeEventListener: () => undefined,
  })) as unknown as typeof window.matchMedia;
  restoreDialog = installDialogPolyfill();
});
afterEach(() => {
  cleanup();
  restoreDialog();
  vi.restoreAllMocks();
});

const WAIT = { timeout: 4000 };
const api: NotesApi = {
  getIndex: () => Promise.reject(new Error('unused')),
  search: () => Promise.reject(new Error('unused')),
  createNote: () => Promise.reject(new Error('unused')),
  getNote: () => Promise.resolve(NOTE as NoteResponse),
  saveNote: () => Promise.reject(new Error('unused')),
};

async function openField() {
  render(
    <NoteScreen
      id={NOTE.id}
      api={api}
      lookup={buildLookup({ nodes: [NOTE] })}
      onOpen={() => undefined}
    />,
  );
  await screen.findByRole('heading', { level: 1, name: NOTE.title });
  const user = userEvent.setup();
  await user.click(screen.getByRole('button', { name: 'Edit “Plants”' }));
  const content = await screen.findByRole('textbox', { name: 'Edit “Plants”' }, WAIT);
  return { user, content, form: content.closest('form') as HTMLFormElement };
}

const bar = () => document.querySelector('[data-accessory-bar]') as HTMLElement;
const follows = (a: Node, b: Node) =>
  !!(a.compareDocumentPosition(b) & Node.DOCUMENT_POSITION_FOLLOWING);

describe('the section field on a phone', () => {
  it('one bar, keyboard up or down: the four actions, then Cancel and Save, after the text', async () => {
    const { content, form } = await openField();
    for (const height of [800, 464]) {
      act(() => vv.set(height));
      expect(form.contains(bar())).toBe(true);
      expect(document.querySelectorAll('[data-accessory-bar]')).toHaveLength(1);
      const toolbar = screen.getByRole('toolbar', { name: 'Formatting' });
      expect(bar().contains(toolbar)).toBe(true);
      expect(toolbar.querySelectorAll('button')).toHaveLength(4);
      expect(
        [...bar().querySelectorAll('button')]
          .slice(4)
          .map((b) => b.getAttribute('aria-label') ?? b.textContent),
      ).toEqual(['Full screen', 'Cancel', 'Save']);
      expect(follows(content, bar())).toBe(true);
    }
  });

  it('rests on the tab bar with the keyboard down, on the keyboard with it up', async () => {
    await openField();
    expect(bar().className).toContain('bottom-[calc(var(--tabbar-height)');
    act(() => vv.set(464));
    expect(bar().className.split(/\s+/u)).toContain('bottom-0');
  });

  it('a press on Cancel or Save never takes the focus from the text', async () => {
    await openField();
    for (const name of ['Cancel', 'Save']) {
      const button = screen.getByRole('button', { name });
      expect(fireEvent.pointerDown(button)).toBe(false);
      expect(fireEvent.mouseDown(button)).toBe(false);
    }
  });

  it('nothing about the field changes with the keyboard or the focus', async () => {
    const { content, form } = await openField();
    const host = form.querySelector('[data-editor]') as HTMLElement;
    const resting = [form.className, form.getAttribute('style'), host.className];
    const view = EditorView.findFromDOM(content as HTMLElement);
    act(() => vv.set(464));
    (content as HTMLElement).focus();
    expect([form.className, form.getAttribute('style'), host.className]).toEqual(resting);
    expect(EditorView.findFromDOM(content as HTMLElement)).toBe(view);
  });

  it('the heading line and its stars are marked, the text untouched', async () => {
    const { content } = await openField();
    const first = content.querySelector('.cm-line') as HTMLElement;
    expect(first.classList.contains('cm-section-heading')).toBe(true);
    const stars = first.querySelector('.cm-section-stars') as HTMLElement;
    expect(stars.textContent).toMatch(/^\*+ $/u);
    const view = EditorView.findFromDOM(content as HTMLElement) as EditorView;
    expect(view.state.doc.line(1).text.startsWith(stars.textContent ?? '?')).toBe(true);
  });

  it('the heading level follows the first line as it is typed', async () => {
    const { content, form } = await openField();
    const level = () => form.style.getPropertyValue('--section-level');
    const view = EditorView.findFromDOM(content as HTMLElement) as EditorView;
    const before = Number(level());
    expect(before).toBe(view.state.doc.line(1).text.indexOf(' '));
    act(() => view.dispatch({ changes: { from: 0, insert: '**' } }));
    expect(Number(level())).toBe(before + 2);
  });

  it('room under the page for the bar and the keyboard, given back on close', async () => {
    const { user } = await openField();
    act(() => vv.set(464));
    expect(document.body.style.paddingBottom).toBe(`${336 + 53 + 16}px`);
    await user.click(screen.getByRole('button', { name: 'Cancel' }));
    expect(document.body.style.paddingBottom).toBe('');
  });

  it('stays mounted when the text loses the focus (a picker or the tag prompt has it)', async () => {
    const { content } = await openField();
    act(() => vv.set(464));
    (content as HTMLElement).focus();
    (content as HTMLElement).blur();
    expect(screen.getByRole('toolbar', { name: 'Formatting' })).toBeTruthy();
  });

  it('a desktop (no keyboard, fine pointer) keeps the inline toolbar above the field and no bar', async () => {
    coarse = false;
    const { content, form } = await openField();
    const inline = document.querySelector('[data-inline-toolbar]') as HTMLElement;
    expect(follows(inline, content)).toBe(true);
    expect(bar()).toBeNull();
    expect(follows(content, form.querySelector('[data-section-actions]') as Node)).toBe(true);
    expect(document.body.style.paddingBottom).toBe('');
  });
});

describe('visual viewport hooks', () => {
  it('useKeyboardUp: only a visual viewport 150px or more shorter counts, whatever the pointer', () => {
    coarse = false;
    const { result } = renderHook(() => useKeyboardUp());
    expect(result.current).toBe(false);
    act(() => vv.set(700));
    expect(result.current).toBe(false);
    act(() => vv.set(650));
    expect(result.current).toBe(true);
    act(() => vv.set(800));
    expect(result.current).toBe(false);
  });
});
