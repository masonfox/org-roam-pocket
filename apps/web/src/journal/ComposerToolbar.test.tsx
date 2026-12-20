/** @vitest-environment jsdom */
/**
 * The composers' formatting toolbar on a phone: the editor's accessory bar
 * over a plain textarea (Quick Add and the subtopic field share it). Real
 * layout is in e2e/composer-toolbar.spec.ts; jsdom has none.
 */
import { act, cleanup, render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { useRef, useState } from 'react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { IndexSnapshot } from '../api/client';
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

/** Quick Add's shape: a controlled textarea with the toolbar next to it, the way TodayScreen mounts it. */
function Host({
  initial = '',
  readOnly = false,
  index = INDEX,
  withToolbar = true,
  dockPosition,
  lift = false,
}: {
  initial?: string;
  readOnly?: boolean;
  index?: IndexSnapshot | null;
  /** False: the toolbar's chunk has not loaded yet. */
  withToolbar?: boolean;
  /** Renders a dock element with this position, handed to the toolbar. */
  dockPosition?: 'fixed' | 'static';
  /** The host's reading of the field's focus, for the dock. */
  lift?: boolean;
}) {
  const dock = useRef<HTMLDivElement | null>(null);
  const [text, setText] = useState(initial);
  const ref = useRef<HTMLTextAreaElement | null>(null);
  return (
    <div>
      {dockPosition && <div ref={dock} data-dock style={{ position: dockPosition }} />}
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
          field={ref}
          dock={dockPosition ? dock : undefined}
          liftDock={lift}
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
  it('shows the bar with the four section actions while focused with the keyboard up', async () => {
    const user = userEvent.setup();
    render(<Host />);
    expect(bar()).toBeNull();
    await focusField(user);
    expect(names()).toEqual(['Insert link', 'List item', 'Toggle TODO', 'Add tag']);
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

  it('lifts a fixed dock onto the bar while the host says so, and puts it back after', async () => {
    const { rerender } = render(<Host dockPosition="fixed" />);
    const dock = document.querySelector('[data-dock]') as HTMLElement;
    act(() => vv.set(464));
    expect(dock.style.bottom).toBe('');
    rerender(<Host dockPosition="fixed" lift />);
    expect(dock.style.bottom).toBe('53px');
    await waitFor(() => expect(dock.style.transform).toBe('translate3d(0px, -336px, 0px)'));
    rerender(<Host dockPosition="fixed" />);
    expect(dock.style.bottom).toBe('');
    expect(dock.style.transform).toBe('');
  });

  it('lets go of a dock that a rotation turns into one in the page, and lifts it again after', async () => {
    render(<Host dockPosition="fixed" lift />);
    act(() => vv.set(464));
    const dock = document.querySelector('[data-dock]') as HTMLElement;
    await waitFor(() => expect(dock.style.transform).toBe('translate3d(0px, -336px, 0px)'));
    // Landscape on an iPad: the dock is in the page now.
    dock.style.position = 'static';
    act(() => void window.dispatchEvent(new Event('resize')));
    expect(dock.style.bottom).toBe('');
    expect(dock.style.transform).toBe('');
    dock.style.position = 'fixed';
    act(() => void window.dispatchEvent(new Event('resize')));
    expect(dock.style.bottom).toBe('53px');
    await waitFor(() => expect(dock.style.transform).toBe('translate3d(0px, -336px, 0px)'));
  });

  it('leaves a dock that is in the page (not fixed) alone', () => {
    render(<Host dockPosition="static" lift />);
    act(() => vv.set(464));
    const dock = document.querySelector('[data-dock]') as HTMLElement;
    expect(dock.style.bottom).toBe('');
    expect(dock.style.transform).toBe('');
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

  it('offline: no link button, the other three stay', async () => {
    const user = userEvent.setup();
    vi.spyOn(navigator, 'onLine', 'get').mockReturnValue(false);
    render(<Host />);
    await focusField(user);
    expect(names()).toEqual(['List item', 'Toggle TODO', 'Add tag']);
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
