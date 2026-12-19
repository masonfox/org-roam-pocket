/** @vitest-environment jsdom */
/**
 * Task 4.2 (and the read-only guarantee): the read view against the REAL API
 * over a fixture remote, for a person, a MOC and a plain note, from both
 * fixture corpora. No mocks between the view and the API handlers.
 */
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { act, cleanup, render, screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { App } from '../src/App';
import { installDialogPolyfill, installMatchMedia, type FakeDarkQuery } from '../src/test-utils';
import { ThemeProvider } from '../src/theme/ThemeProvider';
import { EDGE_NOTES, READ_VIEW, startFixtureApi, type FixtureApi } from './fixture-api';

let mq: FakeDarkQuery;
let restoreDialog: () => void;

beforeEach(() => {
  window.localStorage.clear();
  mq = installMatchMedia(false);
  restoreDialog = installDialogPolyfill();
});
afterEach(() => {
  cleanup();
  mq.restore();
  restoreDialog();
  window.location.hash = '';
});

async function openNote(fx: FixtureApi, title: string) {
  act(() => {
    window.location.hash = `#/note/${encodeURIComponent(fx.idOf(title))}`;
  });
  render(
    <ThemeProvider>
      <App api={fx.api} />
    </ThemeProvider>,
  );
  const header = await screen.findByRole('heading', { level: 1, name: title });
  return header.closest('[data-note-header]') as HTMLElement;
}

const metaText = (header: HTMLElement) =>
  header.querySelector('[data-note-meta]')?.textContent?.replace(/\s+/gu, ' ').trim();

describe('read view against the API: read-view fixtures', () => {
  let fx: FixtureApi;
  beforeAll(async () => {
    fx = await startFixtureApi(READ_VIEW);
  });
  afterAll(async () => {
    await fx.close();
  });

  it('person note: "Person · in <MOC>", title, aka and created, journal backlinks with snippets', async () => {
    const header = await openNote(fx, 'Pat Sample');
    const label = header.querySelector('p')!;
    expect(label.textContent?.replace(/\s+/gu, ' ')).toBe('Person · in Sample Garden (MOC)');
    const parent = within(label).getByRole('link', { name: 'Sample Garden (MOC)' });
    expect(parent.getAttribute('href')).toBe(
      `#/note/${encodeURIComponent(fx.idOf('Sample Garden (MOC)'))}`,
    );
    expect(metaText(header)).toBe('aka Pat S., Pat · created Nov 5, 2026 · linked from 5');
    // File tags as chips: the bare word (C08).
    expect(within(header).getByRole('list', { name: 'Tags' }).textContent).toBe('person');
    // Linked from · N: journal rows carry a snippet, other rows do not.
    const linked = document.querySelector('[data-backlinks]') as HTMLElement;
    expect(within(linked).getByRole('heading').textContent?.replace(/\s+/gu, ' ')).toBe(
      'Linked from · , 5',
    );
    const journal = within(linked).getByRole('button', { name: /December, 10 2026 \(Thu\)/u });
    expect(within(journal).getByText('Journal')).toBeTruthy();
    expect(journal.textContent).toContain('Talked with Pat Sample over the fence');
    const book = within(linked).getByRole('button', { name: /A Sample Garden Book/u });
    expect(within(book).getByText('Book')).toBeTruthy();
    expect(book.querySelector('.line-clamp-2')).toBeNull();
  });

  it('person note: the ID is never shown and the body renders lists and links', async () => {
    await openNote(fx, 'Pat Sample');
    const text = document.body.textContent ?? '';
    expect(text).not.toContain(fx.idOf('Pat Sample'));
    expect(text).not.toContain(':PROPERTIES:');
    expect(text).not.toContain('#+title');
    const body = document.querySelector('[data-note-body]') as HTMLElement;
    expect(body.querySelectorAll('[data-checkbox]')).toHaveLength(2);
    const compost = within(body).getByRole('link', { name: 'compost' });
    expect(compost.getAttribute('href')).toBe(
      `#/note/${encodeURIComponent(fx.idOf('Compost basics'))}`,
    );
    const mail = within(body).getByRole('link', { name: 'pat@example.com' });
    expect(mail.getAttribute('href')).toBe('mailto:pat@example.com');
  });

  it('MOC note: Notes with the count and one tappable row per entry, with type labels', async () => {
    const header = await openNote(fx, 'Sample Garden (MOC)');
    expect(header.querySelector('p')?.textContent).toBe('MOC');
    const moc = document.querySelector('[data-moc-entries]') as HTMLElement;
    // A title heading with the count right-aligned (C30), no "·" separator.
    expect(within(moc).getByRole('heading').textContent).toMatch(/^Notes, 5$/u);
    const rows = within(moc).getAllByRole('button', { name: /./u });
    const entryRows = rows.filter(
      (r) => !/Add a note/u.test(r.textContent ?? '') && !r.hasAttribute('data-icon-button'),
    );
    expect(entryRows.map((r) => r.textContent)).toEqual([
      'NoteCompost basics',
      'NoteSeed starting indoors',
      'NoteRaised bed layout',
      'PersonPat Sample',
      'BookA Sample Garden Book',
    ]);
    expect(entryRows.every((r) => !(r as HTMLButtonElement).disabled)).toBe(true);
    const add = within(moc).getByRole('button', { name: 'Add a note to this map' });
    // A map tagged moc takes entries (batch 12).
    expect((add as HTMLButtonElement).disabled).toBe(false);
    // Rows open the note; Back returns.
    await userEvent.click(entryRows[0]!);
    expect(await screen.findByRole('heading', { level: 1, name: 'Compost basics' })).toBeTruthy();
  });

  it('note: TODO heading with tag chip and a styled timestamp; table; quote; missing links', async () => {
    await openNote(fx, 'Compost basics');
    const body = document.querySelector('[data-note-body]') as HTMLElement;
    const todo = within(body).getByRole('heading', { name: /Turn the pile/u });
    expect(todo.querySelector('[data-org="todo"]')?.textContent).toBe('TODO');
    expect(todo.textContent).toContain('weekly');
    const planning = body.querySelector('[data-org="planning"]')!;
    expect(planning.querySelector('time')?.textContent).toBe('<2026-12-16 Wed>');
    expect(
      within(body)
        .getByRole('heading', { name: /Build the second bay/u })
        .querySelector('[data-org="done"]'),
    ).not.toBeNull();
    expect(within(body).getByRole('table')).toBeTruthy();
    expect(
      within(body)
        .getAllByRole('columnheader')
        .map((c) => c.textContent),
    ).toEqual(['Material', 'Type', 'Parts']);
    expect(body.querySelector('blockquote')?.textContent).toContain('Turn the heap');
    const missing = body.querySelectorAll('[data-link="missing"]');
    expect([...missing].map((m) => m.textContent)).toEqual([
      "leaf mould (doesn't exist yet)",
      "Worm Bin (doesn't exist yet)",
      'old note (note not found)',
    ]);
    const external = within(body).getByRole('link', { name: 'an invented guide' });
    expect(external.getAttribute('target')).toBe('_blank');
    expect(external.getAttribute('rel')).toBe('noopener noreferrer');
    // This note has backlinks (a journal day and the MOC).
    expect(document.querySelector('[data-backlinks]')).not.toBeNull();
  });

  it('a note without backlinks hides the section', async () => {
    await openNote(fx, 'Raised bed layout');
    // Only the MOC links here.
    const linked = document.querySelector('[data-backlinks]') as HTMLElement;
    expect(within(linked).getAllByRole('button')).toHaveLength(1);
    cleanup();
    await openNote(fx, 'December, 12 2026 (Sat)');
    expect(document.querySelector('[data-backlinks]')).toBeNull();
    expect(screen.queryByText(/Linked from/u)).toBeNull();
  });

  it('is read-only: only GET requests, the remote does not move, files are unchanged (Edit without typing included)', async () => {
    const before = await fx.remoteHead();
    const files = [
      'people/pat_sample.org',
      'maps/garden_sample.org',
      'permanent/compost_basics.org',
    ];
    const texts = files.map((f) => readFileSync(join(fx.remote.appDir, f), 'utf8'));
    fx.calls.length = 0;
    for (const title of ['Pat Sample', 'Sample Garden (MOC)', 'Compost basics']) {
      await openNote(fx, title);
      // Switch to Edit (the editor loads) and back without typing: still nothing is sent.
      await userEvent.click(screen.getByRole('radio', { name: 'Edit' }));
      await screen.findByRole('textbox', { name: 'Note text' });
      await userEvent.click(await screen.findByRole('radio', { name: 'Read' }));
      await screen.findByRole('heading', { level: 1, name: title });
      cleanup();
    }
    expect(fx.calls.length).toBeGreaterThan(0);
    expect(fx.calls.filter((c) => c.method !== 'GET')).toEqual([]);
    expect(fx.calls.every((c) => c.body === null)).toBe(true);
    expect(fx.calls.every((c) => /^\/api\/(index|notes\/[^/]+)$/u.test(c.url))).toBe(true);
    expect(await fx.remoteHead()).toBe(before);
    expect(files.map((f) => readFileSync(join(fx.remote.appDir, f), 'utf8'))).toEqual(texts);
  });

  it('the note text from the API is not altered by rendering', async () => {
    const note = await fx.api.getNote(fx.idOf('Compost basics'));
    const copy = note.text;
    const frozen = Object.freeze({ ...note });
    const api = { ...fx.api, getNote: async () => frozen };
    act(() => {
      window.location.hash = `#/note/${encodeURIComponent(note.id)}`;
    });
    render(<App api={api} />);
    await screen.findByRole('heading', { level: 1, name: 'Compost basics' });
    expect(frozen.text).toBe(copy);
    expect(copy).toBe(readFileSync(join(READ_VIEW, 'permanent/compost_basics.org'), 'utf8'));
  });
});

describe('read view against the API: edge-notes fixtures (person, MOC, note)', () => {
  let fx: FixtureApi;
  beforeAll(async () => {
    fx = await startFixtureApi(EDGE_NOTES);
  });
  afterAll(async () => {
    await fx.close();
  });

  it('person: aliases, date-only created, backlinks from journal (snippet), MOC and book', async () => {
    const header = await openNote(fx, 'Sample Person');
    expect(header.querySelector('p')?.textContent).toBe('Person');
    expect(metaText(header)).toBe('aka Sam Person, Sam · created Dec 13, 2026 · linked from 6');
    const linked = document.querySelector('[data-backlinks]') as HTMLElement;
    const day = within(linked).getByRole('button', { name: /December, 13 2026/u });
    expect(day.textContent).toContain('Lunch with Sample Person about Sample Topic (MOC).');
  });

  it('MOC: entries as written, a note listed twice shown once (decision 3), trailing text as detail', async () => {
    await openNote(fx, 'Sample Topic (MOC)');
    const moc = document.querySelector('[data-moc-entries]') as HTMLElement;
    expect(within(moc).getByRole('heading').textContent).toMatch(/^Notes, 2$/u);
    const rows = within(moc)
      .getAllByRole('button')
      .filter(
        (b) => !/Add a note/u.test(b.textContent ?? '') && !b.hasAttribute('data-icon-button'),
      );
    expect(rows.map((r) => r.textContent)).toEqual(['NoteSample Idea', 'PersonSample Person']);
    // The file still lists it twice: Read changes nothing in it.
    const body = document.querySelector('[data-note-body]') as HTMLElement;
    expect(body.textContent).not.toContain('listed twice on purpose');
  });

  it('note: "Note · in <MOC>" from #+parent; source blocks shown verbatim', async () => {
    const header = await openNote(fx, 'Sample Idea');
    expect(header.querySelector('p')?.textContent?.replace(/\s+/gu, ' ')).toBe(
      'Note · in Sample Topic (MOC)',
    );
    expect(metaText(header)).toBe('created Dec 13, 2026 · linked from 2');
    const body = document.querySelector('[data-note-body]') as HTMLElement;
    expect(body.querySelector('pre[data-lang="python"]')?.textContent).toMatch(
      /^print\("\[\[id:[^\]]+\]\]"\)$/u,
    );
  });
});
