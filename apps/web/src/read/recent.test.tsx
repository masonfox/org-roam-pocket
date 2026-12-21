/** @vitest-environment jsdom */
/**
 * Batch 3's placeholder Recent rows now open notes in the read view: routes,
 * the recent list, and the wiring in the sidebar, Today and Find.
 */
import { act, cleanup, render, screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { App } from '../App';
import type { IndexNode, IndexSnapshot, NotesApi } from '../api/client';
import { parseLocation } from '../shell/nav';
import { appReady, installMatchMedia, type FakeDarkQuery } from '../test-utils';
import { ThemeProvider } from '../theme/ThemeProvider';
import { noteHref } from './lookup';
import { noteCounts, readViewed, recentNotes, rememberViewed } from './recent';

const node = (id: string, title: string, type: IndexNode['type'], level = 0): IndexNode => ({
  id,
  title,
  aliases: [],
  file: `${type}/${id}.org`,
  level,
  olp: null,
  tags: [],
  type,
});

const INDEX: IndexSnapshot = {
  rev: 'r',
  builtAt: '2026-12-14T00:00:00.000Z',
  nodes: [
    node('day', 'December, 01 2026 (Tue)', 'journal'),
    node('a', 'Alpha note', 'note'),
    node('a-h', 'A heading node', 'note', 1),
    node('b', 'Beta map (MOC)', 'moc'),
    node('c', 'Gamma Person', 'person'),
    node('d', 'Delta book', 'literature'),
    node('e', 'Epsilon note', 'note'),
    node('f', 'Zeta note', 'note'),
  ],
  links: [],
};

let mq: FakeDarkQuery;
beforeEach(() => {
  window.localStorage.clear();
  window.location.hash = '';
  mq = installMatchMedia(false);
});
afterEach(() => {
  cleanup();
  mq.restore();
});

describe('routes', () => {
  it('parses #/note/<id> (decoded) and keeps areas', () => {
    expect(parseLocation('#/note/abc%20def')).toEqual({ route: null, noteId: 'abc def' });
    expect(parseLocation('#/note/2026-12-10')).toEqual({ route: null, noteId: '2026-12-10' });
    expect(parseLocation('#/find')).toEqual({ route: 'find', noteId: null });
    expect(parseLocation('#/note/')).toEqual({ route: 'today', noteId: null });
    expect(parseLocation('#/note/%E0%A4%A')).toEqual({ route: 'today', noteId: null });
    expect(noteHref('a b')).toBe('#/note/a%20b');
    // A full-text snippet opens the note at a heading ordinal.
    expect(parseLocation('#/note/a%20b?h=2')).toEqual({ route: null, noteId: 'a b', heading: 2 });
    expect(parseLocation('#/note/a?h=x')).toEqual({ route: null, noteId: 'a' });
    expect(noteHref('a b', 2)).toBe('#/note/a%20b?h=2');
    expect(noteHref('a', -1)).toBe('#/note/a');
  });
});

describe('recent notes', () => {
  it('builds the count lookup once per snapshot', () => {
    const counts = noteCounts(INDEX);
    expect(noteCounts(INDEX)).toBe(counts);
    // A refetched snapshot is a new object: its counts are built afresh.
    const next: IndexSnapshot = { ...INDEX, links: [{ source: 'a', dest: 'c', type: 'id' }] };
    expect(noteCounts(next)).not.toBe(counts);
    expect(noteCounts(next)(INDEX.nodes[4]!)).toBe('1 backlink');
    expect(counts(INDEX.nodes[4]!)).toBe('0 backlinks');
  });

  it('lists viewed notes first, then file nodes in index order without journal days', () => {
    expect(recentNotes(null, [])).toEqual([]);
    const rows = recentNotes(INDEX, [
      { id: 'd', at: null },
      { id: 'gone', at: null },
    ]);
    expect(rows.map((r) => r.key)).toEqual(['d', 'a', 'b', 'c', 'e']);
    expect(rows[0]).toEqual({
      key: 'd',
      title: 'Delta book',
      type: 'literature',
      detail: '0 backlinks',
      href: '#/note/d',
    });
  });

  it('viewed first with relative date and backlink count', () => {
    // Local times, so the calendar-day arithmetic does not depend on the time zone.
    const now = new Date(2026, 11, 14, 9, 30);
    const at = (d: number, h = 12) => new Date(2026, 11, d, h).getTime();
    const index: IndexSnapshot = {
      ...INDEX,
      links: [
        // Four distinct notes link to Gamma Person; a repeated link counts once.
        { source: 'a', dest: 'c', type: 'id' },
        { source: 'a', dest: 'c', type: 'id' },
        { source: 'a-h', dest: 'c', type: 'id' },
        { source: 'd', dest: 'c', type: 'id' },
        { source: 'day', dest: 'c', type: 'id' },
        { source: 'e', dest: 'c', type: 'https' },
        // The map links to two notes.
        { source: 'b', dest: 'a', type: 'id' },
        { source: 'b', dest: 'e', type: 'id' },
        { source: 'a', dest: 'a', type: 'id' },
      ],
    };
    const rows = recentNotes(
      index,
      [
        { id: 'c', at: at(13) },
        { id: 'b', at: at(14, 8) },
        { id: 'a', at: at(10) },
        { id: 'f', at: at(1) },
        { id: 'd', at: at(1, 9) },
      ],
      now,
    );
    expect(rows.map((r) => [r.type, r.title, r.detail])).toEqual([
      ['person', 'Gamma Person', 'Yesterday · 4 backlinks'],
      ['moc', 'Beta map (MOC)', 'Today · 2 notes'],
      ['note', 'Alpha note', 'Thursday · 1 backlink'],
      ['note', 'Zeta note', 'Dec 1 · 0 backlinks'],
      ['literature', 'Delta book', 'Dec 1 · 0 backlinks'],
    ]);
  });

  it('reads the batch 4 format', () => {
    window.localStorage.setItem('orp-recent', JSON.stringify(['b', 'a', 7, null]));
    const viewed = readViewed();
    expect(viewed).toEqual([
      { id: 'b', at: null },
      { id: 'a', at: null },
    ]);
    // Batch 4 entries keep their order but have no date: the row shows only the count.
    const rows = recentNotes(INDEX, viewed);
    expect(rows.slice(0, 2).map((r) => [r.key, r.detail])).toEqual([
      ['b', '0 notes'],
      ['a', '0 backlinks'],
    ]);
    // The next open stores the new format, with the old entries after it.
    const next = rememberViewed('c', viewed, 1_000);
    expect(JSON.parse(window.localStorage.getItem('orp-recent')!)).toEqual([
      { id: 'c', at: 1_000 },
      { id: 'b', at: null },
      { id: 'a', at: null },
    ]);
    expect(readViewed()).toEqual(next);
  });

  it('remembers viewed notes newest first, without duplicates, in localStorage', () => {
    let v = rememberViewed('a', readViewed(), 1);
    v = rememberViewed('b', v, 2);
    v = rememberViewed('a', v, 3);
    expect(v).toEqual([
      { id: 'a', at: 3 },
      { id: 'b', at: 2 },
    ]);
    expect(readViewed()).toEqual(v);
    window.localStorage.setItem('orp-recent', '{bad json');
    expect(readViewed()).toEqual([]);
  });
});

describe('Recent rows open notes', () => {
  const api: NotesApi = {
    getIndex: () => Promise.resolve(INDEX),
    search: () => Promise.reject(new Error('unused')),
    createNote: () => Promise.reject(new Error('unused')),
    saveNote: () => Promise.reject(new Error('unused')),
    getNote: (id) =>
      Promise.resolve({
        ...(INDEX.nodes.find((n) => n.id === id) ?? node(id, id, 'note')),
        rev: 'r',
        text: `#+title: ${INDEX.nodes.find((n) => n.id === id)?.title ?? id}\n\nBody.\n`,
        backlinks: [],
      }),
  };

  async function renderApp() {
    const result = render(
      <ThemeProvider>
        <App api={api} />
      </ThemeProvider>,
    );
    await appReady();
    return result;
  }

  it('sidebar Recent rows are links to the read view', async () => {
    await renderApp();
    const aside = document.querySelector('aside')!;
    const link = await within(aside).findByRole('link', { name: /Alpha note/u });
    expect(link.getAttribute('href')).toBe('#/note/a');
    expect(link.className).toContain('min-h-11');
  });

  // #/recent has no tab of its own (the Recent tab was replaced by Tasks):
  // it opens Find, whose default list is Recent. Find's rows are buttons
  // (onOpen), not anchors, so this clicks a row the same way as below.
  it('Recent tab and Find rows open the note; the opened note comes first in Recent', async () => {
    const user = userEvent.setup();
    await renderApp();
    act(() => {
      window.location.hash = '#/recent';
    });
    const main = document.getElementById('main')!;
    const title = await within(main).findByText('Gamma Person', { exact: true });
    await user.click(title.closest('button')!);
    expect(window.location.hash).toBe('#/note/c');
    expect(await screen.findByRole('heading', { level: 1, name: 'Gamma Person' })).toBeTruthy();
    // The note screen is no area: no tab is current, and Back is offered.
    expect(document.querySelector('[aria-current="page"]')).toBeNull();
    expect(screen.getByRole('button', { name: /^Back to /u })).toBeTruthy();
    act(() => {
      window.location.hash = '#/find';
    });
    await screen.findByRole('searchbox');
    const rows = [...document.querySelectorAll<HTMLButtonElement>('#main li > button')];
    expect(rows[0]!.textContent).toContain('Gamma Person');
    await user.click(rows[1]!);
    expect(window.location.hash).toBe('#/note/a');
  });
});
