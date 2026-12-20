/** @vitest-environment jsdom */
import { act, cleanup, fireEvent, render, renderHook, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { installDialogPolyfill } from '../test-utils';
import { EditorSelection, EditorState } from '@codemirror/state';
import { EditorView } from '@codemirror/view';
import {
  ACCESSORY_BAR_HEIGHT,
  AccessoryBar,
  cursorAboveBar,
  useKeyboardOpen,
} from './AccessoryBar';
import { ACTIONS } from './commands';
import { InlineToolbar } from './InlineToolbar';
import { LinkPicker } from './LinkPicker';
import { TagPrompt } from './TagPrompt';

/** A controllable `window.visualViewport` (jsdom has none). */
class FakeVisualViewport extends EventTarget {
  height = 800;
  offsetTop = 0;
  set(height: number, offsetTop = 0) {
    this.height = height;
    this.offsetTop = offsetTop;
    this.dispatchEvent(new Event('resize'));
  }
  scrollTo(offsetTop: number) {
    this.offsetTop = offsetTop;
    this.dispatchEvent(new Event('scroll'));
  }
}

let vv: FakeVisualViewport;
let coarse = false;
let restoreDialog: () => void;

beforeEach(() => {
  vv = new FakeVisualViewport();
  Object.defineProperty(window, 'visualViewport', { value: vv, configurable: true });
  Object.defineProperty(window, 'innerHeight', { value: 800, configurable: true });
  coarse = false;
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
});

const bar = () => screen.getByRole('toolbar', { name: 'Formatting' });

describe('AccessoryBar', () => {
  it('follows visualViewport', () => {
    render(<AccessoryBar onAction={() => undefined} />);
    expect(bar().className).toContain('fixed');
    expect(bar().style.bottom).toBe('0px');
    // Keyboard opens: the visual viewport is 336px shorter.
    act(() => vv.set(464));
    expect(bar().style.bottom).toBe('336px');
    // The page scrolls inside the visual viewport (iOS).
    act(() => vv.scrollTo(100));
    expect(bar().style.bottom).toBe('236px');
    act(() => vv.set(800, 0));
    expect(bar().style.bottom).toBe('0px');
  });

  it('44px targets', () => {
    render(<AccessoryBar onAction={() => undefined} />);
    const buttons = screen.getAllByRole('button');
    expect(buttons).toHaveLength(7);
    expect(buttons.map((b) => b.getAttribute('aria-label'))).toEqual(ACTIONS.map((a) => a.name));
    for (const b of buttons) {
      // min-h-11 / min-w-11 are 2.75rem = 44px.
      expect(b.className).toMatch(/\bmin-h-11\b/);
      expect(b.className).toMatch(/\bmin-w-11\b/);
    }
  });

  it('buttons keep editor focus', async () => {
    const onAction = vi.fn();
    render(
      <>
        <textarea aria-label="Editor" />
        <AccessoryBar onAction={onAction} />
      </>,
    );
    const editor = screen.getByLabelText('Editor');
    editor.focus();
    for (const b of screen.getAllByRole('button')) {
      expect(fireEvent.pointerDown(b)).toBe(false);
      expect(fireEvent.mouseDown(b)).toBe(false);
    }
    await userEvent.click(screen.getByRole('button', { name: 'H+, heading level up' }));
    expect(document.activeElement).toBe(editor);
    expect(onAction).toHaveBeenCalledWith('headingUp');
  });

  it('useKeyboardOpen: coarse pointer or a viewport 150px shorter', () => {
    const { result, rerender } = renderHook(() => useKeyboardOpen());
    expect(result.current).toBe(false);
    act(() => vv.set(700));
    expect(result.current).toBe(false);
    act(() => vv.set(650));
    expect(result.current).toBe(true);
    act(() => vv.set(800));
    expect(result.current).toBe(false);
    coarse = true;
    act(() => vv.set(800));
    rerender();
    expect(result.current).toBe(true);
  });
});

describe('cursorAboveBar', () => {
  it('cursor scrolled above bar', () => {
    let scrolls = 0;
    const doc = Array.from({ length: 200 }, (_, i) => `line ${i}`).join('\n');
    const view = new EditorView({
      parent: document.body,
      state: EditorState.create({
        doc,
        selection: EditorSelection.cursor(doc.length),
        extensions: [
          cursorAboveBar(),
          EditorView.updateListener.of((u) => {
            scrolls += u.transactions.filter((tr) => tr.scrollIntoView).length;
          }),
        ],
      }),
    });
    expect(view.state.facet(EditorView.scrollMargins).map((f) => f(view))).toEqual([
      { bottom: ACCESSORY_BAR_HEIGHT },
    ]);
    view.focus();
    expect(view.hasFocus).toBe(true);
    act(() => vv.set(464));
    expect(scrolls).toBe(1);
    view.contentDOM.blur();
    act(() => vv.set(800));
    expect(scrolls).toBe(1);
    view.destroy();
  });

  it('a pan or a same-height resize does not scroll again; a height change does', () => {
    let scrolls = 0;
    const doc = Array.from({ length: 200 }, (_, i) => `line ${i}`).join('\n');
    const view = new EditorView({
      parent: document.body,
      state: EditorState.create({
        doc,
        selection: EditorSelection.cursor(doc.length),
        extensions: [
          cursorAboveBar(),
          EditorView.updateListener.of((u) => {
            scrolls += u.transactions.filter((tr) => tr.scrollIntoView).length;
          }),
        ],
      }),
    });
    view.focus();
    act(() => vv.set(464));
    expect(scrolls).toBe(1);
    const margin = () => view.state.facet(EditorView.scrollMargins).map((f) => f(view));
    expect(margin()).toEqual([{ bottom: ACCESSORY_BAR_HEIGHT + 336 }]);
    for (let top = 10; top <= 120; top += 10) act(() => vv.scrollTo(top));
    act(() => vv.set(464, 120));
    expect(scrolls).toBe(1);
    // The margin does not chase the pan either.
    expect(margin()).toEqual([{ bottom: ACCESSORY_BAR_HEIGHT + 336 }]);
    // The keyboard changing height still brings the cursor back.
    act(() => vv.set(420, 120));
    expect(scrolls).toBe(2);
    view.destroy();
  });

  it('no bar over the text (barHeight 0): no scroll margin, the cursor still follows the keyboard', () => {
    let scrolls = 0;
    const doc = 'line';
    const view = new EditorView({
      parent: document.body,
      state: EditorState.create({
        doc,
        selection: EditorSelection.cursor(doc.length),
        extensions: [
          cursorAboveBar(0),
          EditorView.updateListener.of((u) => {
            scrolls += u.transactions.filter((tr) => tr.scrollIntoView).length;
          }),
        ],
      }),
    });
    expect(view.state.facet(EditorView.scrollMargins)).toEqual([]);
    view.focus();
    act(() => vv.set(464));
    expect(scrolls).toBe(1);
    view.destroy();
  });
});

describe('InlineToolbar', () => {
  it('same seven actions with shortcut tooltips', () => {
    const onAction = vi.fn();
    render(<InlineToolbar onAction={onAction} />);
    const buttons = screen.getAllByRole('button');
    expect(buttons).toHaveLength(7);
    expect(screen.getByRole('button', { name: 'Toggle TODO' }).title).toBe(
      'Toggle TODO (Ctrl+Alt+T)',
    );
    expect(screen.getByRole('button', { name: 'Insert link' }).title).toBe('Insert link (Ctrl+K)');
    fireEvent.click(screen.getByRole('button', { name: 'New sibling heading' }));
    expect(onAction).toHaveBeenCalledWith('sibling');
  });
});

describe('sheets', () => {
  it('link picker opens with the query in its field', () => {
    render(
      <LinkPicker
        open
        initialQuery="comp"
        nodes={[]}
        related={[]}
        onPick={() => undefined}
        onClose={() => undefined}
      />,
    );
    expect(screen.getByRole('combobox', { name: 'Search titles and aliases' })).toHaveProperty(
      'value',
      'comp',
    );
  });

  it('tag prompt filters existing tags and allows free entry', async () => {
    const onPick = vi.fn();
    render(
      <TagPrompt
        open
        tags={['garden', 'compost', 'reading']}
        onPick={onPick}
        onClose={() => undefined}
      />,
    );
    expect(screen.getAllByRole('button', { name: /^:/ })).toHaveLength(3);
    const field = screen.getByLabelText('Tag');
    await userEvent.type(field, 'co');
    expect(screen.getAllByRole('button', { name: /^:/ }).map((b) => b.textContent)).toEqual([
      ':compost:',
    ]);
    await userEvent.click(screen.getByRole('button', { name: ':compost:' }));
    expect(onPick).toHaveBeenLastCalledWith('compost');
    await userEvent.clear(field);
    await userEvent.type(field, 'new idea{Enter}');
    expect(onPick).toHaveBeenLastCalledWith('newidea');
  });
});
