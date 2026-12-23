/** @vitest-environment jsdom */
import { Profiler } from 'react';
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
  describe('anchored to the keyboard (transform, no state)', () => {
    const lift = () => bar().style.transform;
    const frame = () => act(() => void vi.advanceTimersByTime(16));

    beforeEach(() => {
      vi.useFakeTimers({ toFake: ['requestAnimationFrame', 'cancelAnimationFrame'] });
    });
    afterEach(() => {
      vi.useRealTimers();
    });

    it('sits at the layout bottom and is lifted by a transform, never `bottom`', () => {
      render(<AccessoryBar onAction={() => undefined} />);
      expect(bar().className).toContain('fixed');
      expect(bar().className).toContain('bottom-0');
      expect(bar().style.bottom).toBe('');
      expect(lift()).toBe('');
      // Keyboard opens: the visual viewport is 336px shorter.
      act(() => vv.set(464));
      frame();
      expect(lift()).toBe('translate3d(0px, -336px, 0px)');
      // The page scrolls inside the visual viewport (iOS).
      act(() => vv.scrollTo(100));
      frame();
      expect(lift()).toBe('translate3d(0px, -236px, 0px)');
      expect(bar().style.bottom).toBe('');
      act(() => vv.set(800, 0));
      frame();
      expect(lift()).toBe('');
    });

    it('safe-area padding follows the keyboard, not the pan', () => {
      render(<AccessoryBar onAction={() => undefined} />);
      expect(bar().style.paddingBottom).toBe('env(safe-area-inset-bottom, 0px)');
      act(() => vv.set(464));
      frame();
      expect(bar().style.paddingBottom).toBe('');
      // A pan that brings the visual viewport's bottom to the layout's: still no padding.
      act(() => vv.scrollTo(336));
      frame();
      expect(lift()).toBe('');
      expect(bar().style.paddingBottom).toBe('');
    });

    it('a pan re-renders nothing and writes once per frame, however many events', () => {
      let renders = 0;
      render(
        <Profiler id="bar" onRender={() => (renders += 1)}>
          <AccessoryBar onAction={() => undefined} />
        </Profiler>,
      );
      act(() => vv.set(464));
      frame();
      const base = renders;
      const writes = vi.spyOn(bar().style, 'transform', 'set');
      act(() => {
        for (let y = 1; y <= 60; y += 1) vv.scrollTo(y);
      });
      expect(writes).not.toHaveBeenCalled(); // nothing lands before the frame
      frame();
      expect(writes).toHaveBeenCalledTimes(1);
      expect(lift()).toBe('translate3d(0px, -276px, 0px)');
      expect(renders).toBe(base);
    });

    it('keeps reading each frame until it settles, with no further event', () => {
      render(<AccessoryBar onAction={() => undefined} />);
      act(() => vv.set(464));
      frame();
      act(() => vv.scrollTo(50));
      frame();
      // The viewport drifts once more (momentum) without firing an event.
      vv.offsetTop = 80;
      frame();
      expect(lift()).toBe('translate3d(0px, -256px, 0px)');
      // Once still for a few frames the watch stops: nothing is left to run.
      frame();
      frame();
      frame();
      frame();
      expect(vi.getTimerCount()).toBe(0);
    });

    it('a drift two frames after a change is still picked up (a change restarts the watch)', () => {
      render(<AccessoryBar onAction={() => undefined} />);
      act(() => vv.set(464));
      frame();
      act(() => vv.scrollTo(50));
      frame();
      frame();
      frame();
      vv.offsetTop = 80;
      frame();
      expect(lift()).toBe('translate3d(0px, -256px, 0px)');
    });

    it('a viewport scroll or a window resize wakes a bar that had settled', () => {
      render(<AccessoryBar onAction={() => undefined} />);
      act(() => vv.set(464));
      for (let i = 0; i < 6; i += 1) frame();
      expect(vi.getTimerCount()).toBe(0);
      act(() => vv.scrollTo(60));
      frame();
      expect(lift()).toBe('translate3d(0px, -276px, 0px)');
      for (let i = 0; i < 6; i += 1) frame();
      expect(vi.getTimerCount()).toBe(0);
      vv.offsetTop = 10;
      act(() => void window.dispatchEvent(new Event('resize')));
      frame();
      expect(lift()).toBe('translate3d(0px, -326px, 0px)');
    });

    it('stops listening and cancels its frame on unmount', () => {
      const { unmount } = render(<AccessoryBar onAction={() => undefined} />);
      act(() => vv.scrollTo(10));
      unmount();
      expect(vi.getTimerCount()).toBe(0);
      expect(() => act(() => vv.scrollTo(20))).not.toThrow();
    });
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

  describe('restsOnTabBar (Quick Add composer with no `end`, journal-today "pinned just above the tab bar")', () => {
    /** The literal `bottom-0` utility, not `lg:bottom-0`'s own copy of the token. */
    const tokens = () => bar().className.split(/\s+/);

    it('rests just above the tab bar while no keyboard is up', () => {
      render(<AccessoryBar onAction={() => undefined} restsOnTabBar />);
      expect(tokens()).toContain('bottom-[calc(var(--tabbar-height)+env(safe-area-inset-bottom))]');
      expect(tokens()).not.toContain('bottom-0');
    });

    it('drops to the literal bottom once a real on-screen keyboard opens', () => {
      render(<AccessoryBar onAction={() => undefined} restsOnTabBar />);
      act(() => vv.set(464)); // 336px shorter: well past the 150px threshold
      expect(tokens()).toContain('bottom-0');
      expect(tokens()).not.toContain(
        'bottom-[calc(var(--tabbar-height)+env(safe-area-inset-bottom))]',
      );
    });

    it('rests on the tab bar again once the keyboard closes', () => {
      render(<AccessoryBar onAction={() => undefined} restsOnTabBar />);
      act(() => vv.set(464));
      expect(tokens()).toContain('bottom-0');
      act(() => vv.set(800));
      expect(tokens()).toContain('bottom-[calc(var(--tabbar-height)+env(safe-area-inset-bottom))]');
    });

    it('with no restsOnTabBar and no end, the bar always sits at the literal bottom', () => {
      render(<AccessoryBar onAction={() => undefined} />);
      expect(tokens()).toContain('bottom-0');
      expect(tokens()).not.toContain(
        'bottom-[calc(var(--tabbar-height)+env(safe-area-inset-bottom))]',
      );
      act(() => vv.set(464));
      expect(tokens()).toContain('bottom-0');
    });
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
