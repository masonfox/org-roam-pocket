/** @vitest-environment jsdom */
/**
 * Task 4.4: the outline column on wide screens and the Read/Edit toggle
 * scaffold, as component tests of the note screen (in-memory API).
 */
import { cleanup, screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { ApiError } from '../api/client';
import { installDialogPolyfill } from '../test-utils';
import { NOTE_NOT_FOUND } from './NoteScreen';
import { renderNote } from './note-fixture';

let restoreDialog: () => void;
beforeEach(() => {
  restoreDialog = installDialogPolyfill();
});
afterEach(() => {
  cleanup();
  restoreDialog();
  vi.restoreAllMocks();
});

describe('outline column and Read/Edit toggle (task 4.4)', () => {
  it('opens in Read mode; Edit shows the placeholder and Read returns', async () => {
    await renderNote();
    expect((screen.getByRole('radio', { name: 'Read' }) as HTMLInputElement).checked).toBe(true);
    const body = () => document.querySelector('[data-note-body]');
    expect(body()).not.toBeNull();
    await userEvent.click(screen.getByRole('radio', { name: 'Edit' }));
    expect(body()).toBeNull();
    expect(screen.getByText('Editing arrives in a later build.')).toBeTruthy();
    await userEvent.click(screen.getByRole('button', { name: 'Back to Read' }));
    expect(body()).not.toBeNull();
  });

  it('the outline lists headings by level, is shown only from 1024px, and jumps to a heading', async () => {
    await renderNote();
    const outline = screen.getByRole('navigation', { name: 'Outline' });
    expect(outline.parentElement!.className).toMatch(/(^|\s)hidden(\s|$)/u);
    expect(outline.parentElement!.className).toContain('lg:block');
    const items = within(outline).getAllByRole('button');
    expect(items.map((b) => [b.textContent, b.style.paddingLeft])).toEqual([
      ['Plants', '8px'],
      ['Marginal', '22px'],
      ['Wildlife', '8px'],
    ]);
    const target = document.getElementById('h-wildlife')!;
    const scroll = vi.fn();
    target.scrollIntoView = scroll;
    await userEvent.click(items[2]!);
    expect(scroll).toHaveBeenCalledOnce();
  });

  it('wide layout: body and side column side by side at lg, backlinks in the side column', async () => {
    await renderNote();
    const grid = document.querySelector('[data-note]')!;
    expect(grid.className).toContain('lg:grid');
    expect(grid.className).toContain('lg:grid-cols-[minmax(0,1fr)_15rem]');
    const aside = screen.getByRole('complementary', { name: 'About this note' });
    expect(within(aside).getByRole('heading', { name: /Linked from/u })).toBeTruthy();
    expect(within(aside).getByText('Dug the Sample Pond.')).toBeTruthy();
  });

  it('a note that cannot be loaded shows an error with Retry', async () => {
    await renderNote(new ApiError(404, 'not found'));
    expect(await screen.findByText(NOTE_NOT_FOUND)).toBeTruthy();
    expect(screen.getByRole('button', { name: 'Retry' })).toBeTruthy();
  });
});
