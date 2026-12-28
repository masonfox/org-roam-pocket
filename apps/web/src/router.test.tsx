/** @vitest-environment jsdom */
/**
 * TanStack Router on the hash history (design.md D14): every URL the
 * hand-written hash routing understood opens the same screen, the URL is left
 * as it was, navigation never scrolls the window, and Back keeps its in-app
 * rule for the router's own pushes too. The table matches
 * `refactor-query-router-decision.md`.
 */
import { act, cleanup, render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { IndexSnapshot, NoteResponse, NotesApi } from './api/client';
import { App, createApp } from './App';
import { goBack, markOpenedEntry } from './shell/history';
import {
  NAV_ITEMS,
  parseLocation,
  ROUTES,
  routerPath,
  SCREEN_TITLES,
  type AppLocation,
} from './shell/nav';
import { appReady, flushQueued, installMatchMedia, type FakeDarkQuery } from './test-utils';
import { ThemeProvider } from './theme/ThemeProvider';
import { WIDE_QUERY } from './shell/wide';

const INDEX: IndexSnapshot = {
  rev: 'r1',
  builtAt: '2026-12-14T00:00:00.000Z',
  nodes: [],
  links: [],
};

const noteFor = (id: string): NoteResponse => ({
  id,
  title: 'Sample Shed',
  aliases: [],
  file: 'permanent/sample_shed.org',
  level: 0,
  olp: null,
  tags: [],
  type: 'note',
  rev: 'r1',
  text: '#+title: Sample Shed\n\n* Tools\n* Seeds\n* Pots\n',
  backlinks: [],
});

let mq: FakeDarkQuery;
let scrolledTo: string[];
const scrollIntoView = Element.prototype.scrollIntoView;
beforeEach(() => {
  window.localStorage.clear();
  mq = installMatchMedia(false);
  scrolledTo = [];
  Element.prototype.scrollIntoView = function (this: Element) {
    // The heading's text, without its stars in the margin (aria-hidden, batch 9).
    const copy = this.cloneNode(true) as Element;
    copy.querySelectorAll('[data-org="stars"]').forEach((e) => e.remove());
    scrolledTo.push(copy.textContent ?? '');
  };
});
afterEach(() => {
  cleanup();
  mq.restore();
  Element.prototype.scrollIntoView = scrollIntoView;
  window.history.replaceState(null, '', '#');
});

function api() {
  const getNote = vi.fn<NotesApi['getNote']>((id) => Promise.resolve(noteFor(id)));
  const value: NotesApi = {
    getIndex: () => Promise.resolve(INDEX),
    getNote,
    search: () => Promise.reject(new Error('unused')),
    createNote: () => Promise.reject(new Error('unused')),
    saveNote: () => Promise.reject(new Error('unused')),
  };
  return { value, getNote };
}

async function openAt(hash: string) {
  window.history.replaceState(null, '', hash === '' ? window.location.pathname : hash);
  markOpenedEntry();
  const a = api();
  render(
    <ThemeProvider>
      <App api={a.value} />
    </ThemeProvider>,
  );
  await appReady();
  return a;
}

const tabBar = () =>
  screen.getAllByRole('navigation', { name: 'Primary' }).find((n) => n.closest('aside') === null)!;

/** What is on screen, in the shell's terms. */
/** The label of the tab marked current. */
const currentTab = () => within(tabBar()).getByRole('link', { current: 'page' }).textContent;

async function shown(getNote: ReturnType<typeof api>['getNote']): Promise<AppLocation> {
  if (screen.queryByRole('button', { name: /^Back to /u })) {
    await screen.findByRole('heading', { level: 1, name: 'Sample Shed' });
    const id = getNote.mock.calls[0]![0];
    const heading = ['Tools', 'Seeds', 'Pots'].findIndex((h) => scrolledTo.includes(h));
    return heading >= 0 ? { route: null, noteId: id, heading } : { route: null, noteId: id };
  }
  const current = within(tabBar()).getByRole('link', { current: 'page' });
  const route = current.getAttribute('href')!.slice(2) as keyof typeof SCREEN_TITLES;
  expect(screen.getByRole('heading', { level: 1, name: SCREEN_TITLES[route] })).toBeTruthy();
  return { route, noteId: null };
}

/**
 * Every URL form the hand-written routing read, with what it opened. The
 * second half are forms where the router's own matching would read another
 * note ID (a trailing or doubled slash, a second `#`) or open a note where the
 * old parser opened Today: they must open what the old parser read.
 */
const LEGACY_URLS: [hash: string, opened: AppLocation][] = [
  ['', { route: 'today', noteId: null }],
  ['#', { route: 'today', noteId: null }],
  ['#/', { route: 'today', noteId: null }],
  ['#/today', { route: 'today', noteId: null }],
  ['#/find', { route: 'find', noteId: null }],
  ['#/new', { route: 'new', noteId: null }],
  ['#/recent', { route: 'find', noteId: null }],
  ['#/settings', { route: 'settings', noteId: null }],
  ['#/settings?x=1', { route: 'settings', noteId: null }],
  ['#/?q=abc', { route: 'today', noteId: null }],
  ['#/find/extra', { route: 'find', noteId: null }],
  ['#find', { route: 'find', noteId: null }],
  ['#/nowhere', { route: 'today', noteId: null }],
  ['#/Find', { route: 'today', noteId: null }],
  ['#/note/abc', { route: null, noteId: 'abc' }],
  ['#/note/2026-12-10', { route: null, noteId: '2026-12-10' }],
  ['#/note/abc%20def', { route: null, noteId: 'abc def' }],
  ['#/note/a%2Fb', { route: null, noteId: 'a/b' }],
  ['#/note/a/b', { route: null, noteId: 'a/b' }],
  ['#/note/%C3%A9t%C3%A9', { route: null, noteId: 'été' }],
  ['#note/abc', { route: null, noteId: 'abc' }],
  ['#/note/abc?h=2', { route: null, noteId: 'abc', heading: 2 }],
  ['#/note/abc?h=002', { route: null, noteId: 'abc', heading: 2 }],
  ['#/note/abc?h=1&h=2', { route: null, noteId: 'abc', heading: 1 }],
  ['#/note/abc?h=x', { route: null, noteId: 'abc' }],
  ['#/note/abc?h=1234567', { route: null, noteId: 'abc' }],
  ['#/note/', { route: 'today', noteId: null }],
  ['#/note/%E0%A4%A', { route: 'today', noteId: null }],
  ['#/note/abc/', { route: null, noteId: 'abc/' }],
  ['#/note/abc#xyz', { route: null, noteId: 'abc#xyz' }],
  ['#/note/abc/?h=1', { route: null, noteId: 'abc/', heading: 1 }],
  ['#/note//abc', { route: null, noteId: '/abc' }],
  ['#/note/a//b', { route: null, noteId: 'a//b' }],
  ['#/note/abc%2F', { route: null, noteId: 'abc/' }],
  ['#/note/a%23b', { route: null, noteId: 'a#b' }],
  ['#/note/a%3Fb?h=1', { route: null, noteId: 'a?b', heading: 1 }],
  ['#/note/a+b', { route: null, noteId: 'a+b' }],
  ['#/note/%20', { route: null, noteId: ' ' }],
  ['#/note/50%25', { route: null, noteId: '50%' }],
  ['#//note/abc', { route: 'today', noteId: null }],
  ['#/find?h=1', { route: 'find', noteId: null }],
  ['#/note/abc?h=1#x', { route: null, noteId: 'abc' }],
];

describe('every legacy URL opens the same screen', () => {
  it.each(LEGACY_URLS)('%s', async (hash, opened) => {
    // The table is what the hand-written parser read.
    expect(parseLocation(hash)).toEqual(opened);
    const { getNote } = await openAt(hash);
    expect(await shown(getNote)).toEqual(opened);
    // Every request for the note asked for the old parser's ID.
    for (const [id] of getNote.mock.calls) expect(id).toBe(opened.noteId);
    // The router leaves the address as it was.
    expect(window.location.hash).toBe(hash === '#' ? '' : hash);
  });
});

describe('navigation', () => {
  it('tabs and notes keep the URLs the app made before', async () => {
    const user = userEvent.setup();
    await openAt('#/today');
    await user.click(within(tabBar()).getByRole('link', { name: 'Find' }));
    expect(window.location.hash).toBe('#/find');
    await user.click(within(tabBar()).getByRole('link', { name: 'Settings' }));
    expect(window.location.hash).toBe('#/settings');
  });

  it.each([
    ['#/find/extra', 'find'],
    ['#find', 'find'],
    ['#/find?x=1', 'find'],
    ['#/settings?x=1', 'settings'],
    ['#/nowhere', 'today'],
  ] as const)(
    'tapping the current tab at %s adds the canonical address as an entry; Back returns to the form typed',
    async (typed, route) => {
      const user = userEvent.setup();
      const title = SCREEN_TITLES[route];
      const tab = NAV_ITEMS.find((n) => n.route === route)!.label;
      await openAt(typed);
      expect(within(tabBar()).getByRole('link', { current: 'page' }).textContent).toBe(tab);
      await user.click(within(tabBar()).getByRole('link', { name: tab }));
      await waitFor(() => expect(window.location.hash).toBe(`#/${route}`));
      // A new entry, not a replacement: Back returns to the address as typed.
      act(() => window.history.back());
      await waitFor(() => expect(window.location.hash).toBe(typed));
      await waitFor(() => expect(currentTab()).toBe(tab));
      expect(screen.getByRole('heading', { level: 1, name: title })).toBeTruthy();
    },
  );

  it('tapping the current tab at the canonical address adds no entry', async () => {
    const user = userEvent.setup();
    await openAt('#/settings');
    await user.click(within(tabBar()).getByRole('link', { name: 'Find' }));
    await waitFor(() => expect(currentTab()).toBe('Find'));
    await user.click(within(tabBar()).getByRole('link', { name: 'Find' }));
    expect(window.location.hash).toBe('#/find');
    // The second tap added no entry: Back returns to Settings (an entry of its
    // own would leave the address at #/find).
    act(() => window.history.back());
    await waitFor(() => expect(window.location.hash).toBe('#/settings'));
    await waitFor(() => expect(currentTab()).toBe('Settings'));
  });

  it('narrowed to the router: it never scrolls (only a restored preview does, design 6)', async () => {
    const user = userEvent.setup();
    const scrollTo = vi.fn();
    const original = window.scrollTo;
    window.scrollTo = scrollTo as typeof window.scrollTo;
    try {
      // Settings has no scroll-restore feature at all (tasks.md 7.1 covers
      // only Note and Today), so any `scrollTo` seen navigating to and from
      // it can only be the router's own, never a restored position's.
      await openAt('#/today');
      await user.click(within(tabBar()).getByRole('link', { name: 'Settings' }));
      await waitFor(() => expect(window.location.hash).toBe('#/settings'));
      await user.click(within(tabBar()).getByRole('link', { name: 'Find' }));
      act(() => {
        window.location.hash = '#/settings';
      });
      await screen.findByRole('heading', { level: 1, name: 'Settings' });
      await flushQueued();
      expect(scrollTo).not.toHaveBeenCalled();
    } finally {
      window.scrollTo = original;
    }
  });

  it("the router's own scroll-restoration option stays off (what removes its listener)", () => {
    const { router } = createApp(api().value);
    expect(router.options.scrollRestoration).toBe(false);
    // router.tsx deletes the router's own `onRendered` subscriber (the one
    // that would scroll the window on every navigation even with
    // `scrollRestoration: false`); this fails if that removal regresses.
    expect([...router.subscribers].some((s) => s.eventType === 'onRendered')).toBe(false);
  });
});

describe('Back with the router', () => {
  it('after tab pushes, Back steps back within the app, then goes to Today', async () => {
    const user = userEvent.setup();
    await openAt('#/note/abc');
    // A tab push (the router's pushState, no hashchange), then Back.
    await user.click(within(tabBar()).getByRole('link', { name: 'Settings' }));
    expect(window.location.hash).toBe('#/settings');
    const popped = new Promise((r) => window.addEventListener('popstate', r, { once: true }));
    goBack();
    await popped;
    await waitFor(() => expect(window.location.hash).toBe('#/note/abc'));
    expect(await screen.findByRole('button', { name: /^Back to /u })).toBeTruthy();
    // The note is the deep-linked entry: Back goes to Today as a new entry.
    const back = vi.spyOn(window.history, 'back');
    await user.click(screen.getByRole('button', { name: /^Back to /u }));
    expect(back).not.toHaveBeenCalled();
    back.mockRestore();
    expect(window.location.hash).toBe('#/today');
    expect(await screen.findByRole('heading', { level: 1, name: 'Today' })).toBeTruthy();
  });
});

describe('the heading search (?h=)', () => {
  it('an invalid h is cleared in the router match, not passed on raw', () => {
    const { router } = createApp(api().value);
    for (const h of ['x', '1234567', '-1', '']) {
      const leaf = router.matchRoutes('/note/abc', { h }).at(-1)!;
      expect(leaf.routeId).toBe('/note/$id');
      expect((leaf.search as Record<string, unknown>).h).toBeUndefined();
    }
    const valid = router.matchRoutes('/note/abc', { h: '2' }).at(-1)!;
    expect((valid.search as Record<string, unknown>).h).toBe(2);
  });

  it.each(['#/note/seeds-1?h=x', '#/note/seeds-1?h=1234567', '#/note/seeds-1'])(
    '%s: a heading node opens scrolled to its own heading, as before',
    async (hash) => {
      window.history.replaceState(null, '', hash);
      markOpenedEntry();
      const getNote = vi.fn<NotesApi['getNote']>((id) =>
        Promise.resolve({
          ...noteFor(id),
          title: 'Seeds',
          level: 1,
          olp: ['Sample Shed'],
          text: '#+title: Sample Shed\n\n* Tools\n* Seeds\n:PROPERTIES:\n:ID:       seeds-1\n:END:\n* Pots\n',
        }),
      );
      render(
        <ThemeProvider>
          <App api={{ ...api().value, getNote }} />
        </ThemeProvider>,
      );
      await appReady();
      await waitFor(() => expect(scrolledTo).toContain('Seeds'));
      expect(scrolledTo).not.toContain('Tools');
      expect(getNote.mock.calls.map(([id]) => id)).toEqual(['seeds-1']);
    },
  );
});

describe('the shell reads its area from the typed routes', () => {
  it('every area route declares its area, and the note route declares a note', () => {
    const { router } = createApp(api().value);
    const leaf = (path: string) => router.matchRoutes(path, {}).at(-1)!;
    for (const route of ROUTES) expect(leaf(`/${route}`).staticData).toEqual({ area: route });
    expect(leaf('/').staticData).toEqual({ area: 'today' });
    expect(leaf('/note/abc').staticData).toEqual({ note: true });
    // Batch 8: the title step belongs to New.
    expect(leaf('/new/note').staticData).toEqual({ area: 'new' });
  });

  it('#/tasks is an area route', async () => {
    const { router } = createApp(api().value);
    expect(router.matchRoutes('/tasks', {}).at(-1)!.staticData).toEqual({ area: 'tasks' });
    await openAt('#/tasks');
    expect(currentTab()).toBe('Tasks');
    // Tasks is a lazy chunk: wait for it rather than weaken the assertion.
    expect(await screen.findByRole('heading', { level: 1, name: 'Tasks' })).toBeTruthy();
  });

  it('#/recent opens Find', async () => {
    await openAt('#/recent');
    expect(currentTab()).toBe('Find');
    expect(screen.getByRole('heading', { level: 1, name: 'Find' })).toBeTruthy();
    // The router leaves the address as it was.
    expect(window.location.hash).toBe('#/recent');
  });

  it.each([
    ['#/more', '#/settings'],
    ['#/more?x=1', '#/settings?x=1'],
  ])('old More link %s opens Settings and the address becomes %s', async (typed, canonical) => {
    const before = window.history.length;
    await openAt(typed);
    expect(currentTab()).toBe('Settings');
    expect(screen.getByRole('heading', { level: 1, name: 'Settings' })).toBeTruthy();
    // Rewritten in place: no extra history entry, and Settings is the area on screen.
    expect(window.location.hash).toBe(canonical);
    expect(window.history.length).toBe(before);
  });

  it('only the exact #/more address is rewritten (#/morex is Today)', async () => {
    await openAt('#/morex');
    expect(currentTab()).toBe('Today');
    expect(window.location.hash).toBe('#/morex');
  });
});

describe('the history adapter (routerPath)', () => {
  it.each([
    // In the router's own form: passed through, search included.
    // The quick search's hand-off: a query, and Full text for it.
    ['#/find?q=abc', '/find?q=abc'],
    ['#/find?q=abc&mode=text', '/find?q=abc&mode=text'],
    ['#/find?q=a+b', '/find?q=a+b'],
    // Not in the router's own form (Titles is never written): read as plain Find.
    ['#/find?q=abc&mode=titles', '/find'],
    ['#/find?mode=text', '/find'],
    ['#/settings?x=1', '/settings?x=1'],
    ['#/find?h=1', '/find'],
    ['#/today?h=1', '/today?h=1'],
    ['#/note/abc?h=2', '/note/abc?h=2'],
    ['#/note/abc?h=2&x=1', '/note/abc?h=2&x=1'],
    ['#/note/a%2Fb', '/note/a%2Fb'],
    ['#/today', '/today'],
    ['#/?q=abc', '/?q=abc'],
    // Any other form: the router's form of what the old parser reads.
    ['#find', '/find'],
    ['#/find/extra', '/find'],
    // Batch 9: a real date has a route of its own; anything else stays Today.
    ['#/today/2026-12-15', '/today/2026-12-15'],
    ['#/today/2026-02-30', '/today'],
    ['#/today/2026-12-15/x', '/today'],
    ['#/today/2026-12-15?x=1', '/today'],
    ['#/today/yesterday', '/today'],
    // Batch 10: the conflict view and the Not synced detail.
    ['#/conflict/c12', '/conflict/c12'],
    ['#/conflict/note%3Aabc', '/conflict/note%3Aabc'],
    ['#/conflict/c1/x', '/today'],
    ['#/not-synced', '/not-synced'],
    ['#/settings?x=1&x=2', '/settings'],
    // settings-reorg: the four sub-screens and About (a section of the wide page
    // only); any other name is the root.
    ['#/settings/appearance', '/settings/appearance'],
    ['#/settings/sidebar', '/settings/sidebar'],
    ['#/settings/sync', '/settings/sync'],
    ['#/settings/offline', '/settings/offline'],
    ['#/settings/sync?x=1', '/settings/sync'],
    ['#/settings/about', '/settings/about'],
    ['#/settings/nothing', '/settings'],
    ['#/settings/toString', '/settings'],
    ['#/settings/sync/x', '/settings'],
    ['#/more/sync', '/settings'],
    ['#/more?x=1&x=2', '/settings'],
    ['#/find?q=a b', '/find'],
    ['#/find?', '/find'],
    // The old Recent tab's address (app-shell "Old Recent link").
    ['#/recent', '/find'],
    ['#/note/abc?h=002', '/note/abc?h=2'],
    ['#/note/abc?h=x', '/note/abc'],
    ['#/note/abc?h=1#x', '/note/abc'],
    ['#/note/a/b', '/note/a%2Fb'],
    ['#note/abc', '/note/abc'],
    ['#//note/abc', '/today'],
    ['#/?q=a b', '/'],
    ['#?q=abc', '/today'],
    ['', '/'],
    // Batch 8: New's title step has a route of its own; New takes ?title=.
    ['#/new/note', '/new/note'],
    ['#/new/moc?title=Sample+Topic', '/new/moc?title=Sample+Topic'],
    ['#/new/person?title=Robin%20Sample', '/new/person?title=Robin+Sample'],
    ['#/new/note?x=1', '/new/note'],
    ['#/new/journal', '/new'],
    ['#/new/note/extra', '/new'],
    ['#/new?title=Sample+Topic', '/new?title=Sample+Topic'],
    ['#/new?x=1', '/new'],
  ])('%s → %s', (hash, path) => {
    expect(routerPath(hash)).toBe(path);
  });

  it('a search the router reads as typed reaches it; the screen and address stay as before', async () => {
    window.history.replaceState(null, '', '#/settings?x=1');
    markOpenedEntry();
    const app = createApp(api().value);
    render(
      <ThemeProvider>
        <App app={app} />
      </ThemeProvider>,
    );
    await appReady();
    expect(app.router.state.location.search).toEqual({ x: '1' });
    expect(within(tabBar()).getByRole('link', { current: 'page' }).textContent).toBe('Settings');
    expect(window.location.hash).toBe('#/settings?x=1');
    // A hash change and Back through the browser's history keep it so.
    act(() => {
      window.location.hash = '#/new?title=Sample+Topic';
    });
    await waitFor(() =>
      expect(app.router.state.location.search).toEqual({ title: 'Sample Topic' }),
    );
    await waitFor(() => expect(currentTab()).toBe('New'));
    act(() => window.history.back());
    await waitFor(() => expect(window.location.hash).toBe('#/settings?x=1'));
    await waitFor(() => expect(app.router.state.location.search).toEqual({ x: '1' }));
    await waitFor(() => expect(currentTab()).toBe('Settings'));
  });

  it('#/find?q=<query>&mode=text starts Find on that query in Full text, then leaves a plain #/find', async () => {
    window.history.replaceState(null, '', '#/find?q=abc&mode=text');
    markOpenedEntry();
    const app = createApp(api().value);
    render(
      <ThemeProvider>
        <App app={app} />
      </ThemeProvider>,
    );
    await appReady();
    const field = await screen.findByRole('searchbox', { name: 'Search note text' });
    expect((field as HTMLInputElement).value).toBe('abc');
    expect(screen.getByRole('radio', { name: 'Full text' })).toHaveProperty('checked', true);
    await waitFor(() => expect(window.location.hash).toBe('#/find'));
    expect(currentTab()).toBe('Find');
  });

  it('batch 8: #/new/<template>?title= opens the title step on reload, on a hash change and on Back', async () => {
    window.history.replaceState(null, '', '#/new/person?title=Robin+Sample');
    markOpenedEntry();
    const app = createApp(api().value);
    render(
      <ThemeProvider>
        <App app={app} />
      </ThemeProvider>,
    );
    await appReady();
    expect(app.router.state.location.pathname).toBe('/new/person');
    expect(currentTab()).toBe('New');
    expect(screen.getByLabelText('Name')).toHaveProperty('value', 'Robin Sample');
    act(() => {
      window.location.hash = '#/new/moc';
    });
    await waitFor(() => expect(screen.getByLabelText('Title')).toBeTruthy());
    expect(currentTab()).toBe('New');
    act(() => window.history.back());
    await waitFor(() => expect(window.location.hash).toBe('#/new/person?title=Robin+Sample'));
    await waitFor(() =>
      expect(screen.getByLabelText('Name')).toHaveProperty('value', 'Robin Sample'),
    );
    // An unknown template shows the cards.
    act(() => {
      window.location.hash = '#/new/journal';
    });
    await waitFor(() => expect(screen.getByRole('list', { name: 'Templates' })).toBeTruthy());
  });

  it('batch 9: #/today/<date> opens that day on reload, on a hash change and on Back', async () => {
    window.history.replaceState(null, '', '#/today/2026-12-05');
    markOpenedEntry();
    const app = createApp(api().value);
    render(
      <ThemeProvider>
        <App app={app} />
      </ThemeProvider>,
    );
    await appReady();
    expect(app.router.state.location.pathname).toBe('/today/2026-12-05');
    expect(currentTab()).toBe('Today');
    expect(screen.getByText('December, 05 2026 (Sat)')).toBeTruthy();
    act(() => {
      window.location.hash = '#/today/2026-11-21';
    });
    await waitFor(() => expect(screen.getByText('November, 21 2026 (Sat)')).toBeTruthy());
    expect(currentTab()).toBe('Today');
    act(() => window.history.back());
    await waitFor(() => expect(window.location.hash).toBe('#/today/2026-12-05'));
    await waitFor(() => expect(screen.getByText('December, 05 2026 (Sat)')).toBeTruthy());
    // A date that is not real is Today, as the old parser read it.
    act(() => {
      window.location.hash = '#/today/2026-02-30';
    });
    await waitFor(() => expect(app.router.state.location.pathname).toBe('/today'));
    expect(currentTab()).toBe('Today');
  });

  it('batch 10: #/conflict/<id> and #/not-synced open on reload, on a hash change and on Back', async () => {
    window.history.replaceState(null, '', '#/not-synced');
    markOpenedEntry();
    const app = createApp(api().value);
    render(
      <ThemeProvider>
        <App app={app} />
      </ThemeProvider>,
    );
    await appReady();
    expect(app.router.state.location.pathname).toBe('/not-synced');
    // Not live: no server details, so the device could not reach it.
    expect(screen.getByRole('heading', { name: 'Not synced' })).toBeTruthy();
    act(() => {
      window.location.hash = '#/conflict/c9';
    });
    await waitFor(() => expect(app.router.state.location.pathname).toBe('/conflict/c9'));
    expect(await screen.findByText('This conflict is no longer open.')).toBeTruthy();
    act(() => window.history.back());
    await waitFor(() => expect(window.location.hash).toBe('#/not-synced'));
    await waitFor(() => expect(screen.getByRole('heading', { name: 'Not synced' })).toBeTruthy());
  });

  it('batch 11: #/queue opens the queued list on reload, on a hash change and on Back', async () => {
    window.history.replaceState(null, '', '#/queue');
    markOpenedEntry();
    const app = createApp(api().value);
    render(
      <ThemeProvider>
        <App app={app} />
      </ThemeProvider>,
    );
    await appReady();
    expect(app.router.state.location.pathname).toBe('/queue');
    expect(await screen.findByRole('heading', { name: 'Queued on this device' })).toBeTruthy();
    act(() => {
      window.location.hash = '#/more';
    });
    await waitFor(() => expect(app.router.state.location.pathname).toBe('/settings'));
    act(() => window.history.back());
    await waitFor(() => expect(window.location.hash).toBe('#/queue'));
    expect(await screen.findByRole('heading', { name: 'Queued on this device' })).toBeTruthy();
  });

  it('the index route takes its search as typed too: #/?q=abc opens Today, on reload and Back', async () => {
    // Reload: the app opens on the address.
    window.history.replaceState(null, '', '#/?q=abc');
    markOpenedEntry();
    const app = createApp(api().value);
    render(
      <ThemeProvider>
        <App app={app} />
      </ThemeProvider>,
    );
    await appReady();
    expect(app.router.state.location.pathname).toBe('/');
    expect(app.router.state.location.search).toEqual({ q: 'abc' });
    expect(currentTab()).toBe('Today');
    expect(screen.getByRole('heading', { level: 1, name: SCREEN_TITLES.today })).toBeTruthy();
    expect(window.location.hash).toBe('#/?q=abc');
    // Away and Back through the browser's history.
    act(() => {
      window.location.hash = '#/find';
    });
    await waitFor(() => expect(currentTab()).toBe('Find'));
    act(() => window.history.back());
    await waitFor(() => expect(window.location.hash).toBe('#/?q=abc'));
    await waitFor(() => expect(app.router.state.location.search).toEqual({ q: 'abc' }));
    await waitFor(() => expect(currentTab()).toBe('Today'));
    expect(app.router.state.location.pathname).toBe('/');
  });
});

describe('Settings sub-routes (settings-reorg)', () => {
  const heading = () => screen.getByRole('heading', { level: 1 }).textContent;
  const row = (name: string) =>
    document.querySelector<HTMLAnchorElement>(`a[data-settings-row="${name}"]`)!;
  const onRoot = () => waitFor(() => expect(row('appearance')).toBeTruthy());
  const at = (name: string) => waitFor(() => expect(heading()).toBe(name));

  it.each([
    ['appearance', 'Appearance'],
    ['sidebar', 'Sidebar title'],
    ['sync', 'Sync details'],
    ['offline', 'Offline copy'],
  ])('#/settings/%s opens on load, keeps the tab and leaves the address', async (to, name) => {
    await openAt(`#/settings/${to}`);
    await at(name);
    expect(currentTab()).toBe('Settings');
    expect(window.location.hash).toBe(`#/settings/${to}`);
    expect(screen.getByRole('button', { name: 'Back to Settings' })).toBeTruthy();
    // Opened by its address: focus is left alone.
    expect(document.activeElement).toBe(document.body);
  });

  it('an unknown sub-route shows the root', async () => {
    await openAt('#/settings/nothing');
    await onRoot();
    expect(heading()).toBe('Settings');
    expect(currentTab()).toBe('Settings');
    expect(screen.queryByRole('button', { name: 'Back to Settings' })).toBeNull();
  });

  it('drill-in focuses the heading; the back link and browser Back focus the row', async () => {
    const user = userEvent.setup();
    await openAt('#/settings');
    await user.click(row('sync'));
    await at('Sync details');
    expect(window.location.hash).toBe('#/settings/sync');
    await waitFor(() =>
      expect(document.activeElement).toBe(screen.getByRole('heading', { level: 1 })),
    );
    const back = vi.spyOn(window.history, 'back');
    await user.click(screen.getByRole('button', { name: 'Back to Settings' }));
    expect(back).toHaveBeenCalledOnce();
    back.mockRestore();
    await onRoot();
    expect(window.location.hash).toBe('#/settings');
    await waitFor(() => expect(document.activeElement).toBe(row('sync')));

    await user.click(row('sidebar'));
    await at('Sidebar title');
    act(() => window.history.back());
    await onRoot();
    await waitFor(() => expect(document.activeElement).toBe(row('sidebar')));
  });

  it('the back link of a sub-screen opened by its address replaces it with the root', async () => {
    const user = userEvent.setup();
    await openAt('#/settings/offline');
    const length = window.history.length;
    const back = vi.spyOn(window.history, 'back');
    await user.click(screen.getByRole('button', { name: 'Back to Settings' }));
    await onRoot();
    expect(back).not.toHaveBeenCalled();
    back.mockRestore();
    expect(window.location.hash).toBe('#/settings');
    expect(window.history.length).toBe(length);
  });

  it('the Settings tab returns to the root, and leaving Settings forgets the row', async () => {
    const user = userEvent.setup();
    await openAt('#/settings');
    await user.click(row('appearance'));
    await at('Appearance');
    await user.click(within(tabBar()).getByRole('link', { name: 'Find' }));
    await waitFor(() => expect(currentTab()).toBe('Find'));
    await user.click(within(tabBar()).getByRole('link', { name: 'Settings' }));
    await onRoot();
    expect(window.location.hash).toBe('#/settings');
    expect(document.activeElement).not.toBe(row('appearance'));
  });

  it('at 1024px and above a sub-route shows the one page, with no back link', async () => {
    const original = window.matchMedia;
    window.matchMedia = ((query: string) => ({
      ...original(query),
      matches: query === '(min-width: 64rem)',
    })) as typeof window.matchMedia;
    await openAt('#/settings/sidebar');
    expect(heading()).toBe('Settings');
    expect(screen.getByRole('radiogroup', { name: 'Theme' })).toBeTruthy();
    expect(screen.getByRole('textbox', { name: 'Sidebar title' })).toBeTruthy();
    expect(screen.queryByRole('button', { name: /^Back/u })).toBeNull();
    window.matchMedia = original;
  });
});

describe('Settings on a wide screen (settings-reorg L3)', () => {
  it('a section address is the one page on that section; the nav leaves the address', async () => {
    const narrow = window.matchMedia;
    window.matchMedia = ((query: string) => ({
      ...narrow(query),
      matches: query === WIDE_QUERY,
    })) as typeof window.matchMedia;
    try {
      await openAt('#/settings/sidebar');
      const sidebar = await screen.findByRole('region', { name: 'Sidebar' });
      await waitFor(() => expect(document.activeElement).toBe(sidebar));
      const length = window.history.length;
      const nav = screen.getByRole('navigation', { name: 'Settings sections' });
      await userEvent.click(within(nav).getByRole('link', { name: 'About' }));
      expect(document.activeElement).toBe(screen.getByRole('region', { name: 'About' }));
      expect(window.location.hash).toBe('#/settings/sidebar');
      expect(window.history.length).toBe(length);
    } finally {
      window.matchMedia = narrow;
    }
  });
});
