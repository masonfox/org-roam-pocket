/** @vitest-environment jsdom */
import { act, cleanup, render, screen, within } from '@testing-library/react';
import type { NotesApi } from '../api/client';
import type { SyncStatus } from '../sync/status';
import userEvent from '@testing-library/user-event';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { App } from '../App';
import { AppShell } from './AppShell';
import { appReady, installMatchMedia, type FakeDarkQuery } from '../test-utils';
import { ThemeProvider } from '../theme/ThemeProvider';
import { RECENT_EMPTY, RecentScreen } from './RecentScreen';
import { NAV_ITEMS, parseRoute, ROUTES, SCREEN_TITLES } from './nav';

let mq: FakeDarkQuery;

async function renderApp() {
  const result = render(
    <ThemeProvider>
      <App />
    </ThemeProvider>,
  );
  await appReady();
  return result;
}

beforeEach(() => {
  window.location.hash = '';
  window.localStorage.clear();
  mq = installMatchMedia(false);
});

afterEach(() => {
  cleanup();
  mq.restore();
});

describe('navigation shell', () => {
  it('has a tab bar with Today, Find, New, Recent and More', async () => {
    await renderApp();
    const [tabBar] = screen
      .getAllByRole('navigation', { name: 'Primary' })
      .filter((n) => n.tagName === 'NAV' && n.closest('aside') === null);
    expect(tabBar).toBeDefined();
    const links = within(tabBar!).getAllByRole('link');
    expect(links.map((l) => l.textContent)).toEqual(['Today', 'Find', 'New', 'Recent', 'More']);
    expect(tabBar!.className).toContain('lg:hidden');
    expect(tabBar!.className).toContain('pb-safe');
  });

  it('draws the More tab as a hamburger: three horizontal lines, no dots (C04)', async () => {
    await renderApp();
    const tabBar = screen
      .getAllByRole('navigation', { name: 'Primary' })
      .find((n) => n.closest('aside') === null)!;
    const svg = within(tabBar).getByRole('link', { name: 'More' }).querySelector('svg')!;
    expect(svg.getAttribute('data-icon')).toBe('more');
    const d = svg.querySelector('path')!.getAttribute('d')!;
    // Three full-width horizontal strokes, each `M<x> <y>h<len>`, and nothing else.
    const lines = d.match(/M\d+ \d+h\d+/g) ?? [];
    expect(lines).toHaveLength(3);
    expect(new Set(lines.map((l) => l.split(' ')[1])).size).toBe(3);
    expect(d.replace(/M\d+ \d+h\d+/g, '')).toBe('');
    expect(svg.getAttribute('stroke-width')).toBe('1.75');
  });

  it('has a sidebar for 1024px and above with New note, Recent and the sync status', async () => {
    await renderApp();
    const aside = document.querySelector('aside')!;
    expect(aside.className).toContain('hidden');
    expect(aside.className).toContain('lg:flex');
    const nav = within(aside).getByRole('navigation', { name: 'Primary' });
    expect(
      within(nav)
        .getAllByRole('link')
        .map((l) => l.textContent),
    ).toEqual(['Today', 'Find', 'New note', 'More']);
    expect(within(aside).getByRole('heading', { name: 'Recent' })).toBeTruthy();
    expect(aside.querySelector('[data-sidebar-footer] [data-status="saved"]')).not.toBeNull();
  });

  it('the sidebar has no Recent area link: its Recent list is the Recent tab', async () => {
    await renderApp();
    const aside = document.querySelector('aside')!;
    const nav = within(aside).getByRole('navigation', { name: 'Primary' });
    expect(within(nav).queryByRole('link', { name: 'Recent' })).toBeNull();
    // The list itself is still there, under its own heading.
    expect(within(aside).getByRole('heading', { name: 'Recent' })).toBeTruthy();
  });

  it('C37: the sidebar is titled "Notes", not the app name', async () => {
    await renderApp();
    const aside = document.querySelector('aside')!;
    expect(aside.querySelector('[data-sidebar-title]')!.textContent).toBe('Notes');
    expect(within(aside).queryByText('org-roam-pocket')).toBeNull();
  });

  it('the sidebar carries the brand mark, decorative so the title stays "Notes" (C37)', async () => {
    await renderApp();
    const aside = document.querySelector('aside')!;
    const mark = aside.querySelector('[data-sidebar-title] img[data-brand-mark]')!;
    expect(mark.getAttribute('alt')).toBe('');
    expect(within(aside).queryByRole('img', { name: /org-roam-pocket/u })).toBeNull();
    expect(mark.getAttribute('width')).toBe('32');
    expect(mark.getAttribute('height')).toBe('32');
  });

  it('C37: the sidebar search is a pill field that opens Find, or focuses its field on Find', async () => {
    const user = userEvent.setup();
    await renderApp();
    const aside = document.querySelector('aside')!;
    const search = within(aside).getByRole('link', { name: 'Search notes…' });
    expect(search.getAttribute('href')).toBe('#/find');
    expect(search.className).toContain('rounded-pill');
    expect(search.className).toContain('border-border');
    expect(search.querySelector('svg[data-icon="find"]')).not.toBeNull();
    // Above the areas.
    const nav = within(aside).getByRole('navigation', { name: 'Primary' });
    expect(search.compareDocumentPosition(nav) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
    await user.click(search);
    expect(window.location.hash).toBe('#/find');
    const field = await screen.findByRole('searchbox', { name: 'Search titles and aliases' });
    // On Find, the sidebar field puts focus in Find's own field.
    field.blur();
    expect(document.activeElement).not.toBe(field);
    await user.click(search);
    expect(document.activeElement).toBe(field);
    expect(window.location.hash).toBe('#/find');
  });

  it('C37: the current area sits on a sunken pill; the others are muted pills on hover; More stays', async () => {
    window.location.hash = '#/find';
    await renderApp();
    const nav = within(document.querySelector('aside')!).getByRole('navigation', {
      name: 'Primary',
    });
    const find = within(nav).getByRole('link', { name: 'Find' });
    expect(find.getAttribute('aria-current')).toBe('page');
    expect(find.className).toContain('rounded-pill');
    expect(find.className).toContain('bg-sunken');
    const today = within(nav).getByRole('link', { name: 'Today' });
    expect(today.className).toContain('rounded-pill');
    expect(today.className).toContain('text-muted');
    expect(today.className).not.toMatch(/(^|\s)bg-sunken(\s|$)/u);
    expect(within(nav).getByRole('link', { name: 'More' })).toBeTruthy();
  });

  it('C37: Recent rows are one muted Inter line with the title only (no type label)', () => {
    render(
      <AppShell
        route="today"
        onNavigate={() => undefined}
        status={{ kind: 'saved' }}
        recent={[
          { key: 'a', title: 'Sample Alpha', type: 'person', href: '#/note/a' },
          { key: 'b', title: 'Sample Beta', type: 'moc' },
        ]}
      >
        content
      </AppShell>,
    );
    const aside = document.querySelector('aside')!;
    const rows = [...aside.querySelectorAll<HTMLElement>('[data-recent-row]')];
    expect(rows.map((r) => r.textContent)).toEqual(['Sample Alpha', 'Sample Beta']);
    for (const row of rows) {
      expect(row.className).toContain('type-ui');
      expect(row.className).toContain('text-muted');
      expect(row.className).not.toContain('flex-col');
      expect(row.querySelector('.font-reading')).toBeNull();
      expect(row.querySelector('.truncate')).not.toBeNull();
    }
    expect(within(aside).getByRole('link', { name: 'Sample Alpha' }).getAttribute('href')).toBe(
      '#/note/a',
    );
  });

  it('C37: the footer reads "All changes saved" by its dot; the other states keep their labels', async () => {
    const user = userEvent.setup();
    const onOpenStatus = vi.fn();
    const shell = (status: SyncStatus) => (
      <AppShell
        route="today"
        onNavigate={() => undefined}
        status={status}
        onOpenStatus={onOpenStatus}
        recent={[]}
      >
        content
      </AppShell>
    );
    const { rerender } = render(shell({ kind: 'saved' }));
    const footer = () => document.querySelector<HTMLElement>('[data-sidebar-footer]')!;
    expect(within(footer()).queryByText('Sync')).toBeNull();
    const saved = footer().querySelector('[data-status="saved"]')!;
    expect(saved.querySelector('svg')!.getAttribute('data-glyph')).toBe('dot');
    const label = within(footer()).getByText('All changes saved');
    expect(label.className).not.toContain('sr-only');
    const states: [SyncStatus, string, string][] = [
      [{ kind: 'saving' }, 'saving', 'Saving'],
      [{ kind: 'queued', count: 2 }, 'queued', '2 queued'],
      [{ kind: 'conflict' }, 'conflict', 'Conflict'],
      [{ kind: 'not-synced' }, 'not-synced', 'Not synced'],
    ];
    for (const [status, kind, text] of states) {
      rerender(shell(status));
      expect(footer().querySelector(`[data-status="${kind}"]`)!.textContent).toContain(text);
      expect(within(footer()).queryByText('All changes saved')).toBeNull();
    }
    // Conflict, Not synced and N queued stay buttons that open their views.
    const openers: [SyncStatus, RegExp][] = [
      [{ kind: 'conflict' }, /Conflict/u],
      [{ kind: 'not-synced' }, /Not synced/u],
      [{ kind: 'queued', count: 2 }, /2 queued/u],
    ];
    for (const [status, name] of openers) {
      rerender(shell(status));
      onOpenStatus.mockClear();
      await user.click(within(footer()).getByRole('button', { name }));
      expect(onOpenStatus).toHaveBeenCalledWith(status);
    }
  });

  it('C37: a note screen has no top bar at 1024px and above; other screens keep theirs', () => {
    const shell = (topBar: boolean) => (
      <AppShell
        route={null}
        onNavigate={() => undefined}
        status={{ kind: 'saved' }}
        recent={[]}
        title={null}
        back={{ label: 'Find', onBack: () => undefined }}
        ownRow
        wide
        topBar={topBar}
      >
        <h1>Sample note</h1>
      </AppShell>
    );
    const { rerender } = render(shell(false));
    expect(document.querySelector('header')).toBeNull();
    expect(screen.queryByRole('button', { name: 'Back' })).toBeNull();
    rerender(shell(true));
    expect(document.querySelector('header')).not.toBeNull();
    expect(screen.getByRole('button', { name: 'Back' })).toBeTruthy();
  });

  it('opens Today by default with one "Add to today…" composer (Mason, 2026-12-16)', async () => {
    await renderApp();
    expect(screen.getByRole('heading', { level: 1, name: 'Today' })).toBeTruthy();
    const fields = screen.getAllByRole('textbox', { name: 'New topic for today' });
    expect(fields).toHaveLength(1);
    expect((fields[0] as HTMLTextAreaElement).disabled).toBe(false);
    expect((fields[0] as HTMLTextAreaElement).placeholder).toBe('Add to today…');
    expect(fields[0]!.className).toMatch(/min-h-1[14]/);
    // Its add button waits for text.
    const adds = screen.getAllByRole('button', { name: 'Add to today' });
    expect(adds).toHaveLength(1);
    expect(adds[0]!.className).toMatch(/min-h-1[14]|size-11/);
  });

  it('switches screens from the tab bar and marks the current tab', async () => {
    const user = userEvent.setup();
    await renderApp();
    const tabBar = screen
      .getAllByRole('navigation', { name: 'Primary' })
      .find((n) => n.closest('aside') === null)!;
    await user.click(within(tabBar).getByRole('link', { name: 'More' }));
    expect(window.location.hash).toBe('#/more');
    expect(screen.getByRole('heading', { level: 1, name: 'More' })).toBeTruthy();
    expect(within(tabBar).getByRole('link', { name: 'More' }).getAttribute('aria-current')).toBe(
      'page',
    );
    expect(
      within(tabBar).getByRole('link', { name: 'Today' }).getAttribute('aria-current'),
    ).toBeNull();
    // The theme setting lives on More and applies immediately.
    await user.click(screen.getByRole('radio', { name: 'Dark' }));
    expect(document.documentElement.getAttribute('data-theme')).toBe('dark');
  });

  it('follows the URL hash', async () => {
    await renderApp();
    act(() => {
      window.location.hash = '#/find';
      window.dispatchEvent(new HashChangeEvent('hashchange'));
    });
    // The router matches the new URL just after the change.
    expect(await screen.findByRole('heading', { level: 1, name: 'Find' })).toBeTruthy();
    expect(screen.getByRole('searchbox', { name: 'Search titles and aliases' })).toBeTruthy();
  });

  it('skip to content keeps the current screen and focuses the main content', async () => {
    const user = userEvent.setup();
    window.location.hash = '#/find';
    await renderApp();
    await user.click(screen.getByRole('link', { name: 'Skip to content' }));
    expect(window.location.hash).toBe('#/find');
    expect(screen.getByRole('heading', { level: 1, name: 'Find' })).toBeTruthy();
    expect(document.activeElement).toBe(document.getElementById('main'));
  });

  it('wires the sidebar status chip to onOpenStatus', async () => {
    const user = userEvent.setup();
    const onOpenStatus = vi.fn();
    render(
      <AppShell
        route="today"
        onNavigate={() => undefined}
        status={{ kind: 'conflict' }}
        onOpenStatus={onOpenStatus}
        recent={[]}
      >
        content
      </AppShell>,
    );
    const aside = document.querySelector('aside')!;
    await user.click(within(aside).getByRole('button', { name: /Conflict/ }));
    expect(onOpenStatus).toHaveBeenCalledWith({ kind: 'conflict' });
  });

  it('pads the edges that meet the screen with the safe-area insets', async () => {
    await renderApp();
    const header = document.querySelector('header')!;
    expect(header.className).toMatch(/pt-safe/);
    expect(header.className).toMatch(/pl-safe/);
    expect(header.className).toMatch(/pr-safe/);
    const main = document.getElementById('main')!;
    expect(main.className).toContain('env(safe-area-inset-bottom)');
    // No title bar on phones: the content meets the top edge itself (C01).
    expect(main.className).toContain('env(safe-area-inset-top');
  });

  it('has no title bar below 1024px: the eyebrow is the h1, with the status on its row (C01)', async () => {
    window.location.hash = '#/find';
    await renderApp();
    // The header is the wide layout's only.
    const header = document.querySelector<HTMLElement>('header:not([data-note-header])')!;
    expect(header.className).toMatch(/(^|\s)hidden(\s|$)/);
    expect(header.className).toContain('lg:block');
    // Its title repeats the h1, so it is not read twice.
    expect(within(header).queryByRole('heading')).toBeNull();
    const h1 = screen.getByRole('heading', { level: 1, name: 'Find' });
    expect(document.getElementById('main')!.contains(h1)).toBe(true);
    expect(h1.className).toContain('type-label');
    expect(h1.className).toContain('uppercase');
    const row = h1.closest('[data-screen-row]')!;
    expect(row.querySelector('[data-status="saved"]')).not.toBeNull();
    expect(row.querySelector('[data-status]')!.className).toContain('lg:hidden');
  });

  it("Today's eyebrow row is its h1 and carries the status (C01)", async () => {
    await renderApp();
    const h1 = screen.getByRole('heading', { level: 1, name: 'Today' });
    expect(h1.className).toContain('type-label');
    const row = h1.closest('[data-screen-row]')!;
    expect(row.querySelector('[data-status="saved"]')).not.toBeNull();
    // One row, one status below 1024px (the sidebar's is the wide layout's).
    expect(document.querySelectorAll('#main [data-status]')).toHaveLength(1);
  });

  it('a detail screen gets the back-link row with the status; Back is named (C01, C25)', async () => {
    const user = userEvent.setup();
    const onBack = vi.fn();
    render(
      <AppShell
        route={null}
        onNavigate={() => undefined}
        status={{ kind: 'conflict' }}
        onOpenStatus={() => undefined}
        recent={[]}
        title={null}
        back={{ label: 'Find', onBack }}
      >
        <h1>Detail</h1>
      </AppShell>,
    );
    const main = document.getElementById('main')!;
    const link = within(main).getByRole('button', { name: 'Back to Find' });
    expect(link.textContent).toBe('Find');
    expect(link.className).toContain('text-muted');
    expect(link.className).not.toContain('text-accent');
    expect(link.closest('[data-screen-row]')!.querySelector('[data-status="conflict"]')).not.toBe(
      null,
    );
    await user.click(link);
    expect(onBack).toHaveBeenCalledOnce();
  });

  it('keeps a 20px phone gutter from the --space-5 token, or the safe area when wider (C02)', async () => {
    await renderApp();
    const main = document.getElementById('main')!;
    expect(main.className).toContain('pl-[max(var(--space-5),env(safe-area-inset-left))]');
    expect(main.className).toContain('pr-[max(var(--space-5),env(safe-area-inset-right))]');
    expect(main.className).not.toMatch(/(^|\s)px-4(\s|$)|max\(16px/);
  });
});

describe('Recent tab (mobile)', () => {
  const tabBarOf = () =>
    screen
      .getAllByRole('navigation', { name: 'Primary' })
      .find((n) => n.closest('aside') === null)!;

  it('the tab bar is 5 equal tabs, each with a 44px target', async () => {
    await renderApp();
    const tabs = within(tabBarOf()).getAllByRole('link');
    expect(tabs).toHaveLength(5);
    for (const tab of tabs) {
      expect(tab.className).toContain('min-h-11');
      expect(tab.className).toContain('flex-1');
      expect(tab.closest('li')!.className).toContain('flex-1');
    }
  });

  it('opens the Recent screen with the same rows as the sidebar', async () => {
    const user = userEvent.setup();
    const reject = () => Promise.reject(new Error('unused'));
    const api: NotesApi = {
      getIndex: () =>
        Promise.resolve({
          rev: 'r1',
          builtAt: '2026-12-14T00:00:00.000Z',
          nodes: ['Sample Alpha', 'Sample Beta', 'Sample Gamma'].map((title, i) => ({
            id: `n${i}`,
            title,
            aliases: [],
            file: `permanent/n${i}.org`,
            level: 0,
            olp: null,
            tags: [],
            type: 'note' as const,
          })),
          links: [],
        }),
      getNote: reject,
      search: reject,
      createNote: reject,
      saveNote: reject,
    };
    render(
      <ThemeProvider>
        <App api={api} />
      </ThemeProvider>,
    );
    await appReady();
    // Today has recent notes to show (the sidebar lists them) and no list of its own.
    await vi.waitFor(() =>
      expect(document.querySelectorAll('aside [data-recent-row]').length).toBeGreaterThan(0),
    );
    expect(document.getElementById('main')!.textContent).not.toMatch(/recently edited/iu);
    await user.click(within(tabBarOf()).getByRole('link', { name: 'Recent' }));
    await vi.waitFor(() => expect(window.location.hash).toBe('#/recent'));
    const main = document.getElementById('main')!;
    await within(main).findByRole('heading', { level: 1, name: 'Recent' });
    expect(within(tabBarOf()).getByRole('link', { current: 'page' }).textContent).toBe('Recent');
    const rows = (root: ParentNode) =>
      [...root.querySelectorAll('[data-recent-row]')].map((r) => r.textContent);
    await vi.waitFor(() => expect(rows(main).length).toBeGreaterThan(0));
    const screenRows = rows(main);
    expect(screenRows).toEqual(rows(document.querySelector('aside')!));
  });

  it('shows an empty state when nothing is recent', () => {
    render(<RecentScreen recent={[]} />);
    expect(screen.getByText(RECENT_EMPTY)).toBeTruthy();
    expect(document.querySelector('[data-recent-row]')).toBeNull();
  });
});

describe('nav model', () => {
  it('every area is one entry that both the tab bar and the sidebar render', () => {
    expect(NAV_ITEMS.map((i) => i.route)).toEqual(['today', 'find', 'new', 'recent', 'more']);
    // Each route exactly once, with its screen title alongside.
    expect(new Set(NAV_ITEMS.map((i) => i.route)).size).toBe(NAV_ITEMS.length);
    expect([...NAV_ITEMS.map((i) => i.route)].sort()).toEqual([...ROUTES].sort());
    expect(ROUTES.map((r) => SCREEN_TITLES[r])).toEqual([
      'Today',
      'Find',
      'New note',
      'Recent',
      'More',
    ]);
  });

  it('parses routes and falls back to Today', () => {
    expect(parseRoute('#/find')).toBe('find');
    expect(parseRoute('#/more?x=1')).toBe('more');
    expect(parseRoute('')).toBe('today');
    expect(parseRoute('#/nowhere')).toBe('today');
  });
});
