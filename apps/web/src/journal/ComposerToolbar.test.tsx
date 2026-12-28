/** @vitest-environment jsdom */
/**
 * The composers' formatting toolbar on a phone: the editor's accessory bar
 * over a plain textarea (Quick Add and the subtopic field share it). Real
 * layout is in e2e/composer-toolbar.spec.ts; jsdom has none.
 */
import { act, cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { useRef, useState } from 'react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { ACTIONS } from '../editor/commands';
import type { IndexSnapshot, NotesApi } from '../api/client';
import { installDialogPolyfill } from '../test-utils';
import ComposerToolbar from './ComposerToolbar';

class FakeVisualViewport extends EventTarget {
  height = 800;
  offsetTop = 0;
  set(height: number) {
    this.height = height;
    this.dispatchEvent(new Event('resize'));
  }
}

let vv: FakeVisualViewport;
let coarse: boolean;
let restoreDialog: () => void;

beforeEach(() => {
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

const INDEX: IndexSnapshot = {
  rev: 'r1',
  builtAt: '2026-12-20T00:00:00Z',
  nodes: [
    {
      id: 'plants-id',
      title: 'Plants',
      aliases: [],
      file: 'plants.org',
      level: 0,
      olp: null,
      tags: ['garden'],
      type: 'note',
    },
  ],
  links: [],
};

/** Never called here: creating is in create-from-picker.test.tsx. */
const API = {} as NotesApi;

/** Quick Add's shape: a controlled textarea with the toolbar next to it, the way TodayScreen mounts it. */
function Host({
  initial = '',
  readOnly = false,
  index = INDEX,
  withToolbar = true,
}: {
  initial?: string;
  readOnly?: boolean;
  index?: IndexSnapshot | null;
  /** False: the toolbar's chunk has not loaded yet. */
  withToolbar?: boolean;
}) {
  const [text, setText] = useState(initial);
  const ref = useRef<HTMLTextAreaElement | null>(null);
  return (
    <div>
      <form>
        <textarea
          ref={ref}
          aria-label="New topic for today"
          value={text}
          readOnly={readOnly}
          onChange={(e) => setText(e.target.value)}
        />
      </form>
      {withToolbar && (
        <ComposerToolbar
          api={API}
          field={ref}
          text={text}
          onText={setText}
          readOnly={readOnly}
          noteId=""
          file=""
          index={index}
          indexError={false}
          onRetryIndex={() => undefined}
        />
      )}
    </div>
  );
}

const field = () =>
  screen.getByRole('textbox', { name: 'New topic for today' }) as HTMLTextAreaElement;
const bar = () => screen.queryByRole('toolbar', { name: 'Formatting' });
const names = () =>
  within(bar()!)
    .getAllByRole('button')
    .map((b) => b.getAttribute('aria-label'));

async function focusField(user: ReturnType<typeof userEvent.setup>) {
  await user.click(field());
  act(() => vv.set(464));
}

describe('ComposerToolbar', () => {
  it('bold and quote change the field; H− on the first line says why it does nothing', async () => {
    const user = userEvent.setup();
    render(<Host initial="Buy milk" />);
    await focusField(user);
    field().setSelectionRange(4, 8);
    await user.click(screen.getByRole('button', { name: 'Bold' }));
    expect(field().value).toBe('Buy *milk*');
    await user.click(screen.getByRole('button', { name: 'Block quote' }));
    expect(field().value).toBe('Buy *milk*\n#+begin_quote\n\n#+end_quote');
    field().setSelectionRange(0, 0);
    await user.click(screen.getByRole('button', { name: 'H−, heading level down' }));
    expect(field().value).toBe('Buy *milk*\n#+begin_quote\n\n#+end_quote');
    expect(screen.getByText("The first line's level is set when it is added")).toBeTruthy();
    await user.click(screen.getByRole('button', { name: 'H+, heading level up' }));
    expect(field().value).toBe('Buy *milk*\n#+begin_quote\n\n#+end_quote');
  });

  it('shows the bar with every action while focused with the keyboard up', async () => {
    const user = userEvent.setup();
    render(<Host />);
    expect(bar()).toBeNull();
    await focusField(user);
    expect(names()).toEqual(ACTIONS.map((a) => a.name));
    // It sits on the keyboard, like the editor's.
    // The anchor writes the transform in the next frame.
    await waitFor(() => expect(bar()!.style.transform).toBe('translate3d(0px, -336px, 0px)'));
    expect(bar()!.hasAttribute('data-accessory-bar')).toBe(true);
  });

  it('shows the bar for a field that already had the focus when the toolbar mounted (the lazy chunk)', async () => {
    const user = userEvent.setup();
    const { rerender } = render(<Host withToolbar={false} />);
    await user.click(field());
    act(() => vv.set(464));
    expect(bar()).toBeNull();
    // The chunk arrives while the field keeps the focus: no second focus is needed.
    rerender(<Host withToolbar />);
    expect(document.activeElement).toBe(field());
    expect(bar()).not.toBeNull();
  });

  it('is gone when the field loses the focus', async () => {
    const user = userEvent.setup();
    render(<Host />);
    await focusField(user);
    expect(bar()).not.toBeNull();
    act(() => field().blur());
    expect(bar()).toBeNull();
  });

  it('Toggle TODO cycles the first line, keeps the field focused and the caret in place', async () => {
    const user = userEvent.setup();
    render(<Host initial="Buy milk" />);
    await focusField(user);
    field().setSelectionRange(3, 3);
    await user.click(screen.getByRole('button', { name: 'Toggle TODO' }));
    expect(field().value).toBe('TODO Buy milk');
    expect(field().selectionStart).toBe(8);
    expect(document.activeElement).toBe(field());
    await user.click(screen.getByRole('button', { name: 'Toggle TODO' }));
    expect(field().value).toBe('DONE Buy milk');
    await user.click(screen.getByRole('button', { name: 'Toggle TODO' }));
    expect(field().value).toBe('Buy milk');
  });

  it('List item starts a body line under the first line', async () => {
    const user = userEvent.setup();
    render(<Host initial="Shopping" />);
    await focusField(user);
    field().setSelectionRange(8, 8);
    await user.click(screen.getByRole('button', { name: 'List item' }));
    expect(field().value).toBe('Shopping\n- ');
    expect(field().selectionStart).toBe(11);
  });

  it('Add tag opens the tag prompt and writes the tag at the end of the first line', async () => {
    const user = userEvent.setup();
    render(<Host initial={'Shopping\nmilk'} />);
    await focusField(user);
    field().setSelectionRange(12, 12);
    await user.click(screen.getByRole('button', { name: 'Add tag' }));
    const dialog = await screen.findByRole('dialog', { name: 'Add tag' });
    await user.click(within(dialog).getByRole('button', { name: ':garden:' }));
    expect(field().value).toBe('Shopping :garden:\nmilk');
    expect(screen.queryByRole('dialog', { name: 'Add tag' })).toBeNull();
  });

  it('the tag prompt’s form does not submit the composer form (it is outside it)', async () => {
    const user = userEvent.setup();
    const submit = vi.fn((e: Event) => e.preventDefault());
    render(<Host initial="Shopping" />);
    field().closest('form')!.addEventListener('submit', submit);
    await focusField(user);
    await user.click(screen.getByRole('button', { name: 'Add tag' }));
    const dialog = await screen.findByRole('dialog', { name: 'Add tag' });
    await user.type(within(dialog).getByRole('textbox', { name: 'Tag' }), 'home{Enter}');
    expect(field().value).toBe('Shopping :home:');
    expect(submit).not.toHaveBeenCalled();
  });

  it('Insert link opens the picker (no anchor) and a picked note is written at the caret', async () => {
    const user = userEvent.setup();
    render(<Host initial="See " />);
    await focusField(user);
    field().setSelectionRange(4, 4);
    await user.click(screen.getByRole('button', { name: 'Insert link' }));
    const dialog = await screen.findByRole('dialog', { name: 'Insert link' });
    await user.type(within(dialog).getByRole('combobox'), 'Plant');
    await user.click(await within(dialog).findByRole('option', { name: /Plants/u }));
    expect(field().value).toBe('See [[id:plants-id][Plants]]');
  });

  it('Insert link with the caret inside a link opens the edit sheet for it', async () => {
    const user = userEvent.setup();
    render(<Host initial="See [[id:plants-id][Plants]]" />);
    await focusField(user);
    field().setSelectionRange(14, 14);
    await user.click(screen.getByRole('button', { name: 'Insert link' }));
    await screen.findByRole('dialog', { name: 'Edit link' });
  });

  it('offline: no link button, the rest stay', async () => {
    const user = userEvent.setup();
    vi.spyOn(navigator, 'onLine', 'get').mockReturnValue(false);
    render(<Host />);
    await focusField(user);
    expect(names()).toEqual(ACTIONS.slice(1).map((a) => a.name));
  });

  it('read-only (its send is out): the actions change nothing', async () => {
    const user = userEvent.setup();
    render(<Host initial="Buy milk" readOnly />);
    await focusField(user);
    await user.click(screen.getByRole('button', { name: 'Toggle TODO' }));
    expect(field().value).toBe('Buy milk');
  });

  it('no bar without a keyboard (a pointer that is not coarse and a full-height viewport)', async () => {
    coarse = false;
    const user = userEvent.setup();
    render(<Host />);
    await user.click(field());
    expect(bar()?.hasAttribute('data-accessory-bar') ?? false).toBe(false);
  });
});

/** A desktop composer's shape: the toolbar before its field, which has a callback ref. */
function DesktopHost({ initial = '', level = 1 }: { initial?: string; level?: number }) {
  const [text, setText] = useState(initial);
  const ref = useRef<HTMLTextAreaElement | null>(null);
  return (
    <div>
      <ComposerToolbar
        api={API}
        field={ref}
        text={text}
        onText={setText}
        readOnly={false}
        level={level}
        noteId=""
        file=""
        index={INDEX}
        indexError={false}
        onRetryIndex={() => undefined}
        shortcuts
      />
      <textarea
        ref={(el) => {
          ref.current = el;
        }}
        aria-label="New topic for today"
        value={text}
        onChange={(e) => setText(e.target.value)}
      />
    </div>
  );
}

const linkDialog = () => screen.queryByRole('dialog', { name: 'Insert link' });

describe('ComposerToolbar without a touch keyboard', () => {
  beforeEach(() => {
    coarse = false;
  });

  it('typing [[ opens the picker; [ alone and a pasted [[ do not', async () => {
    const user = userEvent.setup();
    render(<DesktopHost level={2} />);
    await user.click(field());
    await user.keyboard('see [[');
    expect(linkDialog()).toBeNull();
    await user.paste('[[pasted');
    expect(linkDialog()).toBeNull();
    // `[[[[` is how user-event types a literal `[[`.
    await user.keyboard(' [[[[');
    expect(linkDialog()).not.toBeNull();
  });

  it('Ctrl+K opens the picker, and only Insert link names a shortcut', async () => {
    const user = userEvent.setup();
    render(<DesktopHost initial="Buy milk" />);
    await user.click(field());
    expect(screen.getByRole('button', { name: 'Insert link' }).title).toBe('Insert link (Ctrl+K)');
    expect(screen.getByRole('button', { name: 'Toggle TODO' }).title).toBe('Toggle TODO');
    await user.keyboard('{Control>}{Shift>}k{/Shift}{/Control}');
    expect(linkDialog()).toBeNull();
    await user.keyboard('{Control>}k{/Control}');
    expect(linkDialog()).not.toBeNull();
  });

  it('a typed [[ is replaced by the picked link, with no character left behind', async () => {
    const user = userEvent.setup();
    render(<DesktopHost initial="See " level={2} />);
    await user.click(field());
    await user.keyboard('[[[[');
    const dialog = await screen.findByRole('dialog', { name: 'Insert link' });
    await user.type(within(dialog).getByRole('combobox'), 'Plant');
    await user.click(await within(dialog).findByRole('option', { name: /Plants/u }));
    expect(field().value).toBe('See [[id:plants-id][Plants]]');
  });

  it('[[ committed by an input method opens the picker once it ends', async () => {
    const user = userEvent.setup();
    render(<DesktopHost initial="[[" />);
    await user.click(field());
    field().setSelectionRange(2, 2);
    fireEvent.compositionEnd(field(), { data: '[[' });
    expect(linkDialog()).not.toBeNull();
  });
});
