/** @vitest-environment jsdom */
/**
 * The section field's toolbar on a phone: docked in the card under the text,
 * the card fixed above the keyboard while it is up, Save the rightmost action.
 * (Real layout is in e2e/section-toolbar.spec.ts; jsdom has none.) In-memory
 * API; the field is the real lazy SectionEditor under a note's read view.
 */
import { EditorView } from '@codemirror/view';
import { act, cleanup, render as plainRender, renderHook, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import type { NoteResponse, NotesApi } from '../api/client';
import { DockedToolbar } from '../editor/DockedToolbar';
import { SECTION_ACTIONS } from '../editor/commands';
import { useKeyboardUp, useVisualViewportBox } from '../editor/keyboard';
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

describe('docked toolbar in the section card', () => {
  it('keyboard up: the card is fixed to the visual viewport (offsetTop + 8, height - 16)', async () => {
    const { form } = await openField();
    expect(form.hasAttribute('data-section-editor-fixed')).toBe(false);
    act(() => vv.set(464, 120));
    expect(form.hasAttribute('data-section-editor-fixed')).toBe(true);
    expect(form.style.top).toContain('128px');
    expect(form.style.height).toContain('448px');
    // The browser's form bar is outside the visual viewport: a shorter one, the same arithmetic.
    act(() => vv.set(418, 120));
    expect(form.style.height).toContain('402px');
    // Keyboard down: back in the page.
    act(() => vv.set(800, 0));
    expect(form.hasAttribute('data-section-editor-fixed')).toBe(false);
    expect(form.style.top).toBe('');
  });

  it('the toolbar is inside the card, after the text and before Cancel and Save, keyboard up or down', async () => {
    const { content, form } = await openField();
    for (const height of [800, 464]) {
      act(() => vv.set(height));
      const toolbar = screen.getByRole('toolbar', { name: 'Formatting' });
      expect(form.contains(toolbar)).toBe(true);
      expect(toolbar.hasAttribute('data-docked-toolbar')).toBe(true);
      expect(document.querySelector('[data-accessory-bar]')).toBeNull();
      const order = (a: Node, b: Node) =>
        !!(a.compareDocumentPosition(b) & Node.DOCUMENT_POSITION_FOLLOWING);
      expect(order(content, toolbar)).toBe(true);
      expect(order(toolbar, screen.getByRole('button', { name: 'Cancel' }))).toBe(true);
    }
  });

  it('stays mounted when the text loses the focus (a picker or the tag prompt has it)', async () => {
    const { content } = await openField();
    act(() => vv.set(464));
    (content as HTMLElement).focus();
    (content as HTMLElement).blur();
    expect(screen.getByRole('toolbar', { name: 'Formatting' })).toBeTruthy();
  });

  it('Cancel comes before Save in the DOM, so Save is the rightmost action', async () => {
    const { form } = await openField();
    const labels = [...form.querySelectorAll('[data-section-actions] button')].map(
      (b) => b.textContent,
    );
    expect(labels).toEqual(['Cancel', 'Save']);
  });

  it('a desktop (no keyboard, fine pointer) keeps the inline toolbar above the field', async () => {
    coarse = false;
    const { form } = await openField();
    expect(form.hasAttribute('data-section-editor-fixed')).toBe(false);
    expect(document.querySelector('[data-inline-toolbar]')).toBeTruthy();
    expect(document.querySelector('[data-docked-toolbar]')).toBeNull();
  });

  it('typing still reaches the editor (the field is the same view while the card goes fixed)', async () => {
    const { content } = await openField();
    const view = EditorView.findFromDOM(content as HTMLElement) as EditorView;
    act(() => vv.set(464));
    expect(EditorView.findFromDOM(content as HTMLElement)).toBe(view);
  });
});

describe('the slot that keeps the card in place while it is fixed', () => {
  let resize: (() => void) | undefined;
  let height = 300;
  beforeEach(() => {
    height = 300;
    resize = undefined;
    vi.stubGlobal(
      'ResizeObserver',
      class {
        constructor(cb: () => void) {
          resize = cb;
        }
        observe() {
          resize?.();
        }
        disconnect(): void {
          resize = undefined;
        }
      },
    );
    Object.defineProperty(HTMLElement.prototype, 'offsetHeight', {
      configurable: true,
      get: () => height,
    });
  });
  afterEach(() => {
    vi.unstubAllGlobals();
    // @ts-expect-error test-only: remove the stub getter
    delete HTMLElement.prototype.offsetHeight;
  });

  it('holds the in-page height of the card while it is fixed', async () => {
    const { form } = await openField();
    const slot = form.parentElement as HTMLElement;
    expect(slot.hasAttribute('data-section-editor-slot')).toBe(true);
    expect(slot.style.minHeight).toBe('');
    act(() => vv.set(464));
    // The card is now 448px tall and fixed; the slot keeps the 300px it had in the page.
    height = 448;
    act(() => resize?.());
    expect(slot.style.minHeight).toBe('300px');
    // Back in the page: the slot lets go.
    act(() => vv.set(800));
    expect(slot.style.minHeight).toBe('');
  });

  it('a field opened with the keyboard already up still gets a slot', async () => {
    act(() => vv.set(464));
    const { form } = await openField();
    expect(form.hasAttribute('data-section-editor-fixed')).toBe(true);
    expect((form.parentElement as HTMLElement).style.minHeight).toBe('300px');
  });
});

describe('the footer is not re-parented when the toolbar docks or undocks', () => {
  it('Cancel stays the same element (a conflict hides the toolbar while focus is on it)', async () => {
    coarse = false;
    const { form } = await openField();
    const cancel = form.querySelector('[data-section-actions] button');
    coarse = true;
    act(() => vv.set(800));
    expect(document.querySelector('[data-docked-toolbar]')).toBeTruthy();
    expect(form.querySelector('[data-section-actions] button')).toBe(cancel);
  });
});

describe('DockedToolbar', () => {
  it('four equal columns, 44px targets, same role and name as the accessory bar', () => {
    const onAction = vi.fn();
    plainRender(<DockedToolbar onAction={onAction} actions={SECTION_ACTIONS} />);
    const bar = screen.getByRole('toolbar', { name: 'Formatting' });
    const buttons = [...bar.querySelectorAll('button')];
    expect(buttons.map((b) => b.getAttribute('aria-label'))).toEqual([
      'Insert link',
      'List item',
      'Toggle TODO',
      'Add tag',
    ]);
    for (const b of buttons) {
      expect(b.className).toContain('flex-1');
      expect(b.className).toContain('min-h-11');
    }
  });

  it('offline: the link button is left out and three equal columns remain', () => {
    plainRender(
      <DockedToolbar
        onAction={() => undefined}
        actions={SECTION_ACTIONS.filter((a) => a !== 'link')}
      />,
    );
    const buttons = [...screen.getByRole('toolbar').querySelectorAll('button')];
    expect(buttons).toHaveLength(3);
    expect(buttons.every((b) => b.className.includes('flex-1'))).toBe(true);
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

  it('useVisualViewportBox follows the height and the offset from the top', () => {
    const { result } = renderHook(() => useVisualViewportBox());
    expect(result.current).toEqual({ height: 800, offsetTop: 0 });
    act(() => vv.set(464, 52));
    expect(result.current).toEqual({ height: 464, offsetTop: 52 });
  });
});
