/** @vitest-environment jsdom */
/**
 * Quick Add as Today mounts it on a touch device below 1024 px: the + button,
 * the column over the visual viewport, full screen, and the bar that comes with
 * it (a lazy chunk). From 1024 px, and with a mouse, the field stays where it
 * was. (Real geometry: e2e/composer-toolbar.spec.ts and e2e/quick-add.spec.ts.)
 */
import { act, cleanup, render, screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { App } from '../App';
import { appReady, installDialogPolyfill } from '../test-utils';
import { ThemeProvider } from '../theme/ThemeProvider';

class FakeVisualViewport extends EventTarget {
  height = 800;
  offsetTop = 0;
  set(height: number, offsetTop = 0) {
    this.height = height;
    this.offsetTop = offsetTop;
    this.dispatchEvent(new Event('resize'));
  }
}

const WIDE = '(min-width: 64rem)';

let vv: FakeVisualViewport;
let coarse: boolean;
let wide: boolean;
let widthListeners: Set<() => void>;
let restoreDialog: () => void;

beforeEach(() => {
  window.location.hash = '';
  window.localStorage.clear();
  vv = new FakeVisualViewport();
  Object.defineProperty(window, 'visualViewport', { value: vv, configurable: true });
  Object.defineProperty(window, 'innerHeight', { value: 800, configurable: true });
  coarse = true;
  wide = false;
  widthListeners = new Set();
  window.matchMedia = ((query: string) => ({
    get matches() {
      return query === WIDE ? wide : query.includes('coarse') && coarse;
    },
    media: query,
    addEventListener: (_: string, l: () => void) => query === WIDE && widthListeners.add(l),
    removeEventListener: (_: string, l: () => void) => widthListeners.delete(l),
  })) as unknown as typeof window.matchMedia;
  restoreDialog = installDialogPolyfill();
});
afterEach(() => {
  cleanup();
  restoreDialog();
});

async function renderToday() {
  render(
    <ThemeProvider>
      <App />
    </ThemeProvider>,
  );
  await appReady();
}

const plus = () => screen.queryByRole('button', { name: 'Add to today' });
const field = () =>
  screen.getByRole('textbox', { name: 'New topic for today' }) as HTMLTextAreaElement;
const column = () => document.querySelector<HTMLElement>('[data-quick-add]');
const inertNavs = () =>
  screen
    .getAllByRole('navigation', { name: 'Primary', hidden: true })
    .map((n) => n.hasAttribute('inert'));
const button = (name: string) => screen.getByRole('button', { name }) as HTMLButtonElement;

async function open(user: ReturnType<typeof userEvent.setup>) {
  act(() => vv.set(464));
  await user.click(plus()!);
  await screen.findByRole('toolbar', { name: 'Formatting' });
  return field();
}

describe('Today: Quick Add on a phone', () => {
  it('is a + button at rest: no field on screen and no bar', async () => {
    await renderToday();
    expect(plus()).not.toBeNull();
    expect(column()).toBeNull();
    expect(screen.queryByRole('toolbar', { name: 'Formatting' })).toBeNull();
    expect(document.querySelector('[data-composer-dock]')).toBeNull();
  });

  it('+ opens the column over the visual viewport with the field focused and the bar in it', async () => {
    const user = userEvent.setup();
    await renderToday();
    const text = await open(user);
    expect(document.activeElement).toBe(text);
    expect(column()!.dataset.quickAdd).toBe('place');
    expect(column()!.style.height).toBe('464px');
    expect(plus()).toBeNull();
    const bar = screen.getByRole('toolbar', { name: 'Formatting' }).closest('[data-accessory-bar]');
    expect(column()!.contains(bar)).toBe(true);
    // A row of the column: nothing lifts it, and the page is not padded for it.
    expect((bar as HTMLElement).style.transform).toBe('');
    expect((bar as HTMLElement).className.split(' ')).not.toContain('fixed');
    expect(document.body.style.paddingBottom).toBe('');
    // Behind the column nothing scrolls or can be reached; the day is to read.
    expect(document.documentElement.style.overflow).toBe('hidden');
    expect(inertNavs()).toEqual([true, true]);
    const day = screen.getByText(/^(TODAY|Today)$/u, { selector: 'h1' });
    expect(day.closest('[inert]')).not.toBeNull();
  });

  it('the column follows the visual viewport on its own events', async () => {
    const user = userEvent.setup();
    await renderToday();
    await open(user);
    act(() => vv.set(420, 30));
    expect(column()!.style.height).toBe('420px');
    expect(column()!.style.top).toBe('30px');
  });

  it('every way back leaves the focus on the + button', async () => {
    const user = userEvent.setup();
    await renderToday();
    await open(user);
    await user.click(button('Cancel'));
    expect(document.activeElement).toBe(plus());
    await open(user);
    await user.keyboard('{Escape}');
    expect(document.activeElement).toBe(plus());
  });

  it('Cancel goes back to the day and keeps the text for the next time', async () => {
    const user = userEvent.setup();
    await renderToday();
    await user.type(await open(user), 'Buy milk');
    await user.click(button('Cancel'));
    expect(column()).toBeNull();
    expect(document.documentElement.style.overflow).toBe('');
    expect(inertNavs()).toEqual([false, false]);
    expect((await open(user)).value).toBe('Buy milk');
  });

  it('Escape leaves like Cancel', async () => {
    const user = userEvent.setup();
    await renderToday();
    await user.type(await open(user), 'Buy milk');
    await user.keyboard('{Escape}');
    expect(column()).toBeNull();
    expect((await open(user)).value).toBe('Buy milk');
  });

  it('full screen and back keep the same field, its text and its caret', async () => {
    const user = userEvent.setup();
    await renderToday();
    const text = await open(user);
    await user.type(text, 'Buy milk');
    text.setSelectionRange(3, 3);
    await user.click(button('Full screen'));
    const dialog = screen.getByRole('dialog', { name: 'New topic for today' });
    expect(within(dialog).getByRole('textbox')).toBe(text);
    expect(document.activeElement).toBe(text);
    expect(text.selectionStart).toBe(3);
    // Cancel and Add are in the header here, not in the bar.
    expect(within(dialog).getByRole('button', { name: 'Add' })).toBeTruthy();
    expect(screen.getAllByRole('button', { name: 'Add' })).toHaveLength(1);
    expect(screen.getAllByRole('button', { name: 'Cancel' })).toHaveLength(1);
    await user.click(button('Back to the day'));
    expect(screen.queryByRole('dialog')).toBeNull();
    expect(field()).toBe(text);
    expect(text.value).toBe('Buy milk');
    expect(column()!.dataset.quickAdd).toBe('place');
  });

  it('Add waits for text, and is the shared primary button', async () => {
    const user = userEvent.setup();
    await renderToday();
    const text = await open(user);
    const add = button('Add');
    expect(add.disabled).toBe(true);
    // Disabled it keeps the theme's accent, dimmed.
    expect(add.className).toContain('bg-accent');
    expect(add.className).toContain('disabled:opacity-50');
    await user.type(text, 'Hello');
    expect(add.disabled).toBe(false);
  });

  it('the tag prompt adds a tag to the text and sends nothing', async () => {
    const user = userEvent.setup();
    await renderToday();
    const text = await open(user);
    await user.type(text, 'Buy milk');
    await user.click(screen.getByRole('button', { name: 'Add tag' }));
    const prompt = await screen.findByRole('dialog', { name: 'Add tag' });
    await user.type(within(prompt).getByRole('textbox', { name: 'Tag' }), 'home{Enter}');
    expect(text.value).toBe('Buy milk :home:');
    expect(screen.queryByRole('button', { name: 'Adding…' })).toBeNull();
    expect(column()).not.toBeNull();
  });

  it('turning to 1024 px goes to the field under the header, with the text', async () => {
    const user = userEvent.setup();
    await renderToday();
    await user.type(await open(user), 'Buy milk');
    act(() => {
      wide = true;
      widthListeners.forEach((l) => l());
    });
    expect(column()).toBeNull();
    expect(document.documentElement.style.overflow).toBe('');
    expect(document.querySelector('[data-composer-dock]')).not.toBeNull();
    expect(field().value).toBe('Buy milk');
    // And back: at rest, not the column as it was.
    act(() => {
      wide = false;
      widthListeners.forEach((l) => l());
    });
    expect(column()).toBeNull();
    expect(plus()).not.toBeNull();
  });
});

describe('Today: Quick Add elsewhere', () => {
  it('a touch device from 1024 px keeps the field, with the bar on the keyboard', async () => {
    wide = true;
    const user = userEvent.setup();
    await renderToday();
    expect(document.querySelector('[data-quick-add-open]')).toBeNull();
    act(() => vv.set(464));
    await user.click(field());
    const bar = await screen.findByRole('toolbar', { name: 'Formatting' });
    expect(bar.style.transform).toBe('translate3d(0px, -336px, 0px)');
    expect(column()).toBeNull();
  });

  it('a mouse has the pinned field: no + button, and the inline toolbar, not the bar', async () => {
    coarse = false;
    const user = userEvent.setup();
    await renderToday();
    expect(document.querySelector('[data-quick-add-open]')).toBeNull();
    await user.click(field());
    const toolbar = await screen.findByRole('toolbar', { name: 'Formatting' });
    expect(toolbar.hasAttribute('data-inline-toolbar')).toBe(true);
    expect(document.querySelector('[data-accessory-bar]')).toBeNull();
    expect(document.querySelector('[data-composer-dock]')).not.toBeNull();
  });
});
