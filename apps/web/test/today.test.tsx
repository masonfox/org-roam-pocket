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
import { EditorView } from '@codemirror/view';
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
import {
  EMPTY_TODAY,
  firstLineNote,
  SUBTOPIC_PLACEHOLDER,
  TODAY_OFFLINE,
  DAY_DRAFT_ELSEWHERE,
  finishEditingFirst,
} from '../src/journal/TodayScreen';
import { useJournalWrite } from '../src/journal/useJournalWrite';
import { writeDraft } from '../src/editor/drafts';
import { CONFLICT_PLACEHOLDER } from '../src/editor/EditorScreen';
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
/** Real git through the API: a generous ceiling for findBy under a full parallel run. */
const WAIT = { timeout: 30_000 };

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
    // The heading text, without its stars in the margin (aria-hidden).
    const shown = (h: HTMLElement) =>
      [...h.childNodes]
        .filter((n) => !(n instanceof HTMLElement && n.dataset.org === 'stars'))
        .map((n) => n.textContent)
        .join('')
        .replace(/\s+/gu, ' ')
        .trim();
    expect(headings.map(shown)).toEqual(['Frost:garden::weather:', 'Beds', 'North bed', 'Kitchen']);
    // Tag chips on the topic, body text under it.
    expect(within(headings[0] as HTMLElement).getByText(':garden:')).toBeTruthy();
    expect(within(headings[0] as HTMLElement).getByText(':weather:')).toBeTruthy();
    expect(within(body).getByText(/Hard frost overnight/u)).toBeTruthy();
    expect(within(body).getByText(/Leek and potato soup/u)).toBeTruthy();
    // "Add under" after each top-level topic.
    expect(screen.getByRole('button', { name: 'Add under Frost' })).toBeTruthy();
    expect(screen.getByRole('button', { name: 'Add under Kitchen' })).toBeTruthy();
  });

  it('heading hierarchy (Mason, 2026-12-16): nested sections, one quiet add per topic, a pencil per heading', async () => {
    await openApp('#/');
    const body = await waitFor(() => {
      const el = document.querySelector('[data-day-body]');
      if (!el?.querySelector('section')) throw new Error('not loaded');
      return el as HTMLElement;
    });
    // * Frost (h2) holds ** Beds (h3) in its own section.
    const frost = within(body).getByRole('heading', { name: /^Frost/u });
    const beds = within(body).getByRole('heading', { name: 'Beds' });
    expect([frost.tagName, beds.tagName]).toEqual(['H2', 'H3']);
    const topic = frost.closest('section') as HTMLElement;
    expect(topic.dataset.level).toBe('1');
    expect(beds.closest('section')?.parentElement).toBe(topic);
    expect(frost.querySelector('[data-org="stars"]')?.getAttribute('aria-hidden')).toBe('true');
    // Exactly one add button per top-level topic, after its last child; none for deeper headings.
    const adds = within(body).getAllByRole('button', { name: /^Add under/u });
    expect(adds.map((b) => b.textContent)).toEqual(['Add under Frost', 'Add under Kitchen']);
    const lastChild = topic.lastElementChild;
    expect(lastChild).toBe(adds[0]);
    expect(within(body).queryByRole('button', { name: 'Add under Beds' })).toBeNull();
    // Quiet: muted text, never the accent.
    for (const b of adds) {
      expect(b.className).toContain('text-muted');
      expect(b.className).not.toMatch(/accent/u);
    }
    // A pencil per heading at every level, after the heading (not inside it), muted.
    const headings = within(body).getAllByRole('heading');
    const pencils = within(body).getAllByRole('button', { name: /^Edit “/u });
    expect(pencils).toHaveLength(headings.length);
    for (const [i, h] of headings.entries()) {
      const p = pencils[i] as HTMLElement;
      expect(h.contains(p)).toBe(false);
      expect(h.nextElementSibling).toBe(p);
      expect(p.className).toContain('text-muted');
      expect(p.className).toContain('size-11');
    }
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
    await user.click(await screen.findByRole('button', { name: 'Add under Kitchen' }));
    const field = screen.getByRole('textbox', { name: 'New subtopic under “Kitchen”' });
    expect(document.activeElement).toBe(field);
    expect((field as HTMLTextAreaElement).placeholder).toBe(SUBTOPIC_PLACEHOLDER);
    await user.keyboard('Bread{Enter}In the oven at six.');
    await user.click(screen.getByRole('button', { name: 'Add' }));
    await t.written();
    const after = blob('journal/2026-12-14.org');
    expect(after).toBe(
      appendUnderTopic(before, { ordinal: 3, line: '* Kitchen' }, 'Bread\nIn the oven at six.'),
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
    await user.click(await screen.findByRole('button', { name: 'Add under Frost' }));
    await user.keyboard('Garlic looks fine.');
    // Meanwhile Emacs rewrites the topic's last lines.
    const text = blob('journal/2026-12-14.org') as string;
    await fx.remote.emacs.commit(
      'journal/2026-12-14.org',
      text.replace('pegged down on both sides.\n', 'pegged down on one side.\n'),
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
    await user.click(screen.getByRole('button', { name: 'Add under Pruning' }));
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
  it('offline: Add and the pencils are disabled with "Adding to or editing the journal needs a connection" (no queue yet)', async () => {
    await openApp('#/');
    await screen.findByText(/Hard frost overnight/u);
    act(() => setOnline(false));
    for (const b of screen.getAllByRole('button', { name: 'Add to today' })) {
      expect((b as HTMLButtonElement).disabled).toBe(true);
    }
    expect(screen.getByText(TODAY_OFFLINE)).toBeTruthy();
    expect(
      (screen.getByRole('button', { name: 'Add under Frost' }) as HTMLButtonElement).disabled,
    ).toBe(true);
    expect(
      (screen.getByRole('button', { name: 'Edit “Frost”' }) as HTMLButtonElement).disabled,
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

describe("spec: Edit a heading in place (Mason's decision, 2026-12-16)", () => {
  const DAY15 = 'journal/2026-12-15.org';

  /** The fixture API with every save's promise kept (a signal to await); `fail` makes saves fail as offline. */
  function savesOf(base: NotesApi = fx.api, fail = false) {
    const pending: Promise<unknown>[] = [];
    const api: NotesApi = {
      ...base,
      saveNote(id, body, opts) {
        const p = fail
          ? Promise.reject(new TypeError('Failed to fetch'))
          : base.saveNote(id, body, opts);
        pending.push(p.catch(() => undefined));
        return p;
      },
    };
    return {
      api,
      saved: async () => {
        await act(async () => {
          await Promise.all(pending);
        });
      },
    };
  }
  /** The open section field's editor. */
  async function sectionView(name: string): Promise<EditorView> {
    const content = await screen.findByRole('textbox', { name: `Edit “${name}”` }, WAIT);
    const view = EditorView.findFromDOM(content as HTMLElement);
    if (!view) throw new Error('no editor');
    return view;
  }
  const typeAtEnd = (view: EditorView, text: string) =>
    act(() => {
      view.dispatch({ changes: { from: view.state.doc.length, insert: text } });
    });

  it('every heading has a pencil with its name; the field holds that heading and its own text only', async () => {
    await openApp('#/today/2026-12-14');
    const user = userEvent.setup();
    for (const name of ['Frost', 'Beds', 'Kitchen']) {
      expect(await screen.findByRole('button', { name: `Edit “${name}”` })).toBeTruthy();
    }
    await user.click(screen.getByRole('button', { name: 'Edit “Frost”' }));
    const view = await sectionView('Frost');
    // The child "Beds" has its own pencil and is not part of the field.
    expect(view.state.doc.toString()).toBe(
      '* Frost :garden:weather:\nHard frost overnight; the water butt froze over.',
    );
    // One section at a time, and no adding meanwhile.
    expect(
      (screen.getByRole('button', { name: 'Edit “Kitchen”' }) as HTMLButtonElement).disabled,
    ).toBe(true);
    expect(
      (screen.getByRole('button', { name: 'Add to today' }) as HTMLButtonElement).disabled,
    ).toBe(true);
    expect(
      (screen.getByRole('button', { name: 'Add under Kitchen' }) as HTMLButtonElement).disabled,
    ).toBe(true);
    expect(screen.getByText(finishEditingFirst('Frost'))).toBeTruthy();
    // Cancel discards: nothing written, nothing kept.
    const before = await head();
    await user.click(screen.getByRole('button', { name: 'Cancel' }));
    await fx.settled();
    expect(await head()).toBe(before);
    expect(window.localStorage.getItem('orp-draft:2026-12-14')).toBeNull();
  });

  it('edit, save: one commit, only the section changed, and the view shows the saved text', async () => {
    const before = blob(DAY15) as string;
    const s = savesOf();
    await openApp('#/today/2026-12-15', s.api);
    const user = userEvent.setup();
    await user.click(await screen.findByRole('button', { name: 'Edit “Market”' }));
    const view = await sectionView('Market');
    typeAtEnd(view, '\nAnd seed potatoes.');
    await user.click(screen.getByRole('button', { name: 'Save' }));
    await s.saved();
    const after = blob(DAY15);
    expect(after).toBe(
      before.replace(
        'Bought onion sets and a bag of grit.\n',
        'Bought onion sets and a bag of grit.\nAnd seed potatoes.\n',
      ),
    );
    await waitFor(
      () => expect(screen.queryByRole('textbox', { name: 'Edit “Market”' })).toBeNull(),
      WAIT,
    );
    // One paragraph in the view: the two lines read as one.
    expect(await screen.findByText(/grit\. And seed potatoes\./u, {}, WAIT)).toBeTruthy();
    const log = execFileSync('git', ['-C', fx.remote.bare, 'log', '-1', '--format=%s', 'main'], {
      encoding: 'utf8',
    });
    expect(log).toMatch(/^#pocket: UPDATE 2026-12-15\.org - /u);
  });

  it('Conflict when the same section changed elsewhere: draft kept, nothing committed', async () => {
    const s = savesOf();
    await openApp('#/today/2026-12-15', s.api);
    const user = userEvent.setup();
    await user.click(await screen.findByRole('button', { name: 'Edit “Call with Pat”' }));
    const view = await sectionView('Call with Pat');
    const text = view.state.doc.toString();
    act(() => {
      const at = text.indexOf('worm bin plan.');
      view.dispatch({
        changes: { from: at, to: at + 'worm bin plan.'.length, insert: 'worm bin plan, typed.' },
      });
    });
    // Meanwhile Emacs rewrites the same line.
    const current = blob(DAY15) as string;
    await fx.remote.emacs.commit(
      DAY15,
      current.replace('worm bin plan.', 'worm bin plan, from Emacs.'),
    );
    const before = await head();
    await user.click(screen.getByRole('button', { name: 'Save' }));
    await s.saved();
    expect((await screen.findByRole('alert', {}, WAIT)).textContent).toBe(CONFLICT_PLACEHOLDER);
    expect(await head()).toBe(before);
    const draft = JSON.parse(window.localStorage.getItem('orp-draft:2026-12-15') ?? 'null');
    expect(draft?.conflictId).toBeTruthy();
    expect(draft?.text).toContain('worm bin plan, typed.');
  });

  it('a section draft survives a reload: the field opens again with it', async () => {
    const before = blob('journal/2026-11-21.org') as string;
    const failing = savesOf(fx.api, true);
    await openApp('#/today/2026-11-21', failing.api);
    const user = userEvent.setup();
    await user.click(await screen.findByRole('button', { name: 'Edit “Shed”' }));
    typeAtEnd(await sectionView('Shed'), '\nAnd the gutter.');
    await user.click(screen.getByRole('button', { name: 'Save' }));
    await failing.saved();
    // Not sent: the field closed as the editor's Done does, the draft stays.
    cleanup();
    expect(blob('journal/2026-11-21.org')).toBe(before);
    // "Reload": the app again, saves working.
    await openApp('#/today/2026-11-21');
    const view = await sectionView('Shed');
    expect(view.state.doc.toString()).toBe(
      '* Shed\nOiled the hinges and swept out the leaves.\nAnd the gutter.',
    );
    expect(screen.getByText('Unsaved changes from this device.')).toBeTruthy();
  });

  it('the main editor and the section field share the draft (one key per note)', async () => {
    // A section's draft opens in the main editor ...
    const failing = savesOf(fx.api, true);
    await openApp('#/today/2026-12-15', failing.api);
    const user = userEvent.setup();
    await user.click(await screen.findByRole('button', { name: 'Edit “Market”' }));
    typeAtEnd(await sectionView('Market'), '\nShallots too.');
    await user.click(screen.getByRole('button', { name: 'Save' }));
    await failing.saved();
    cleanup();
    await openApp('#/note/2026-12-15');
    const content = await screen.findByRole('textbox', { name: 'Note text' }, WAIT);
    expect(EditorView.findFromDOM(content as HTMLElement)?.state.doc.toString()).toContain(
      'Shallots too.',
    );
    cleanup();
    window.localStorage.clear();
    // ... and the editor's draft of one section opens in that section's field.
    const note = await fx.api.getNote('2026-12-15');
    const edited = note.text.replace('Talked through', 'Talked at length through');
    writeDraft(window.localStorage, {
      v: 1,
      noteId: note.id,
      file: note.file,
      baseRev: note.rev,
      baseText: note.text,
      text: edited,
      updatedAt: Date.now(),
    });
    await openApp('#/today/2026-12-15');
    expect((await sectionView('Call with Pat')).state.doc.toString()).toContain(
      'Talked at length through',
    );
    cleanup();
    // Leaving sends the restored draft, as the editor does; wait for that, then start clean.
    await fx.settled();
    window.localStorage.clear();
    const now15 = await fx.api.getNote('2026-12-15');
    // A draft changing two sections is never overwritten: Today points to the note view.
    writeDraft(window.localStorage, {
      v: 1,
      noteId: now15.id,
      file: now15.file,
      baseRev: now15.rev,
      baseText: now15.text,
      text: now15.text.replace('Bought onion', 'Bought red onion').replace('Pat', 'Pat and Sam'),
      updatedAt: Date.now(),
    });
    await openApp('#/today/2026-12-15');
    expect(await screen.findByText(DAY_DRAFT_ELSEWHERE)).toBeTruthy();
    expect(
      (screen.getByRole('button', { name: 'Edit “Market”' }) as HTMLButtonElement).disabled,
    ).toBe(true);
    expect(JSON.parse(window.localStorage.getItem('orp-draft:2026-12-15') ?? '{}').text).toContain(
      'Bought red onion',
    );
  });
});
