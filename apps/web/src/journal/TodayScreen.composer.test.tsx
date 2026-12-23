/** @vitest-environment jsdom */
/**
 * Quick Add's toolbar as Today mounts it, on a phone: the bar appears with
 * the field's focus (once its lazy chunk has loaded), the dock rests on the
 * bar, the tag prompt's own form never submits Quick Add, and a wide
 * non-touch layout has no bar. (Real geometry: e2e/composer-toolbar.spec.ts.)
 */
import { act, cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { App } from '../App';
import { appReady, installDialogPolyfill } from '../test-utils';
import { ThemeProvider } from '../theme/ThemeProvider';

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
let style: HTMLStyleElement;

beforeEach(() => {
  window.location.hash = '';
  window.localStorage.clear();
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
  // The dock is pinned by a Tailwind class jsdom has no sheet for.
  style = document.createElement('style');
  style.textContent = '[data-composer-dock] { position: fixed; }';
  document.head.append(style);
});
afterEach(() => {
  cleanup();
  restoreDialog();
  style.remove();
});

async function renderToday() {
  render(
    <ThemeProvider>
      <App />
    </ThemeProvider>,
  );
  await appReady();
  return screen.getByRole('textbox', { name: 'New topic for today' }) as HTMLTextAreaElement;
}

const dock = () => document.querySelector('[data-composer-dock]') as HTMLElement;

describe('Today: Quick Add toolbar', () => {
  it('shows the bar on the keyboard when Quick Add is focused, and the dock rests on it', async () => {
    const user = userEvent.setup();
    const field = await renderToday();
    act(() => vv.set(464));
    expect(screen.queryByRole('toolbar', { name: 'Formatting' })).toBeNull();
    expect(dock().style.bottom).toBe('');
    expect(dock().style.transform).toBe('');
    await user.click(field);
    const bar = await screen.findByRole('toolbar', { name: 'Formatting' });
    expect(bar.style.transform).toBe('translate3d(0px, -336px, 0px)');
    // Rests on the bar: its 53px up, and on the keyboard by the bar's own transform.
    expect(dock().style.bottom).toBe('53px');
    expect(dock().style.transform).toBe('translate3d(0px, -336px, 0px)');
    // Not inside the dock: its transform would become the fixed bar's containing block.
    expect(dock().contains(bar)).toBe(false);
    act(() => field.blur());
    expect(screen.queryByRole('toolbar', { name: 'Formatting' })).toBeNull();
    await waitFor(() => expect(dock().style.bottom).toBe(''));
  });

  // On touch the blur comes with the tap's mousedown, after pointerup and after
  // any timer pointerup set: the dock must not move before that task's click.
  it('a tap on Add keeps the dock still when its blur comes late, after pointerup', async () => {
    const user = userEvent.setup();
    const field = await renderToday();
    act(() => vv.set(464));
    await user.click(field);
    await user.type(field, 'Hello');
    await screen.findByRole('toolbar', { name: 'Formatting' });
    const add = screen.getByRole('button', { name: 'Add to today' });
    fireEvent.pointerDown(add);
    fireEvent.pointerUp(add);
    await act(() => new Promise((done) => setTimeout(done, 10)));
    act(() => field.blur());
    // Still lifted: the click that follows in this task hits Add.
    expect(dock().style.bottom).toBe('53px');
    await waitFor(() => expect(dock().style.bottom).toBe(''));
  });

  it('a blur during a held press keeps the dock lifted until the press is over', async () => {
    const user = userEvent.setup();
    const field = await renderToday();
    act(() => vv.set(464));
    await user.click(field);
    await user.type(field, 'Hello');
    await screen.findByRole('toolbar', { name: 'Formatting' });
    const add = screen.getByRole('button', { name: 'Add to today' });
    fireEvent.pointerDown(add);
    act(() => field.blur());
    await act(() => new Promise((done) => setTimeout(done, 10)));
    expect(dock().style.bottom).toBe('53px');
    fireEvent.pointerUp(add);
    await waitFor(() => expect(dock().style.bottom).toBe(''));
  });

  it('a refocus before the dock drops keeps it lifted', async () => {
    const user = userEvent.setup();
    const field = await renderToday();
    act(() => vv.set(464));
    await user.click(field);
    await screen.findByRole('toolbar', { name: 'Formatting' });
    act(() => field.blur());
    act(() => field.focus());
    await act(() => new Promise((done) => setTimeout(done, 10)));
    expect(dock().style.bottom).toBe('53px');
  });

  it('the toolbar is outside the Quick Add form, so the tag prompt cannot send the topic', async () => {
    const user = userEvent.setup();
    const field = await renderToday();
    act(() => vv.set(464));
    await user.click(field);
    await user.type(field, 'Buy milk');
    const bar = await screen.findByRole('toolbar', { name: 'Formatting' });
    expect(field.closest('form')!.contains(bar)).toBe(false);
    await user.click(within(bar).getByRole('button', { name: 'Add tag' }));
    const prompt = await screen.findByRole('dialog', { name: 'Add tag' });
    await user.type(within(prompt).getByRole('textbox', { name: 'Tag' }), 'home{Enter}');
    expect(field.value).toBe('Buy milk :home:');
    // Not sent: the field still holds it and Add is not "Adding…".
    expect(screen.queryByRole('button', { name: 'Adding…' })).toBeNull();
  });

  it('typing still works through the shared change handler (the day is captured, Add enables)', async () => {
    const user = userEvent.setup();
    const field = await renderToday();
    act(() => vv.set(464));
    await user.click(field);
    await user.type(field, 'Hello');
    expect(field.value).toBe('Hello');
    expect(
      (screen.getByRole('button', { name: 'Add to today' }) as HTMLButtonElement).disabled,
    ).toBe(false);
  });

  it('no bar and no dock lift without a keyboard or a coarse pointer', async () => {
    coarse = false;
    const user = userEvent.setup();
    const field = await renderToday();
    await user.click(field);
    expect(screen.queryByRole('toolbar', { name: 'Formatting' })).toBeNull();
    expect(dock().style.bottom).toBe('');
  });
});
