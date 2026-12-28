/** @vitest-environment jsdom */
/**
 * Task 5.3: the Find screen. Titles run on the device over the index snapshot;
 * full text goes to the REAL `/api/search` (buildApp over the read-view
 * fixture remote with an in-memory FTS store), except where a test needs a
 * shape the fixtures do not have (60 notes, a failing server).
 */
import { NotCachedError } from '../offline/cache';
import { act, cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { App } from '../App';
import {
  ApiError,
  type IndexNode,
  type IndexSnapshot,
  type NotesApi,
  type SearchGroup,
} from '../api/client';
import { recentNotes } from '../read/recent';
import { appReady, installMatchMedia, type FakeDarkQuery } from '../test-utils';
import { ThemeProvider } from '../theme/ThemeProvider';
import { READ_VIEW, startFixtureApi, type FixtureApi } from '../../test/fixture-api';
import { titleSearch } from '@org-roam-pocket/org';
import { CREATE_LATER, FindScreen, NEEDS_CONNECTION, NO_MATCH_HINT } from './FindScreen';
import { DEBOUNCE_MS } from './useFullText';

// The real title search, wrapped so a test can see when Find runs it.
vi.mock('@org-roam-pocket/org', async (importOriginal) => {
  const org = await importOriginal<typeof import('@org-roam-pocket/org')>();
  return { ...org, titleSearch: vi.fn(org.titleSearch) };
});

let fx: FixtureApi;
let index: IndexSnapshot;
let mq: FakeDarkQuery;

beforeAll(async () => {
  fx = await startFixtureApi(READ_VIEW);
  index = await fx.api.getIndex();
});
afterAll(async () => {
  await fx.close();
});
beforeEach(() => {
  window.localStorage.clear();
  window.location.hash = '';
  fx.calls.length = 0;
  mq = installMatchMedia(false);
});
afterEach(() => {
  cleanup();
  mq.restore();
  vi.restoreAllMocks();
});

const searchCalls = () => fx.calls.filter((c) => c.url.startsWith('/api/search'));

function renderFind(api: NotesApi = fx.api, snapshot: IndexSnapshot = index) {
  const onOpen = vi.fn<(id: string, heading?: number) => void>();
  render(
    <FindScreen api={api} index={snapshot} recent={recentNotes(snapshot, [])} onOpen={onOpen} />,
  );
  return { onOpen, user: userEvent.setup() };
}

async function renderApp() {
  act(() => {
    window.location.hash = '#/find';
  });
  const result = render(
    <ThemeProvider>
      <App api={fx.api} />
    </ThemeProvider>,
  );
  await appReady();
  return result;
}

const field = () => screen.getByRole('searchbox');
/** Text on screen, not its copy in the screen-reader status line. */
const ON_SCREEN = { ignore: 'script, style, [role="status"]' };
const status = () => screen.getByRole('status');
const chip = (name: RegExp) => screen.getByRole('button', { name });
const rowTitles = () =>
  [...document.querySelectorAll('[data-find] li > button [data-row-title]')].map(
    (e) => e.textContent,
  );
const groups = () => [...document.querySelectorAll<HTMLElement>('[data-result-group]')];

function setOnline(online: boolean) {
  vi.spyOn(window.navigator, 'onLine', 'get').mockImplementation(() => online);
  act(() => {
    window.dispatchEvent(new Event(online ? 'online' : 'offline'));
  });
}

describe('opening Find (AC7, AC17)', () => {
  it('field focused on open', async () => {
    await renderApp();
    const box = await screen.findByRole('searchbox', { name: 'Search titles and aliases' });
    expect(document.activeElement).toBe(box);
  });

  it('Titles default', async () => {
    const { user } = renderFind();
    expect((screen.getByRole('radio', { name: 'Titles' }) as HTMLInputElement).checked).toBe(true);
    expect(field().getAttribute('placeholder')).toBe('Search titles and aliases');
    await user.type(field(), 'compost');
    await user.click(screen.getByRole('radio', { name: 'Full text' }));
    // The query is kept and the placeholder follows the mode.
    expect((field() as HTMLInputElement).value).toBe('compost');
    expect(field().getAttribute('placeholder')).toBe('Search note text');
    expect(screen.getByRole('searchbox', { name: 'Search note text' })).toBe(field());
    await user.click(screen.getByRole('radio', { name: 'Titles' }));
    expect((field() as HTMLInputElement).value).toBe('compost');
  });

  it('field, mode switch and chips sit in a named search landmark', () => {
    renderFind();
    // <search> maps to the search landmark in browsers (jsdom's role table predates it).
    const landmark = document.querySelector('search')!;
    expect(landmark.getAttribute('aria-label')).toBe('Find notes');
    expect(landmark.contains(field())).toBe(true);
    expect(landmark.contains(screen.getByRole('group', { name: 'Search in' }))).toBe(true);
    expect(landmark.contains(screen.getByRole('group', { name: 'Note type' }))).toBe(true);
  });

  it('chips one row', () => {
    renderFind();
    const row = screen.getByRole('group', { name: 'Note type' });
    const cls = row.className.split(/\s+/u);
    expect(cls).toEqual(
      expect.arrayContaining([
        'flex',
        'flex-nowrap',
        'overflow-x-auto',
        'whitespace-nowrap',
        '*:shrink-0',
      ]),
    );
    expect(cls).not.toContain('flex-wrap');
    // Spec order, each with its count (empty query: all nodes of the type).
    expect(
      within(row)
        .getAllByRole('button')
        .map((b) => b.textContent),
    ).toEqual(['All8', 'People1', 'MOCs1', 'Notes3', 'Books1', 'Journal2']);
    expect(chip(/^All/u).getAttribute('aria-pressed')).toBe('true');
  });

  it('spec: opening Find shows Recent', async () => {
    const pat = index.nodes.find((n) => n.title === 'Pat Sample')!;
    const now = new Date();
    const yesterday = new Date(now.getFullYear(), now.getMonth(), now.getDate() - 1, 12);
    window.localStorage.setItem(
      'orp-recent',
      JSON.stringify([{ id: pat.id, at: yesterday.getTime() }]),
    );
    await renderApp();
    const main = document.getElementById('main')!;
    const recent = await within(main).findByRole('heading', { name: 'Recent' });
    const rows = within(recent.closest('section')!).getAllByRole('listitem');
    expect(rows).toHaveLength(5);
    // `PERSON · Pat Sample · Yesterday · 5 backlinks` (the type label is uppercase by CSS).
    const first = rows[0]!;
    expect(first.querySelector('[data-type-label]')!.textContent).toBe('Person');
    expect(first.querySelector('[data-type-label]')!.className).toContain('uppercase');
    expect(first.textContent).toBe('PersonPat SampleYesterday · 5 backlinks');
    // Index-order rows have no date, only the count; a map counts its notes.
    expect(rows.map((r) => r.textContent)).toContain('MOCSample Garden (MOC)5 notes');
  });

  it("default list is the sidebar's Recent list", async () => {
    const pat = index.nodes.find((n) => n.title === 'Pat Sample')!;
    const now = new Date();
    const yesterday = new Date(now.getFullYear(), now.getMonth(), now.getDate() - 1, 12);
    window.localStorage.setItem(
      'orp-recent',
      JSON.stringify([{ id: pat.id, at: yesterday.getTime() }]),
    );
    await renderApp();
    const main = document.getElementById('main')!;
    await within(main).findByRole('heading', { name: 'Recent' });
    const findTitles = () =>
      [...main.querySelectorAll('[data-row-title]')].map((e) => e.textContent);
    const sidebarTitles = () =>
      [...document.querySelectorAll('aside [data-recent-row]')].map((e) => e.textContent);
    await vi.waitFor(() => expect(findTitles().length).toBeGreaterThan(0));
    await vi.waitFor(() => expect(sidebarTitles().length).toBeGreaterThan(0));
    expect(findTitles()).toEqual(sidebarTitles());
  });
});

describe('titles (AC4 to AC6)', () => {
  it('chips show counts and filter', async () => {
    const { user } = renderFind();
    await user.type(field(), 'sample');
    expect(
      within(screen.getByRole('group', { name: 'Note type' }))
        .getAllByRole('button')
        .map((b) => b.textContent),
    ).toEqual(['All3', 'People1', 'MOCs1', 'Notes0', 'Books1', 'Journal0']);
    // Prefix before word-start; at the same tier the shorter title first.
    expect(rowTitles()).toEqual(['Sample Garden (MOC)', 'Pat Sample', 'A Sample Garden Book']);
    expect(screen.getByRole('heading', { name: '3 titles' })).toBeTruthy();
    await user.click(chip(/^People/u));
    expect(chip(/^People/u).getAttribute('aria-pressed')).toBe('true');
    expect(rowTitles()).toEqual(['Pat Sample']);
    await user.click(chip(/^Books/u));
    expect(rowTitles()).toEqual(['A Sample Garden Book']);
    // An alias match says which alias.
    await user.click(chip(/^All/u));
    await user.clear(field());
    await user.type(field(), 'pat s.');
    const row = screen.getByRole('button', { name: /Pat Sample/u });
    expect(row.textContent).toContain('aka Pat S.');
  });

  it('decision 53: date text finds journal days (ISO date and its prefixes)', async () => {
    const { user } = renderFind();
    await user.click(chip(/^Journal/u));
    await user.type(field(), '2026-12');
    expect(rowTitles()).toEqual(['December, 10 2026 (Thu)', 'December, 12 2026 (Sat)']);
    await user.clear(field());
    await user.type(field(), '2026-12-12');
    expect(rowTitles()).toEqual(['December, 12 2026 (Sat)']);
  });

  it('decision 53: today and yesterday follow the device clock, near midnight, under All and Journal', async () => {
    // Local times on each side of midnight; the fixture journal days are Dec 10 and Dec 12.
    vi.useFakeTimers({ toFake: ['Date'] });
    try {
      const cases: [Date, string, string[]][] = [
        [new Date(2026, 11, 12, 23, 59, 30), 'today', ['December, 12 2026 (Sat)']],
        [new Date(2026, 11, 13, 0, 0, 30), 'yesterday', ['December, 12 2026 (Sat)']],
        [new Date(2026, 11, 13, 0, 0, 30), 'today', []],
        [new Date(2026, 11, 11, 0, 0, 5), 'yesterday', ['December, 10 2026 (Thu)']],
      ];
      for (const [now, query, want] of cases) {
        vi.setSystemTime(now);
        for (const filter of [/^All/u, /^Journal/u]) {
          const { user } = renderFind();
          await user.click(chip(filter));
          await user.type(field(), query);
          expect(rowTitles(), `${query} at ${now.toString()} under ${String(filter)}`).toEqual(
            want,
          );
          cleanup();
        }
      }
    } finally {
      vi.useRealTimers();
    }
    expect(Date.now()).toBeGreaterThan(new Date(2026, 11, 14).getTime());
  });

  it('spec: MOC filter lists all MOCs A–Z with header and Sort: name', async () => {
    const node = (id: string, title: string, type: IndexNode['type']): IndexNode => ({
      id,
      title,
      aliases: [],
      file: `${type}/${id}.org`,
      level: 0,
      olp: null,
      tags: [],
      type,
    });
    const snapshot: IndexSnapshot = {
      rev: 'r',
      builtAt: '2026-12-14T00:00:00.000Z',
      nodes: [
        node('m3', 'Zinnia beds (MOC)', 'moc'),
        node('n1', 'Apple note', 'note'),
        node('m1', 'allotment plans (MOC)', 'moc'),
        node('m2', 'Birds (MOC)', 'moc'),
        node('p1', 'Avery Example', 'person'),
      ],
      links: [
        { source: 'm2', dest: 'n1', type: 'id' },
        { source: 'm2', dest: 'p1', type: 'id' },
      ],
    };
    const { user } = renderFind(fx.api, snapshot);
    await user.click(chip(/^MOCs/u));
    expect(screen.getByRole('heading', { name: '3 maps · A–Z' })).toBeTruthy();
    expect(screen.getByText('Sort: name')).toBeTruthy();
    expect(rowTitles()).toEqual(['allotment plans (MOC)', 'Birds (MOC)', 'Zinnia beds (MOC)']);
    expect(screen.getByRole('button', { name: /Birds/u }).textContent).toContain('2 notes');
    await user.click(chip(/^People/u));
    expect(screen.getByRole('heading', { name: '1 person · A–Z' })).toBeTruthy();
  });

  it('an empty MOC query lists every map, past the title page size', async () => {
    const snapshot: IndexSnapshot = {
      ...index,
      // 51 maps, in reverse order so the list has to sort them.
      nodes: Array.from({ length: 51 }, (_, i) => ({
        id: `m${i}`,
        title: `Map ${String(50 - i).padStart(3, '0')} (MOC)`,
        aliases: [],
        file: `moc/m${i}.org`,
        level: 0,
        olp: null,
        tags: [],
        type: 'moc' as const,
      })),
      links: [],
    };
    const { user } = renderFind(fx.api, snapshot);
    await user.click(chip(/^MOCs/u));
    expect(screen.getByRole('heading', { name: '51 maps · A–Z' })).toBeTruthy();
    expect(rowTitles()).toEqual(
      Array.from({ length: 51 }, (_, i) => `Map ${String(i).padStart(3, '0')} (MOC)`),
    );
    expect(screen.queryByRole('button', { name: 'Show more' })).toBeNull();
  });

  it('typing makes no request', async () => {
    const { user } = renderFind();
    await user.type(field(), 'compost');
    expect(rowTitles()).toEqual(['Compost basics']);
    expect(fx.calls).toEqual([]);
  });

  it('title results show the first 50, then Show more', async () => {
    const many: IndexSnapshot = {
      ...index,
      nodes: Array.from({ length: 120 }, (_, i) => ({
        id: `n${i}`,
        title: `Bulb ${String(i).padStart(3, '0')}`,
        aliases: [],
        file: `notes/n${i}.org`,
        level: 0,
        olp: null,
        tags: [],
        type: 'note' as const,
      })),
      links: [],
    };
    const { user } = renderFind(fx.api, many);
    await user.type(field(), 'bulb');
    expect(rowTitles()).toHaveLength(50);
    await user.click(screen.getByRole('button', { name: 'Show more' }));
    expect(rowTitles()).toHaveLength(100);
    await user.click(screen.getByRole('button', { name: 'Show more' }));
    expect(rowTitles()).toHaveLength(120);
    expect(screen.queryByRole('button', { name: 'Show more' })).toBeNull();
  });

  it('keyboard Show more focuses the first added title row', async () => {
    const many: IndexSnapshot = {
      ...index,
      nodes: Array.from({ length: 120 }, (_, i) => ({
        id: `n${i}`,
        title: `Bulb ${String(i).padStart(3, '0')}`,
        aliases: [],
        file: `notes/n${i}.org`,
        level: 0,
        olp: null,
        tags: [],
        type: 'note' as const,
      })),
      links: [],
    };
    const { user } = renderFind(fx.api, many);
    await user.type(field(), 'bulb');
    screen.getByRole('button', { name: 'Show more' }).focus();
    await user.keyboard('{Enter}');
    expect(document.activeElement?.textContent).toContain('Bulb 050');
    // The last page removes the trigger: focus still lands on the first new row.
    screen.getByRole('button', { name: 'Show more' }).focus();
    await user.keyboard('{Enter}');
    expect(screen.queryByRole('button', { name: 'Show more' })).toBeNull();
    expect(document.activeElement?.textContent).toContain('Bulb 100');
  });
});

describe('status announcements', () => {
  it('one polite status line announces settled results, empty states and errors', async () => {
    const search = vi
      .fn<NotesApi['search']>()
      .mockImplementationOnce((q, offset, signal) => fx.api.search(q, offset, signal))
      .mockRejectedValueOnce(new ApiError(500, 'boom'));
    const { user } = renderFind({ ...fx.api, search });
    const region = status();
    expect(region.getAttribute('aria-live')).toBe('polite');
    expect(region.className).toContain('sr-only');
    await user.type(field(), 'sample');
    expect(status().textContent).toBe('3 titles');
    await user.click(chip(/^Notes/u));
    expect(status().textContent).toBe('No titles or aliases match “sample”');
    await user.click(chip(/^All/u));
    await user.clear(field());
    await user.click(chip(/^MOCs/u));
    expect(status().textContent).toBe('1 map · A–Z');
    await user.click(chip(/^All/u));
    await user.click(screen.getByRole('radio', { name: 'Full text' }));
    await user.type(field(), 'roadmap');
    await waitFor(() => expect(status().textContent).toBe('2 notes'));
    await user.click(chip(/^People/u));
    expect(status().textContent).toBe('2 notes · No people in the results so far.');
    await user.click(chip(/^Notes/u));
    expect(status().textContent).toBe('2 notes · 2 notes shown');
    await user.type(field(), 's');
    await waitFor(() => expect(status().textContent).toBe('Full-text search failed.'));
    // The same mounted region throughout.
    expect(status()).toBe(region);
  });

  it('typing on past a title query with no matches announces once, after a pause', async () => {
    const { user } = renderFind();
    await user.type(field(), 'sample');
    expect(status().textContent).toBe('3 titles');
    const said: string[] = [];
    const watch = new MutationObserver(() => said.push(status().textContent ?? ''));
    watch.observe(status(), { childList: true, characterData: true, subtree: true });
    await user.type(field(), 'xyz');
    await waitFor(() =>
      expect(status().textContent).toBe('No titles or aliases match “samplexyz”'),
    );
    watch.disconnect();
    expect(said.filter((s) => s.startsWith('No titles'))).toEqual([
      'No titles or aliases match “samplexyz”',
    ]);
    // Switching mode cancels the pending title line: full text speaks for itself.
    await user.type(field(), 'q');
    await user.click(screen.getByRole('radio', { name: 'Full text' }));
    await waitFor(() => expect(status().textContent).toBe('No notes mention “samplexyzq”'));
    await new Promise((r) => setTimeout(r, DEBOUNCE_MS * 2));
    expect(status().textContent).toBe('No notes mention “samplexyzq”');
  });
});

describe('full text (AC18)', () => {
  it('full text mode shows groups and marks', async () => {
    const { user } = renderFind();
    await user.click(screen.getByRole('radio', { name: 'Full text' }));
    await user.type(field(), 'roadmap');
    expect(await screen.findByRole('heading', { name: '2 notes' })).toBeTruthy();
    expect(
      groups()
        .map((g) => g.querySelector('.font-reading')!.textContent)
        .sort(),
    ).toEqual(['Raised bed layout', 'Seed starting indoors']);
    for (const g of groups()) {
      const marks = [...g.querySelectorAll('mark')];
      expect(marks.map((m) => m.textContent?.toLowerCase())).toEqual(['roadmap']);
      expect(g.querySelector('[data-type-label]')!.textContent).toBe('Note');
    }
    // Only GETs, the last for the whole word (debouncing is timed in its own test).
    expect(searchCalls().every((c) => c.method === 'GET')).toBe(true);
    expect(searchCalls().at(-1)?.url).toBe('/api/search?q=roadmap&offset=0');
    // Chips count the loaded groups and filter them.
    expect(chip(/^Notes/u).textContent).toBe('Notes2');
    await user.click(chip(/^People/u));
    expect(groups()).toEqual([]);
    expect(screen.getByText('No people in the results so far.')).toBeTruthy();
  });

  it('debounces, needs two characters, aborts the stale request and ignores its late answer', async () => {
    vi.useFakeTimers();
    try {
      const pending: {
        q: string;
        signal: AbortSignal;
        resolve: (titles: string[]) => void;
      }[] = [];
      const search = vi.fn<NotesApi['search']>(
        (q, offset, signal) =>
          new Promise((resolve) => {
            pending.push({
              q,
              signal: signal!,
              resolve: (titles) =>
                resolve({
                  rev: 'r',
                  query: q,
                  total: titles.length,
                  offset,
                  groups: titles.map((title, i) => ({
                    id: `${q}-${i}`,
                    title,
                    type: 'note',
                    file: `notes/${q}-${i}.org`,
                    hits: [
                      {
                        nodeId: `${q}-${i}`,
                        heading: null,
                        headingIx: -1,
                        snippet: [{ text: q, mark: true }],
                      },
                    ],
                  })),
                }),
            });
          }),
      );
      renderFind({ ...fx.api, search });
      fireEvent.click(screen.getByRole('radio', { name: 'Full text' }));
      const type = (value: string) => fireEvent.change(field(), { target: { value } });
      const wait = (ms: number) => act(() => vi.advanceTimersByTimeAsync(ms));

      // One character, well past the debounce: too short, nothing requested.
      type('r');
      await wait(DEBOUNCE_MS * 2);
      expect(search).not.toHaveBeenCalled();
      // Two characters: requested once the debounce elapses, not before.
      type('ro');
      await wait(DEBOUNCE_MS - 1);
      expect(search).not.toHaveBeenCalled();
      await wait(1);
      expect(search.mock.calls.map(([q]) => q)).toEqual(['ro']);
      const stale = pending[0]!;
      expect(stale.signal.aborted).toBe(false);
      // Changing the query aborts the request in flight; quick keystrokes make one request.
      for (const value of ['roa', 'road', 'roadm', 'roadma', 'roadmap']) {
        type(value);
        await wait(DEBOUNCE_MS / 4);
      }
      expect(stale.signal.aborted).toBe(true);
      await wait(DEBOUNCE_MS);
      expect(search.mock.calls.map(([q]) => q)).toEqual(['ro', 'roadmap']);
      // The current answer arrives first, the aborted one last: the current results stay.
      await act(async () => pending[1]!.resolve(['Roadmap one', 'Roadmap two']));
      await act(async () => stale.resolve(['Rocket stove']));
      expect(screen.getByRole('heading', { name: '2 notes' })).toBeTruthy();
      expect(groups().map((g) => g.querySelector('.font-reading')!.textContent)).toEqual([
        'Roadmap one',
        'Roadmap two',
      ]);
    } finally {
      vi.useRealTimers();
    }
  });

  it('Show more', async () => {
    const all: SearchGroup[] = Array.from({ length: 60 }, (_, i) => ({
      id: `g${i}`,
      title: `Tulip ${i}`,
      type: 'note',
      file: `notes/g${i}.org`,
      hits: [
        { nodeId: `g${i}`, heading: null, headingIx: -1, snippet: [{ text: 'tulip', mark: true }] },
      ],
    }));
    const search = vi.fn<NotesApi['search']>((q, offset) =>
      Promise.resolve({
        rev: 'r',
        query: q,
        total: 60,
        offset,
        groups: all.slice(offset, offset + 50),
      }),
    );
    const { user } = renderFind({ ...fx.api, search });
    await user.click(screen.getByRole('radio', { name: 'Full text' }));
    await user.type(field(), 'tulip');
    expect(await screen.findByRole('heading', { name: '60 notes' })).toBeTruthy();
    expect(groups()).toHaveLength(50);
    await user.click(screen.getByRole('button', { name: 'Show more' }));
    await waitFor(() => expect(groups()).toHaveLength(60));
    expect(search.mock.calls.map(([q, offset]) => [q, offset])).toEqual([
      ['tulip', 0],
      ['tulip', 50],
    ]);
    expect(screen.queryByRole('button', { name: 'Show more' })).toBeNull();
  });

  it('the two-letter minimum follows the server rule (NFKC, 200-character cut)', async () => {
    const TOO_SHORT = 'Type at least two letters to search note text.';
    const search = vi.fn<NotesApi['search']>((q, offset) =>
      Promise.resolve(
        q === 'zz'
          ? { rev: 'r', query: q, total: 0, offset, groups: [], tooShort: true as const }
          : { rev: 'r', query: q, total: 0, offset, groups: [] },
      ),
    );
    renderFind({ ...fx.api, search });
    fireEvent.click(screen.getByRole('radio', { name: 'Full text' }));
    const type = (value: string) => fireEvent.change(field(), { target: { value } });
    // U+FB03 (the ffi ligature) is one character but three letters after NFKC.
    type('\uFB03');
    await waitFor(() => expect(search.mock.calls.map(([q]) => q)).toEqual(['\uFB03']));
    // The server only reads the first 200 characters: the b is past them.
    type(`a${' '.repeat(200)}b`);
    expect(await screen.findByText(TOO_SHORT, ON_SCREEN)).toBeTruthy();
    await act(() => new Promise((r) => setTimeout(r, DEBOUNCE_MS * 2)));
    expect(search).toHaveBeenCalledTimes(1);
    // A server that still answers "too short" shows the minimum, not "no notes".
    type('zz');
    await waitFor(() => expect(search).toHaveBeenCalledTimes(2));
    expect(await screen.findByText(TOO_SHORT, ON_SCREEN)).toBeTruthy();
    expect(screen.queryByText(/No notes mention/u, ON_SCREEN)).toBeNull();
  });

  it('Show more does nothing for results of an earlier query', async () => {
    const all: SearchGroup[] = Array.from({ length: 60 }, (_, i) => ({
      id: `g${i}`,
      title: `Tulip ${i}`,
      type: 'note',
      file: `notes/g${i}.org`,
      hits: [
        { nodeId: `g${i}`, heading: null, headingIx: -1, snippet: [{ text: 'tulip', mark: true }] },
      ],
    }));
    // The new query's answer is held until released.
    let release: () => void = () => undefined;
    const search = vi.fn<NotesApi['search']>(async (q, offset) => {
      if (q !== 'tulip') await new Promise<void>((r) => (release = r));
      return { rev: 'r', query: q, total: 60, offset, groups: all.slice(offset, offset + 50) };
    });
    const { user } = renderFind({ ...fx.api, search });
    await user.click(screen.getByRole('radio', { name: 'Full text' }));
    await user.type(field(), 'tulip');
    await screen.findByRole('heading', { name: '60 notes' });
    await user.type(field(), 's');
    await waitFor(() => expect(search).toHaveBeenCalledTimes(2));
    // The tulip results stay on screen, marked busy; their Show more is inactive.
    const more = screen.getByRole('button', { name: 'Show more' });
    expect(more.getAttribute('aria-disabled')).toBe('true');
    await user.click(more);
    expect(search.mock.calls.map(([q, offset]) => [q, offset])).toEqual([
      ['tulip', 0],
      ['tulips', 0],
    ]);
    act(() => release());
    await waitFor(() =>
      expect(
        screen.getByRole('button', { name: 'Show more' }).getAttribute('aria-disabled'),
      ).toBeNull(),
    );
    expect(groups()).toHaveLength(50);
  });

  it('Show more after an index rebuild reloads page one instead of appending', async () => {
    const group = (n: number): SearchGroup => ({
      id: `g${n}`,
      title: `Tulip ${n}`,
      type: 'note',
      file: `notes/g${n}.org`,
      hits: [
        { nodeId: `g${n}`, heading: null, headingIx: -1, snippet: [{ text: 'tulip', mark: true }] },
      ],
    });
    // Revision r1 ranks g0–g59; r2 adds g99 ahead of them (61 notes).
    const r1 = Array.from({ length: 60 }, (_, i) => group(i));
    const r2 = [group(99), ...r1];
    let rev = 'r1';
    const search = vi.fn<NotesApi['search']>((q, offset) => {
      const all = rev === 'r1' ? r1 : r2;
      return Promise.resolve({
        rev,
        query: q,
        total: all.length,
        offset,
        groups: all.slice(offset, offset + 50),
      });
    });
    const { user } = renderFind({ ...fx.api, search });
    await user.click(screen.getByRole('radio', { name: 'Full text' }));
    await user.type(field(), 'tulip');
    await screen.findByRole('heading', { name: '60 notes' });
    rev = 'r2';
    await user.click(screen.getByRole('button', { name: 'Show more' }));
    await screen.findByRole('heading', { name: '61 notes' });
    expect(search.mock.calls.map(([q, offset]) => [q, offset])).toEqual([
      ['tulip', 0],
      ['tulip', 50],
      ['tulip', 0],
    ]);
    // Page one of r2, no duplicate of g49 and the new top note present.
    const ids = groups().map((g) => g.textContent);
    expect(ids).toHaveLength(50);
    expect(ids[0]).toContain('Tulip 99');
    expect(new Set(ids).size).toBe(50);
    // Paging carries on in r2.
    await user.click(screen.getByRole('button', { name: 'Show more' }));
    await waitFor(() => expect(groups()).toHaveLength(61));
    expect(search.mock.calls.at(-1)?.[1]).toBe(50);
  });

  it('keyboard Show more that meets a rebuild with no matches keeps focus in Find', async () => {
    const r1: SearchGroup[] = Array.from({ length: 60 }, (_, n) => ({
      id: `g${n}`,
      title: `Tulip ${n}`,
      type: 'note',
      file: `notes/g${n}.org`,
      hits: [
        { nodeId: `g${n}`, heading: null, headingIx: -1, snippet: [{ text: 'tulip', mark: true }] },
      ],
    }));
    let rev = 'r1';
    const search = vi.fn<NotesApi['search']>((q, offset) => {
      const all = rev === 'r1' ? r1 : [];
      return Promise.resolve({
        rev,
        query: q,
        total: all.length,
        offset,
        groups: all.slice(offset, offset + 50),
      });
    });
    const { user } = renderFind({ ...fx.api, search });
    await user.click(screen.getByRole('radio', { name: 'Full text' }));
    await user.type(field(), 'tulip');
    await screen.findByRole('heading', { name: '60 notes' });
    // The rebuild removed every match: page one of r2 replaces the results with none.
    rev = 'r2';
    screen.getByRole('button', { name: 'Show more' }).focus();
    await user.keyboard('{Enter}');
    await waitFor(() => expect(status().textContent).toBe('No notes mention “tulip”'));
    expect(document.activeElement).toBe(field());
  });

  it('keyboard Show more keeps focus while loading, then moves to the new results', async () => {
    // Notes 0–49 and 55–59 are notes; 50–54 are people.
    const all: SearchGroup[] = Array.from({ length: 60 }, (_, i) => ({
      id: `g${i}`,
      title: `Tulip ${i}`,
      type: i >= 50 && i < 55 ? 'person' : 'note',
      file: `notes/g${i}.org`,
      hits: [
        { nodeId: `g${i}`, heading: null, headingIx: -1, snippet: [{ text: 'tulip', mark: true }] },
      ],
    }));
    let release: () => void = () => undefined;
    const search = vi.fn<NotesApi['search']>(async (q, offset) => {
      if (offset > 0) await new Promise<void>((r) => (release = r));
      return {
        rev: 'r',
        query: q,
        total: 60,
        offset,
        groups: all.slice(offset, offset + 5 + (offset ? 0 : 45)),
      };
    });
    const { user } = renderFind({ ...fx.api, search });
    vi.useFakeTimers({ shouldAdvanceTime: true });
    await user.click(screen.getByRole('radio', { name: 'Full text' }));
    await user.type(field(), 'tulip');
    await screen.findByRole('heading', { name: '60 notes' });
    // People only: the next page (50–54) adds rows for this chip.
    await user.click(chip(/^People/u));
    const more = screen.getByRole('button', { name: 'Show more' });
    more.focus();
    await user.keyboard('{Enter}');
    act(() => {
      vi.advanceTimersByTime(200);
    });
    const loading = screen.getByRole('button', { name: 'Loading…' });
    expect(loading.getAttribute('aria-disabled')).toBe('true');
    expect((loading as HTMLButtonElement).disabled).toBe(false);
    expect(document.activeElement).toBe(loading);
    // Activating it again while loading starts nothing.
    await user.keyboard('{Enter}');
    expect(search).toHaveBeenCalledTimes(2);
    act(() => release());
    await waitFor(() => expect(document.activeElement?.textContent).toContain('Tulip 50'));
    // The last page (55–59) adds no person: focus goes to the list heading.
    screen.getByRole('button', { name: 'Show more' }).focus();
    await user.keyboard('{Enter}');
    act(() => release());
    await waitFor(() => expect(document.activeElement?.tagName).toBe('H2'));
    expect(document.activeElement?.textContent).toBe('60 notes');
    vi.useRealTimers();
  });

  it('snippet opens heading', async () => {
    const { user, onOpen } = renderFind();
    await user.click(screen.getByRole('radio', { name: 'Full text' }));
    await user.type(field(), 'roadmap');
    await screen.findByRole('heading', { name: '2 notes' });
    const beds = groups().find((g) => g.textContent?.includes('Raised bed layout'))!;
    const seeds = groups().find((g) => g.textContent?.includes('Seed starting indoors'))!;
    // The raised-bed hit is under its first heading ("Next season", ordinal 0).
    const bedSnippet = beds.querySelector<HTMLButtonElement>('[data-snippet]')!;
    expect(bedSnippet.textContent).toContain('Next season');
    await user.click(bedSnippet);
    expect(onOpen).toHaveBeenLastCalledWith(fx.idOf('Raised bed layout'), 0);
    // A preamble hit opens the note at the top; the group title opens the note.
    await user.click(seeds.querySelector<HTMLButtonElement>('[data-snippet]')!);
    expect(onOpen).toHaveBeenLastCalledWith(fx.idOf('Seed starting indoors'), undefined);
    await user.click(within(beds).getByRole('button', { name: /^Note\s*Raised bed layout$/u }));
    expect(onOpen).toHaveBeenLastCalledWith(fx.idOf('Raised bed layout'));
  });

  it('snippet opens the note at its heading through the app route', async () => {
    // jsdom has no scrollIntoView: record the text of each element scrolled to.
    const scrolled: string[] = [];
    const original = Element.prototype.scrollIntoView;
    Element.prototype.scrollIntoView = function (this: Element) {
      // Without the heading's stars in the margin (aria-hidden, batch 9).
      const copy = this.cloneNode(true) as Element;
      copy.querySelectorAll('[data-org="stars"]').forEach((e) => e.remove());
      scrolled.push(copy.textContent ?? '');
    };
    try {
      await renderApp();
      const user = userEvent.setup();
      await user.click(await screen.findByRole('radio', { name: 'Full text' }));
      await user.type(field(), 'roadmap');
      await screen.findByRole('heading', { name: '2 notes' });
      const beds = groups().find((g) => g.textContent?.includes('Raised bed layout'))!;
      await user.click(beds.querySelector<HTMLButtonElement>('[data-snippet]')!);
      await waitFor(() =>
        expect(window.location.hash).toBe(`#/note/${fx.idOf('Raised bed layout')}?h=0`),
      );
      await screen.findByRole('heading', { level: 1, name: 'Raised bed layout' });
      await waitFor(() => expect(scrolled).toEqual(['Next season']));
      // Focus follows the view: the heading scrolled to, not the removed button.
      expect(document.activeElement?.tagName).toMatch(/^H[2-4]$/u);
      expect(document.activeElement?.textContent).toBe('*Next season');
      expect(document.activeElement?.getAttribute('tabindex')).toBe('-1');
    } finally {
      Element.prototype.scrollIntoView = original;
    }
  });

  it('full text error shows retry', async () => {
    const search = vi
      .fn<NotesApi['search']>()
      .mockRejectedValueOnce(new ApiError(500, 'boom'))
      .mockImplementation((q, offset, signal) => fx.api.search(q, offset, signal));
    const { user } = renderFind({ ...fx.api, search });
    await user.click(screen.getByRole('radio', { name: 'Full text' }));
    await user.type(field(), 'compost');
    expect(await screen.findByText('Full-text search failed.', ON_SCREEN)).toBeTruthy();
    const retryButton = screen.getByRole('button', { name: 'Retry' });
    retryButton.focus();
    await user.click(retryButton);
    expect(await screen.findByRole('heading', { name: /^\d+ notes?$/u })).toBeTruthy();
    // The Retry button unmounts on success; focus must not fall to <body>
    // (loading-feedback spec).
    expect(document.activeElement).not.toBe(document.body);
  });

  it('typing in full text skips the title search', async () => {
    const { user } = renderFind();
    await user.click(screen.getByRole('radio', { name: 'Full text' }));
    const ranked = vi.mocked(titleSearch).mock.calls.length;
    await user.type(field(), 'roadmap');
    await screen.findByRole('heading', { name: '2 notes' });
    expect(
      vi
        .mocked(titleSearch)
        .mock.calls.slice(ranked)
        .map(([, q]) => q),
    ).toEqual([]);
    // Back in Titles the query is ranked on the device again.
    await user.click(screen.getByRole('radio', { name: 'Titles' }));
    expect(vi.mocked(titleSearch)).toHaveBeenLastCalledWith(
      expect.anything(),
      'roadmap',
      'All',
      expect.anything(),
    );
  });

  it('stale results stay at full opacity while the next query is pending', async () => {
    const search = vi
      .fn<NotesApi['search']>()
      .mockImplementationOnce((q, offset, signal) => fx.api.search(q, offset, signal))
      .mockImplementation(() => new Promise(() => undefined));
    const { user } = renderFind({ ...fx.api, search });
    await user.click(screen.getByRole('radio', { name: 'Full text' }));
    await user.type(field(), 'roadmap');
    const heading = await screen.findByRole('heading', { name: '2 notes' });
    await user.type(field(), 's');
    await waitFor(() => expect(search).toHaveBeenCalledTimes(2));
    const section = heading.closest('section')!;
    expect(section.getAttribute('aria-busy')).toBe('true');
    expect(screen.getByRole('status').textContent).toBe('Searching…');
    expect(section.querySelector('ul')!.className).not.toContain('opacity');
    expect(groups()).toHaveLength(2);
  });
});

describe('no results (AC19)', () => {
  it('spec: no title results actions', async () => {
    const { user } = renderFind();
    await user.type(field(), 'qqzx');
    expect(screen.getByText('No titles or aliases match “qqzx”', ON_SCREEN)).toBeTruthy();
    const create = screen.getByRole('button', { name: 'Create note “qqzx”' }) as HTMLButtonElement;
    expect(create.disabled).toBe(true);
    expect(document.getElementById(create.getAttribute('aria-describedby')!)!.textContent).toBe(
      CREATE_LATER,
    );
    await user.click(screen.getByRole('button', { name: 'Search full text for “qqzx”' }));
    // The button is gone with its empty state: focus returns to the field.
    expect(document.activeElement).toBe(field());
    expect((screen.getByRole('radio', { name: 'Full text' }) as HTMLInputElement).checked).toBe(
      true,
    );
    expect((field() as HTMLInputElement).value).toBe('qqzx');
    expect(await screen.findByText('No notes mention “qqzx”', ON_SCREEN)).toBeTruthy();
  });

  it('spec: no title results under a type chip point to the other types’ matches', async () => {
    const { user } = renderFind();
    await user.type(field(), 'qqzx');
    // All selected: the generic hint, then Search full text and Create note second.
    expect(screen.getByText(NO_MATCH_HINT, ON_SCREEN)).toBeTruthy();
    const empty = document.querySelector<HTMLElement>('[data-empty-state]')!;
    expect(within(empty).getAllByRole('button')[1]!.textContent).toBe('Create note “qqzx”');
    await user.clear(field());
    await user.type(field(), 'sample');
    await user.click(chip(/^Notes/u));
    expect(screen.getByText('Other types have 3 matches: choose All.', ON_SCREEN)).toBeTruthy();
    expect(screen.queryByText(NO_MATCH_HINT, ON_SCREEN)).toBeNull();
    await user.clear(field());
    await user.type(field(), 'pat sample');
    expect(screen.getByText('Other types have 1 match: choose All.', ON_SCREEN)).toBeTruthy();
    expect(screen.queryByText(NO_MATCH_HINT, ON_SCREEN)).toBeNull();
  });

  it('spec: full text also empty', async () => {
    const { user } = renderFind();
    await user.click(screen.getByRole('radio', { name: 'Full text' }));
    await user.type(field(), 'qqzx');
    expect(await screen.findByText('No notes mention “qqzx”', ON_SCREEN)).toBeTruthy();
    const create = screen.getByRole('button', { name: 'Create note “qqzx”' }) as HTMLButtonElement;
    expect(create.disabled).toBe(true);
    expect(screen.getByText(CREATE_LATER)).toBeTruthy();
    expect(searchCalls()).toHaveLength(1);
  });
  it('an earlier empty answer shows Searching, not no matches, for the next query', async () => {
    vi.useFakeTimers({ shouldAdvanceTime: true });
    const search = vi
      .fn<NotesApi['search']>()
      .mockImplementationOnce((q, offset, signal) => fx.api.search(q, offset, signal))
      .mockImplementation(() => new Promise(() => undefined));
    const { user } = renderFind({ ...fx.api, search });
    await user.click(screen.getByRole('radio', { name: 'Full text' }));
    await user.type(field(), 'qqzx');
    expect(await screen.findByText('No notes mention “qqzx”', ON_SCREEN)).toBeTruthy();
    await user.type(field(), 'y');
    expect(screen.queryByText(/^No notes mention/u)).toBeNull();
    await waitFor(() => expect(search).toHaveBeenCalledTimes(2));
    expect(screen.queryByText(/^No notes mention/u)).toBeNull();
    act(() => {
      vi.advanceTimersByTime(2000);
    });
    expect(document.querySelector('[data-wait-status]')?.textContent).toBe('Searching…');
    vi.useRealTimers();
  });

  it('tasks.md 3.7: loaded rows stay on a slow page, then on a failed page', async () => {
    const page1: SearchGroup[] = [
      {
        id: 'g0',
        title: 'Tulip 0',
        type: 'note',
        file: 'notes/g0.org',
        hits: [
          { nodeId: 'g0', heading: null, headingIx: -1, snippet: [{ text: 'tulip', mark: true }] },
        ],
      },
    ];
    let pageTwo: 'pending' | 'fail' | 'ok' = 'pending';
    let release: () => void = () => undefined;
    const search = vi.fn<NotesApi['search']>(async (q, offset) => {
      if (offset > 0) {
        await new Promise<void>((r) => (release = r));
        if (pageTwo === 'fail') throw new ApiError(500, 'boom');
      }
      return { rev: 'r', query: q, total: 2, offset, groups: offset === 0 ? page1 : [] };
    });
    const { user } = renderFind({ ...fx.api, search });
    await user.click(screen.getByRole('radio', { name: 'Full text' }));
    await user.type(field(), 'tulip');
    await screen.findByRole('heading', { name: '2 notes' });
    expect(groups().map((g) => g.textContent?.includes('Tulip 0'))).toEqual([true]);
    await user.click(screen.getByRole('button', { name: 'Show more' }));
    // Still loading page 2: page 1's row is untouched.
    expect(groups().map((g) => g.textContent?.includes('Tulip 0'))).toEqual([true]);
    pageTwo = 'fail';
    act(() => release());
    await screen.findByText('Could not load more results.');
    // The failed page did not remove what had already loaded.
    expect(groups().map((g) => g.textContent?.includes('Tulip 0'))).toEqual([true]);
    expect(screen.getByRole('button', { name: 'Show more' })).toBeTruthy();
  });
});

describe('offline (AC20)', () => {
  it('offline: from cache line', async () => {
    setOnline(false);
    const { user } = renderFind();
    expect(screen.getByText(/^From cache · updated /u)).toBeTruthy();
    await user.type(field(), 'pat');
    expect(rowTitles()).toEqual(['Pat Sample']);
    expect(screen.getByText(/^From cache · updated /u)).toBeTruthy();
    expect(fx.calls).toEqual([]);
    setOnline(true);
    expect(screen.queryByText(/^From cache/u)).toBeNull();
  });

  it('offline with no copy of the notes on this device (batch 11): full text needs a connection', async () => {
    setOnline(false);
    // The API (createApp's offline cache) has no copy to search: NotCachedError.
    const { user } = renderFind({ ...fx.api, search: () => Promise.reject(new NotCachedError()) });
    await user.click(screen.getByRole('radio', { name: 'Full text' }));
    await user.type(field(), 'roadmap');
    expect(await screen.findByText(NEEDS_CONNECTION, ON_SCREEN)).toBeTruthy();
    expect(searchCalls()).toEqual([]);
    await user.click(screen.getByRole('button', { name: 'Search titles' }));
    expect(document.activeElement).toBe(field());
    expect((screen.getByRole('radio', { name: 'Titles' }) as HTMLInputElement).checked).toBe(true);
  });
});
