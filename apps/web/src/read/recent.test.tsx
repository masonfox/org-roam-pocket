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
import { installMatchMedia, type FakeDarkQuery } from '../test-utils';
import { ThemeProvider } from '../theme/ThemeProvider';
import { noteHref } from './lookup';
import { readViewed, recentNotes, rememberViewed } from './recent';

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
  });
});

describe('recent notes', () => {
  it('lists viewed notes first, then file nodes in index order without journal days', () => {
    expect(recentNotes(null, [])).toEqual([]);
    const rows = recentNotes(INDEX, ['d', 'gone']);
    expect(rows.map((r) => r.key)).toEqual(['d', 'a', 'b', 'c', 'e']);
    expect(rows[0]).toEqual({
      key: 'd',
      title: 'Delta book',
      type: 'literature',
      detail: 'literature/d.org',
      href: '#/note/d',
    });
  });

  it('remembers viewed notes newest first, without duplicates, in localStorage', () => {
    let v = rememberViewed('a', readViewed());
    v = rememberViewed('b', v);
    v = rememberViewed('a', v);
    expect(v).toEqual(['a', 'b']);
    expect(readViewed()).toEqual(['a', 'b']);
    window.localStorage.setItem('orp-recent', '{bad json');
    expect(readViewed()).toEqual([]);
  });
});

describe('Recent rows open notes', () => {
  const api: NotesApi = {
    getIndex: () => Promise.resolve(INDEX),
    getNote: (id) =>
      Promise.resolve({
        ...(INDEX.nodes.find((n) => n.id === id) ?? node(id, id, 'note')),
        rev: 'r',
        text: `#+title: ${INDEX.nodes.find((n) => n.id === id)?.title ?? id}\n\nBody.\n`,
        backlinks: [],
      }),
  };

  function renderApp() {
    return render(
      <ThemeProvider>
        <App api={api} />
      </ThemeProvider>,
    );
  }

  it('sidebar Recent rows are links to the read view', async () => {
    renderApp();
    const aside = document.querySelector('aside')!;
    const link = await within(aside).findByRole('link', { name: /Alpha note/u });
    expect(link.getAttribute('href')).toBe('#/note/a');
    expect(link.className).toContain('min-h-11');
  });

  it('Today and Find rows open the note; the opened note comes first in Recent', async () => {
    const user = userEvent.setup();
    renderApp();
    const main = document.getElementById('main')!;
    await user.click(await within(main).findByRole('button', { name: /Gamma Person/u }));
    expect(window.location.hash).toBe('#/note/c');
    expect(await screen.findByRole('heading', { level: 1, name: 'Gamma Person' })).toBeTruthy();
    // The note screen is no area: no tab is current, and Back is offered.
    expect(document.querySelector('[aria-current="page"]')).toBeNull();
    expect(screen.getByRole('button', { name: 'Back' })).toBeTruthy();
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
