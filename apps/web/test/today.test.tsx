/** @vitest-environment jsdom */
/**
 * Task 9.2 (and the client half of 9.1 and 9.3): Today against the REAL API
 * and git (a local bare remote seeded from fixtures/read-view plus
 * fixtures/journal-days), with an injected device clock. Every journal write
 * is awaited through its own promise (a real commit and push), never a fixed
 * time limit (c03-flake.md).
 */
import { execFileSync } from 'node:child_process';
import { appendTopic, appendUnderTopic, newJournalText } from '@org-roam-pocket/org';
import {
  act,
  cleanup,
  fireEvent,
  render,
  renderHook,
  screen,
  waitFor,
  within,
} from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { QueryClientProvider } from '@tanstack/react-query';
import type { ReactNode } from 'react';
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import type { JournalRequest, NotesApi } from '../src/api/client';
import { createQueryClient } from '../src/api/queries';
import { App, createApp } from '../src/App';
import type { Clock } from '../src/journal/clock';
import { captureDay, topicRequest } from '../src/journal/requests';
import { EMPTY_TODAY, firstLineNote, SUBTOPIC_PLACEHOLDER } from '../src/journal/TodayScreen';
import { JOURNAL_NEEDS_CONNECTION, useJournalWrite } from '../src/journal/useJournalWrite';
import { markOpenedEntry } from '../src/shell/history';
import {
  appReady,
  installDialogPolyfill,
  installMatchMedia,
  type FakeDarkQuery,
} from '../src/test-utils';
import { ThemeProvider } from '../src/theme/ThemeProvider';
import { JOURNAL_DAYS, READ_VIEW, startFixtureApi, type FixtureApi } from './fixture-api';

let mq: FakeDarkQuery;
let restoreDialog: () => void;
let fx: FixtureApi;
/** The device clock the app reads; each test sets it. */
let now = new Date(2026, 11, 14, 9, 30);
const clock: Clock = () => now;

beforeAll(async () => {
  fx = await startFixtureApi([READ_VIEW, JOURNAL_DAYS]);
});
afterAll(async () => {
  await fx.close();
});
beforeEach(() => {
  window.localStorage.clear();
  mq = installMatchMedia(false);
  restoreDialog = installDialogPolyfill();
  now = new Date(2026, 11, 14, 9, 30);
  setOnline(true);
});
afterEach(async () => {
  cleanup();
  await fx.settled();
  mq.restore();
  restoreDialog();
  vi.restoreAllMocks();
  setOnline(true);
  window.location.hash = '';
});

function setOnline(on: boolean) {
  Object.defineProperty(navigator, 'onLine', { value: on, configurable: true });
  window.dispatchEvent(new Event(on ? 'online' : 'offline'));
}

/** The fixture API with every journal write's promise kept, to await as a signal. */
function tracked(base: NotesApi = fx.api) {
  const pending: Promise<unknown>[] = [];
  const sent: JournalRequest[] = [];
  const api: NotesApi = {
    ...base,
    addToJournal(body) {
      sent.push(body);
      const p = (base.addToJournal as NonNullable<NotesApi['addToJournal']>)(body);
      pending.push(p);
      return p;
    },
  };
  return {
    api,
    sent,
    written: async () => {
      await act(async () => {
        await Promise.all(pending);
      });
    },
  };
}

const blob = (path: string): string | null => {
  try {
    return execFileSync('git', ['-C', fx.remote.bare, 'cat-file', 'blob', `main:${path}`], {
      encoding: 'utf8',
    });
  } catch {
    return null;
  }
};
const head = () => fx.remoteHead();

async function openApp(hash: string, api: NotesApi = fx.api) {
  act(() => {
    window.location.hash = hash;
    markOpenedEntry();
  });
  const app = createApp(api, clock);
  render(
    <ThemeProvider>
      <App app={app} />
    </ThemeProvider>,
  );
  await appReady();
  return app;
}

/** Waits for the day's title, and for its topics once the index has loaded. */
const dayTitle = () => document.querySelector('[data-day-title]')?.textContent;

describe('spec: Today screen', () => {
  it('spec: Existing entry (topics in file order, with tag chips and body)', async () => {
    await openApp('#/');
    expect(dayTitle()).toBe('December, 14 2026 (Mon)');
    const body = await waitFor(() => {
      const el = document.querySelector('[data-day-body]');
      if (!el) throw new Error('not loaded');
      return el as HTMLElement;
    });
    const headings = within(body).getAllByRole('heading');
    expect(headings.map((h) => h.textContent?.replace(/\s+/gu, ' ').trim())).toEqual([
      'Frost:garden::weather:',
      'Beds',
      'Kitchen',
    ]);
    // Tag chips on the topic, body text under it.
    expect(within(headings[0] as HTMLElement).getByText(':garden:')).toBeTruthy();
    expect(within(headings[0] as HTMLElement).getByText(':weather:')).toBeTruthy();
    expect(within(body).getByText(/Hard frost overnight/u)).toBeTruthy();
    expect(within(body).getByText(/Leek and potato soup/u)).toBeTruthy();
    // "Add under" after each top-level topic.
    expect(screen.getByRole('button', { name: 'Add under “Frost”' })).toBeTruthy();
    expect(screen.getByRole('button', { name: 'Add under “Kitchen”' })).toBeTruthy();
  });

  it('spec: Time to first keystroke (one tap from launch: the new-topic field has focus)', async () => {
    await openApp('#/');
    const user = userEvent.setup();
    // Launch is tap 0; "Add to today" (under the title on phones, beside it wider) is tap 1.
    const [add] = screen.getAllByRole('button', { name: 'Add to today' });
    await user.click(add as HTMLElement);
    const field = screen.getByRole('textbox', { name: 'New topic for today' });
    expect(document.activeElement).toBe(field);
    // Typing goes straight into it.
    await user.keyboard('Quick note');
    expect((field as HTMLInputElement).value).toBe('Quick note');
  });

  it('the day stepper and Today: previous, next, back to today', async () => {
    const app = await openApp('#/today');
    const user = userEvent.setup();
    await user.click(screen.getByRole('button', { name: 'Previous day' }));
    await waitFor(() => expect(dayTitle()).toBe('December, 13 2026 (Sun)'));
    expect(app.router.state.location.pathname).toBe('/today/2026-12-13');
    await user.click(screen.getByRole('button', { name: 'Next day' }));
    await user.click(screen.getByRole('button', { name: 'Next day' }));
    await waitFor(() => expect(dayTitle()).toBe('December, 15 2026 (Tue)'));
    expect(await screen.findByText(/Bought onion sets/u)).toBeTruthy();
    await user.click(screen.getByRole('button', { name: 'Today' }));
    await waitFor(() => expect(dayTitle()).toBe('December, 14 2026 (Mon)'));
    expect(app.router.state.location.pathname).toBe('/today');
  });
});

describe('spec: Date picker and day stepping', () => {
  it('spec: Pick a past date (its entry opens in Read mode with its title)', async () => {
    const app = await openApp('#/');
    fireEvent.change(screen.getByLabelText('Pick a date'), { target: { value: '2026-11-21' } });
    await waitFor(() => expect(dayTitle()).toBe('November, 21 2026 (Sat)'));
    expect(app.router.state.location.pathname).toBe('/today/2026-11-21');
    expect(await screen.findByText(/Filled two trays/u)).toBeTruthy();
    // Read mode: the text is rendered, not an editor.
    expect(document.querySelector('.cm-editor')).toBeNull();
    expect(screen.getByRole('heading', { name: /Seed trays/u })).toBeTruthy();
  });

  it('a date without a file shows the empty state', async () => {
    await openApp('#/today/2026-11-20');
    expect(await screen.findByText('Nothing written on this day yet')).toBeTruthy();
  });
});

describe('spec: Empty day', () => {
  it('spec: No entry yet (the empty state, and no file until text is added)', async () => {
    now = new Date(2026, 11, 20, 8, 0);
    const before = await head();
    const t = tracked();
    await openApp('#/', t.api);
    expect(await screen.findByText(EMPTY_TODAY)).toBeTruthy();
    expect(screen.getByText(firstLineNote('2026-12-20'))).toBeTruthy();
    expect(firstLineNote('2026-12-20')).toBe(
      'The first line creates journal/2026-12-20.org with the ID 2026-12-20 and the title “December, 20 2026 (Sun)”.',
    );
    const user = userEvent.setup();
    await user.click(screen.getByRole('button', { name: 'Start a topic' }));
    expect(document.activeElement).toBe(
      screen.getByRole('textbox', { name: 'New topic for today' }),
    );
    // Opened, cancelled: still nothing written.
    await user.click(screen.getByRole('button', { name: 'Cancel' }));
    expect(t.sent).toEqual([]);
    expect(await head()).toBe(before);
    expect(blob('journal/2026-12-20.org')).toBeNull();
    // "Open yesterday".
    await user.click(screen.getByRole('button', { name: 'Open yesterday' }));
    await waitFor(() => expect(dayTitle()).toBe('December, 19 2026 (Sat)'));
  });

  it('the first topic creates the day: the drawer with the date ID, title and filetags', async () => {
    now = new Date(2026, 11, 21, 8, 0);
    const t = tracked();
    await openApp('#/', t.api);
    const user = userEvent.setup();
    await user.click(await screen.findByRole('button', { name: 'Start a topic' }));
    await user.keyboard('Sample topic');
    await user.type(screen.getByRole('textbox', { name: 'Text (optional)' }), 'First line.');
    await user.click(screen.getByRole('button', { name: 'Add' }));
    await t.written();
    expect(t.sent).toEqual([
      expect.objectContaining({
        date: '2026-12-21',
        topic: { heading: 'Sample topic', body: 'First line.' },
      }),
    ]);
    expect(blob('journal/2026-12-21.org')).toBe(
      newJournalText('2026-12-21', { heading: 'Sample topic', body: 'First line.' }),
    );
    // The day is shown from the server's text: the topic is there, the form closed.
    expect(await screen.findByRole('heading', { name: 'Sample topic' })).toBeTruthy();
    expect(screen.queryByRole('textbox', { name: 'New topic for today' })).toBeNull();
  });
});

describe('spec: Add a topic / Add under an existing topic', () => {
  it('spec: Append at the end (through the screen)', async () => {
    now = new Date(2026, 11, 15, 18, 0);
    const before = blob('journal/2026-12-15.org') as string;
    const t = tracked();
    await openApp('#/', t.api);
    await screen.findByText(/Bought onion sets/u);
    const user = userEvent.setup();
    await user.click(screen.getAllByRole('button', { name: 'Add to today' })[0] as HTMLElement);
    await user.keyboard('Another topic');
    await user.click(screen.getByRole('button', { name: 'Add' }));
    await t.written();
    expect(blob('journal/2026-12-15.org')).toBe(appendTopic(before, { heading: 'Another topic' }));
    expect(await screen.findByRole('heading', { name: 'Another topic' })).toBeTruthy();
  });

  it('spec: Append to a topic (through the screen): a subtopic, first line its heading (Mason, 2026-12-16)', async () => {
    now = new Date(2026, 11, 14, 18, 0);
    const before = blob('journal/2026-12-14.org') as string;
    const t = tracked();
    await openApp('#/', t.api);
    const user = userEvent.setup();
    await user.click(await screen.findByRole('button', { name: 'Add under “Kitchen”' }));
    const field = screen.getByRole('textbox', { name: 'New subtopic under “Kitchen”' });
    expect(document.activeElement).toBe(field);
    expect((field as HTMLTextAreaElement).placeholder).toBe(SUBTOPIC_PLACEHOLDER);
    await user.keyboard('Bread{Enter}In the oven at six.');
    await user.click(screen.getByRole('button', { name: 'Add' }));
    await t.written();
    const after = blob('journal/2026-12-14.org');
    expect(after).toBe(
      appendUnderTopic(before, { ordinal: 2, line: '* Kitchen' }, 'Bread\nIn the oven at six.'),
    );
    expect(after).toBe(`${before}** Bread\nIn the oven at six.\n`);
    expect(await screen.findByRole('heading', { name: 'Bread' })).toBeTruthy();
    expect(screen.getByText('In the oven at six.')).toBeTruthy();
  });

  it('the topic changed elsewhere: refused, the text kept in the field, nothing written', async () => {
    now = new Date(2026, 11, 14, 19, 0);
    const t = tracked();
    await openApp('#/', t.api);
    const user = userEvent.setup();
    await user.click(await screen.findByRole('button', { name: 'Add under “Frost”' }));
    await user.keyboard('Garlic looks fine.');
    // Meanwhile Emacs rewrites the topic's last lines.
    const text = blob('journal/2026-12-14.org') as string;
    await fx.remote.emacs.commit(
      'journal/2026-12-14.org',
      text.replace('- [ ] check the garlic\n', '- [X] check the garlic\n'),
    );
    const before = await head();
    await user.click(screen.getByRole('button', { name: 'Add' }));
    await t.written();
    expect(await screen.findByRole('alert')).toHaveProperty(
      'textContent',
      'This topic changed elsewhere since the day was loaded. Nothing was added; your text is kept.',
    );
    expect(
      (screen.getByRole('textbox', { name: 'New subtopic under “Frost”' }) as HTMLTextAreaElement)
        .value,
    ).toBe('Garlic looks fine.');
    expect(await head()).toBe(before);
  });

  it('a line that would change the outline: Add stays disabled with the reason', async () => {
    await openApp('#/');
    const user = userEvent.setup();
    await user.click(screen.getAllByRole('button', { name: 'Add to today' })[0] as HTMLElement);
    await user.keyboard('Topic');
    await user.type(screen.getByRole('textbox', { name: 'Text (optional)' }), '* not a heading');
    expect((screen.getByRole('button', { name: 'Add' }) as HTMLButtonElement).disabled).toBe(true);
    expect(screen.getByText(/cannot start with “\* ” or “#\+”/u)).toBeTruthy();
  });
});

describe('spec: Existing duplicate IDs', () => {
  it('spec: UUID-ID journal file (shown normally; appending keeps its ID)', async () => {
    const before = blob('journal/2026-12-11.org') as string;
    const t = tracked();
    await openApp('#/today/2026-12-11', t.api);
    expect(dayTitle()).toBe('December, 11 2026 (Fri)');
    expect(await screen.findByText(/Cut back the currants/u)).toBeTruthy();
    const user = userEvent.setup();
    await user.click(screen.getByRole('button', { name: 'Add under “Pruning”' }));
    await user.keyboard('And the gooseberries.');
    await user.click(screen.getByRole('button', { name: 'Add' }));
    await t.written();
    const after = blob('journal/2026-12-11.org') as string;
    expect(after).toBe(
      appendUnderTopic(before, { ordinal: 0, line: '* Pruning' }, 'And the gooseberries.'),
    );
    expect(after).toContain(`:ID:       bbbbbbbb-0000-4000-8000-${'000000000090'}`);
  });
});

describe('spec: Date source', () => {
  it('spec: Written offline before midnight, synced after (built at 23:50, sent at 00:10)', async () => {
    now = new Date(2026, 11, 22, 23, 50);
    const request = topicRequest(captureDay(clock, null), 'Late thought', '');
    now = new Date(2026, 11, 23, 0, 10);
    const queryClient = createQueryClient();
    const wrapper = ({ children }: { children: ReactNode }) => (
      <QueryClientProvider client={queryClient}>{children}</QueryClientProvider>
    );
    const { result } = renderHook(() => useJournalWrite(fx.api, undefined), { wrapper });
    let ok = false;
    await act(async () => {
      ok = await result.current.send(request);
    });
    expect(ok).toBe(true);
    expect(blob('journal/2026-12-22.org')).toBe(
      newJournalText('2026-12-22', { heading: 'Late thought' }),
    );
    expect(blob('journal/2026-12-23.org')).toBeNull();
  });

  it('the field opened before midnight writes to the day it showed, also when Add is tapped after', async () => {
    now = new Date(2026, 11, 24, 23, 58);
    const t = tracked();
    await openApp('#/', t.api);
    const user = userEvent.setup();
    await user.click(screen.getAllByRole('button', { name: 'Add to today' })[0] as HTMLElement);
    await user.keyboard('Midnight topic');
    now = new Date(2026, 11, 25, 0, 2);
    await user.click(screen.getByRole('button', { name: 'Add' }));
    await t.written();
    expect(t.sent[0]?.date).toBe('2026-12-24');
    expect(blob('journal/2026-12-24.org')).not.toBeNull();
    expect(blob('journal/2026-12-25.org')).toBeNull();
  });
});

describe('offline, and the New tab shortcut', () => {
  it('offline: Add is disabled with "Adding to the journal needs a connection" (no queue yet)', async () => {
    await openApp('#/');
    await screen.findByText(/Hard frost overnight/u);
    act(() => setOnline(false));
    for (const b of screen.getAllByRole('button', { name: 'Add to today' })) {
      expect((b as HTMLButtonElement).disabled).toBe(true);
    }
    expect(screen.getByText(JOURNAL_NEEDS_CONNECTION)).toBeTruthy();
    expect(
      (screen.getByRole('button', { name: 'Add under “Frost”' }) as HTMLButtonElement).disabled,
    ).toBe(true);
  });

  it('New tab: "Or add a topic to today\'s journal" opens Today with the new-topic field focused', async () => {
    const app = await openApp('#/new');
    const user = userEvent.setup();
    await user.click(screen.getByRole('button', { name: /Or add a topic to today.s journal/u }));
    await waitFor(() => expect(app.router.state.location.pathname).toBe('/today'));
    const field = await screen.findByRole('textbox', { name: 'New topic for today' });
    await waitFor(() => expect(document.activeElement).toBe(field));
  });
});
