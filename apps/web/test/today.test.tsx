/** @vitest-environment jsdom */
/**
 * Task 9.2 (and the client half of 9.1 and 9.3): Today against the REAL API
 * and git (a local bare remote seeded from fixtures/read-view plus
 * fixtures/journal-days), with an injected device clock. Every journal write
 * is awaited through its own promise (a real commit and push), never a fixed
 * time limit (c03-flake.md).
 */
import { execFileSync } from 'node:child_process';
import {
  appendTopic,
  appendUnderTopic,
  JOURNAL_LIMITS,
  newJournalText,
} from '@org-roam-pocket/org';
import { idbAllStrict } from '../src/offline/idb';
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
import { shortDay } from '../src/journal/DayNav';
import {
  EMPTY_TODAY,
  subtopicLabel,
  TODAY_OFFLINE,
  TODAY_EDIT_OFFLINE,
  DAY_DRAFT_ELSEWHERE,
  DAY_DRAFT_CONFLICT,
  sectionUnsaved,
  finishAddingFirst,
  finishEditingFirst,
  headingChanged,
  settleSend,
  type Sending,
  type TopicDraft,
} from '../src/journal/TodayScreen';
import { useJournalWrite } from '../src/journal/useJournalWrite';
import { writeDraft } from '../src/editor/drafts';
import { NOTE_STILL_SAVING } from '../src/editor/pending-saves';
import { DRAFT_NOT_KEPT, IDLE_SAVE_MS } from '../src/editor/useSaveFlow';
import { CONFLICT_PLACEHOLDER } from '../src/editor/EditorScreen';
import { markOpenedEntry } from '../src/shell/history';
import {
  appReady,
  installDialogPolyfill,
  installFakeIdb,
  installMatchMedia,
  type FakeDarkQuery,
} from '../src/test-utils';
import { ThemeProvider } from '../src/theme/ThemeProvider';
import { JOURNAL_DAYS, READ_VIEW, startFixtureApi, type FixtureApi } from './fixture-api';

let mq: FakeDarkQuery;
let restoreDialog: () => void;
let fx: FixtureApi;
/** The removed composer hints (keyboard and touch): neither is shown anywhere. */
const HINT_TEXT = /Enter adds|starts its text/u;
/** The device clock the app reads; each test sets it. */
let now = new Date(2026, 11, 14, 9, 30);
const clock: Clock = () => now;

beforeAll(async () => {
  // jsdom has no layout: CodeMirror measures ranges when scrolling the cursor into view.
  const rect = () => ({ x: 0, y: 0, top: 0, left: 0, right: 0, bottom: 0, width: 0, height: 0 });
  Range.prototype.getClientRects = () => [] as unknown as DOMRectList;
  Range.prototype.getBoundingClientRect = () => rect() as DOMRect;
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

/**
 * Opens heading `name`'s `⋯` menu and chooses Add under (section-actions):
 * a desktop `OverflowMenu` item is a `menuitem`, a phone `Sheet` item a plain
 * `button` (`installMatchMedia` here answers only the dark-mode query, so
 * `SectionActionsMenu` falls back to the phone sheet).
 */
async function addUnder(user: ReturnType<typeof userEvent.setup>, name: string) {
  await user.click(await screen.findByRole('button', { name: `More actions for “${name}”` }));
  const item =
    screen.queryByRole('menuitem', { name: 'Add under' }) ??
    (await screen.findByRole('button', { name: 'Add under' }));
  await user.click(item);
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
    expect(headings.map(shown)).toEqual(['Frostgardenweather', 'Beds', 'North bed', 'Kitchen']);
    // Tag chips on the topic (the bare word, C08), body text under it.
    expect(within(headings[0] as HTMLElement).getByText('garden')).toBeTruthy();
    expect(within(headings[0] as HTMLElement).getByText('weather')).toBeTruthy();
    expect(within(body).getByText(/Hard frost overnight/u)).toBeTruthy();
    expect(within(body).getByText(/Leek and potato soup/u)).toBeTruthy();
    // A ⋯ menu (holding Add under) on every heading.
    for (const name of ['Frost', 'Beds', 'North bed', 'Kitchen']) {
      expect(screen.getByRole('button', { name: `More actions for “${name}”` })).toBeTruthy();
    }
  });

  it('heading hierarchy (Mason, 2026-12-16): nested sections, a quiet pencil and plus per heading', async () => {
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
    // A pencil then a `⋯` per heading at every level (Mason, 2026-12-16; the
    // menu moved the add-under control on 2026-12-22), after the heading (not
    // inside it), tight to its last word (a word joiner, then the controls),
    // quiet: muted, never the accent, 44 px tall targets.
    const headings = within(body).getAllByRole('heading');
    const pencils = within(body).getAllByRole('button', { name: /^Edit “/u });
    const pluses = within(body).getAllByRole('button', { name: /^More actions for “/u });
    expect(pluses.map((b) => b.getAttribute('aria-label'))).toEqual([
      'More actions for “Frost”',
      'More actions for “Beds”',
      'More actions for “North bed”',
      'More actions for “Kitchen”',
    ]);
    expect(pencils).toHaveLength(headings.length);
    for (const [i, h] of headings.entries()) {
      const p = pencils[i] as HTMLElement;
      const plus = pluses[i] as HTMLElement;
      expect(h.contains(p) || h.contains(plus)).toBe(false);
      const tools = h.nextElementSibling as HTMLElement;
      expect(tools.dataset.headingTools).toBe('true');
      expect(h.nextSibling?.textContent).toBe('\u2060');
      // Ghost actions in ONE right-hand column (no pill) hold the pencil then
      // the `⋯` (replaces the add-under control, section-actions 2026-12-22).
      const group = tools.firstElementChild as HTMLElement;
      expect([...tools.children]).toEqual([group]);
      expect(group.dataset.rowActions).toBe('true');
      expect(group.className).not.toContain('rounded-pill');
      expect(group.className).toContain('gap-1');
      expect([...group.children]).toEqual([p, plus]);
      expect(plus.querySelector('path')?.getAttribute('d')).toBe('M5 12h.01M12 12h.01M19 12h.01');
      for (const b of [p, plus]) {
        expect(b.className).toContain('text-muted');
        // The icon is never accent (only the keyboard focus outline is).
        expect(b.className).not.toContain('text-accent');
        expect(b.className).toContain('size-11');
        expect(b.dataset.iconButton).toBe('true');
        // No overlap between the halves.
        expect(b.className).not.toMatch(/(^|\s)-m[lr]-/u);
      }
    }
    // No per-topic "Add under <topic>" text button remains.
    expect(within(body).queryByText(/^Add under/u)).toBeNull();
  });

  it('Today shows no task list', async () => {
    await openApp('#/');
    await waitFor(() => {
      if (!document.querySelector('[data-day-body]')) throw new Error('not loaded');
    });
    expect(document.querySelector('[data-tasks]')).toBeNull();
  });

  it('spec: Time to first keystroke (one tap from launch: the new-topic field has focus)', async () => {
    await openApp('#/');
    const user = userEvent.setup();
    // Launch is tap 0; the "Add to today…" composer (pinned above the tab bar on
    // phones, under the header from 1024 px) is tap 1, straight into the field.
    const field = screen.getByRole('textbox', { name: 'New topic for today' });
    expect((field as HTMLTextAreaElement).placeholder).toBe('Add to today…');
    await user.click(field);
    expect(document.activeElement).toBe(field);
    // Typing goes straight into it.
    await user.keyboard('Quick note');
    expect((field as HTMLInputElement).value).toBe('Quick note');
  });

  it('the day stepper and Today: previous, next, back to today', async () => {
    const app = await openApp('#/today');
    const user = userEvent.setup();
    // The compact stepper "‹ Sun 13 | Today | Tue 15 ›" (Mason, 2026-12-16); Today highlighted on today only.
    const todayButton = () => screen.getByRole('button', { name: 'Today' });
    expect(todayButton().getAttribute('aria-current')).toBe('date');
    expect(screen.getByRole('button', { name: 'Previous day, Sun 13' }).textContent).toBe('Sun 13');
    expect(screen.getByRole('button', { name: 'Next day, Tue 15' }).textContent).toBe('Tue 15');
    await user.click(screen.getByRole('button', { name: /^Previous day/u }));
    await waitFor(() => expect(dayTitle()).toBe('December, 13 2026 (Sun)'));
    expect(app.router.state.location.pathname).toBe('/today/2026-12-13');
    expect(todayButton().getAttribute('aria-current')).toBeNull();
    expect(screen.getByRole('button', { name: 'Previous day, Sat 12' })).toBeTruthy();
    await user.click(screen.getByRole('button', { name: /^Next day/u }));
    await user.click(screen.getByRole('button', { name: /^Next day/u }));
    await waitFor(() => expect(dayTitle()).toBe('December, 15 2026 (Tue)'));
    expect(await screen.findByText(/Bought onion sets/u)).toBeTruthy();
    await user.click(todayButton());
    await waitFor(() => expect(dayTitle()).toBe('December, 14 2026 (Mon)'));
    expect(app.router.state.location.pathname).toBe('/today');
    // No visible date input: the only one is the calendar button's hidden picker.
    const inputs = [...document.querySelectorAll('input[type="date"]')];
    expect(inputs).toHaveLength(1);
    expect(inputs[0]?.className).toContain('opacity-0');
  });

  it('the stepper labels across month and year ends', () => {
    expect(shortDay('2026-12-12')).toBe('Sat 12');
    expect(shortDay('2026-12-01')).toBe('Tue 1');
    expect(shortDay('2026-11-30')).toBe('Mon 30');
    expect(shortDay('2026-12-31')).toBe('Thu 31');
    expect(shortDay('2027-01-01')).toBe('Fri 1');
    expect(shortDay('2028-02-29')).toBe('Tue 29');
  });
});

describe('spec: Date picker and day stepping', () => {
  /**
   * Runs `fn` with `showPicker` on the input prototype, as in iOS Safari,
   * where it exists but does nothing for date inputs and throws nothing (#26).
   */
  async function withShowPicker(fn: (showPicker: ReturnType<typeof vi.fn>) => Promise<void>) {
    const proto = HTMLInputElement.prototype as { showPicker?: () => void };
    const had = 'showPicker' in proto;
    const original = proto.showPicker;
    const showPicker = vi.fn();
    proto.showPicker = showPicker;
    try {
      await fn(showPicker);
    } finally {
      if (had && original) proto.showPicker = original;
      else delete proto.showPicker;
    }
  }

  it('the control is the date input itself, even where showPicker exists (#26)', async () => {
    await withShowPicker(async () => {
      const app = await openApp('#/');
      // A tap must reach the native input (iOS opens its picker only from the input).
      const control = screen.getByLabelText('Pick a date');
      expect(control.tagName).toBe('INPUT');
      expect(control.getAttribute('type')).toBe('date');
      expect(control.getAttribute('aria-hidden')).toBeNull();
      expect(control.className).not.toContain('pointer-events-none');
      expect((control as HTMLInputElement).tabIndex).toBe(0);
      expect(screen.queryByRole('button', { name: 'Pick a date' })).toBeNull();
      expect((control as HTMLInputElement).value).toBe('2026-12-14');
      fireEvent.change(control, { target: { value: '2026-12-11' } });
      await waitFor(() => expect(dayTitle()).toBe('December, 11 2026 (Fri)'));
      expect(app.router.state.location.pathname).toBe('/today/2026-12-11');
    });
  });

  it('a touch tap leaves the picker to the browser; a mouse click or Enter calls showPicker (#26)', async () => {
    await withShowPicker(async (showPicker) => {
      await openApp('#/');
      const user = userEvent.setup();
      const control = screen.getByLabelText('Pick a date');
      await user.pointer({ keys: '[TouchA]', target: control });
      expect(showPicker).not.toHaveBeenCalled();
      await user.click(control);
      expect(showPicker).toHaveBeenCalledTimes(1);
      control.focus();
      await user.keyboard('{Enter}');
      expect(showPicker).toHaveBeenCalledTimes(2);
      await user.keyboard(' ');
      expect(showPicker).toHaveBeenCalledTimes(3);
      // A browser that refuses (no user activation) changes nothing.
      showPicker.mockImplementation(() => {
        throw new DOMException('refused', 'NotAllowedError');
      });
      await user.click(control);
      expect(showPicker).toHaveBeenCalledTimes(4);
      expect(dayTitle()).toBe('December, 14 2026 (Mon)');
    });
  });

  it('keyboard edits of the date are a draft: Enter or leaving commits, Escape drops (WCAG 3.2.2)', async () => {
    const app = await openApp('#/today');
    const input = () => screen.getByLabelText('Pick a date') as HTMLInputElement;
    // An arrow key on a segment changes the field, not the day.
    fireEvent.keyDown(input(), { key: 'ArrowUp' });
    fireEvent.change(input(), { target: { value: '2026-01-14' } });
    expect(app.router.state.location.pathname).toBe('/today');
    expect(dayTitle()).toBe('December, 14 2026 (Mon)');
    expect(input().value).toBe('2026-01-14');
    // Escape drops the draft.
    fireEvent.keyDown(input(), { key: 'Escape' });
    expect(input().value).toBe('2026-12-14');
    // A part-typed draft is never committed.
    fireEvent.keyDown(input(), { key: '0' });
    fireEvent.change(input(), { target: { value: '' } });
    fireEvent.blur(input());
    expect(app.router.state.location.pathname).toBe('/today');
    expect(input().value).toBe('2026-12-14');
    // Enter commits a whole draft.
    fireEvent.keyDown(input(), { key: 'ArrowUp' });
    fireEvent.change(input(), { target: { value: '2026-01-14' } });
    expect(app.router.state.location.pathname).toBe('/today');
    fireEvent.keyDown(input(), { key: 'Enter' });
    await waitFor(() => expect(dayTitle()).toBe('January, 14 2026 (Wed)'));
    expect(app.router.state.location.pathname).toBe('/today/2026-01-14');
    // Leaving the field commits too.
    fireEvent.keyDown(input(), { key: 'ArrowDown' });
    fireEvent.change(input(), { target: { value: '2026-01-13' } });
    expect(app.router.state.location.pathname).toBe('/today/2026-01-14');
    fireEvent.blur(input());
    await waitFor(() => expect(dayTitle()).toBe('January, 13 2026 (Tue)'));
    expect(app.router.state.location.pathname).toBe('/today/2026-01-13');
  });

  it('a part-typed year is never committed: Chromium pads "2" to 0002 (round 2, correctness-1)', async () => {
    const app = await openApp('#/today');
    const input = () => screen.getByLabelText('Pick a date') as HTMLInputElement;
    // Leaving the field after the first digit of the year drops the draft.
    fireEvent.keyDown(input(), { key: '2' });
    fireEvent.change(input(), { target: { value: '0002-12-14' } });
    fireEvent.blur(input());
    expect(app.router.state.location.pathname).toBe('/today');
    expect(dayTitle()).toBe('December, 14 2026 (Mon)');
    expect(input().value).toBe('2026-12-14');
    // Enter does not commit it either: it opens the picker, as for any draft it cannot commit.
    await withShowPicker(async (showPicker) => {
      fireEvent.keyDown(input(), { key: '2' });
      fireEvent.change(input(), { target: { value: '0002-12-14' } });
      fireEvent.keyDown(input(), { key: 'Enter' });
      expect(showPicker).toHaveBeenCalledTimes(1);
      expect(app.router.state.location.pathname).toBe('/today');
      expect(dayTitle()).toBe('December, 14 2026 (Mon)');
    });
  });

  it('a picker selection of the day shown drops an earlier keyboard draft (round 2, correctness-2)', async () => {
    const app = await openApp('#/today');
    const input = () => screen.getByLabelText('Pick a date') as HTMLInputElement;
    fireEvent.keyDown(input(), { key: 'ArrowUp' });
    fireEvent.change(input(), { target: { value: '2026-01-14' } });
    expect(input().value).toBe('2026-01-14');
    await withShowPicker(async (showPicker) => {
      fireEvent.keyDown(input(), { key: ' ' });
      expect(showPicker).toHaveBeenCalledTimes(1);
      // The picker returns the day already shown (no keydown: not a keyboard edit).
      fireEvent.change(input(), { target: { value: '2026-12-14' } });
    });
    fireEvent.blur(input());
    expect(app.router.state.location.pathname).toBe('/today');
    expect(dayTitle()).toBe('December, 14 2026 (Mon)');
    expect(input().value).toBe('2026-12-14');
  });

  it('spec: Pick a past date (its entry opens in Read mode with its title)', async () => {
    const app = await openApp('#/');
    // The transparent native input over the calendar icon: a tap on it is a pick.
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
    // No first-line description on another day either.
    const state = document.querySelector<HTMLElement>('[data-empty-state]')!;
    expect(state.textContent).not.toMatch(/first line|journal\/|2026-11-20|November, 20 2026/u);
    expect(state.querySelector('code')).toBeNull();
    expect(state.querySelectorAll('p')).toHaveLength(1);
  });
});

describe('spec: Empty day', () => {
  it('spec: No entry yet (the empty state, and no file until text is added)', async () => {
    now = new Date(2026, 11, 20, 8, 0);
    const before = await head();
    const t = tracked();
    await openApp('#/', t.api);
    expect(await screen.findByText(EMPTY_TODAY)).toBeTruthy();
    // The icon, the heading and both actions; no first-line description (no path, ID or title).
    const state = document.querySelector<HTMLElement>('[data-empty-state]')!;
    expect(state.querySelector(':scope > svg')).not.toBeNull();
    expect(within(state).getByText(EMPTY_TODAY).tagName).toBe('P');
    expect(within(state).getByRole('button', { name: 'Start a topic' })).toBeTruthy();
    expect(within(state).getByRole('button', { name: 'Open yesterday' })).toBeTruthy();
    expect(state.textContent).not.toMatch(/first line|journal\/|2026-12-20|December, 20 2026/u);
    expect(state.querySelector('code')).toBeNull();
    expect(state.querySelectorAll('p')).toHaveLength(1);
    const user = userEvent.setup();
    await user.click(screen.getByRole('button', { name: 'Start a topic' }));
    expect(document.activeElement).toBe(
      screen.getByRole('textbox', { name: 'New topic for today' }),
    );
    // Focused, typed, cleared, left: still nothing written.
    await user.keyboard('x{Backspace}{Escape}');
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
    // The first line is the topic; Shift+Enter starts its text; Enter adds.
    await user.keyboard('Sample topic{Shift>}{Enter}{/Shift}First line.{Enter}');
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
    // The day is shown from the server's text: the topic is there, the composer empty.
    expect(await screen.findByRole('heading', { name: 'Sample topic' })).toBeTruthy();
    expect(
      (screen.getByRole('textbox', { name: 'New topic for today' }) as HTMLTextAreaElement).value,
    ).toBe('');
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
    await user.click(screen.getByRole('textbox', { name: 'New topic for today' }));
    await user.keyboard('Another topic');
    expect(screen.queryByText(HINT_TEXT)).toBeNull();
    await user.click(screen.getByRole('button', { name: 'Add to today' }));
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
    await addUnder(user, 'Kitchen');
    const field = screen.getByRole('textbox', { name: subtopicLabel('Kitchen') });
    expect(document.activeElement).toBe(field);
    expect((field as HTMLTextAreaElement).placeholder).toBe('New subtopic under Kitchen');
    expect(screen.queryByText(HINT_TEXT)).toBeNull();
    expect(field.getAttribute('aria-describedby')).toBeNull();
    // Shift+Enter is a new line (nothing sent); Enter adds.
    await user.keyboard('Bread{Shift>}{Enter}{/Shift}In the oven at six.');
    expect(screen.queryByText(HINT_TEXT)).toBeNull();
    expect(t.sent).toEqual([]);
    expect((field as HTMLTextAreaElement).value).toBe('Bread\nIn the oven at six.');
    await user.keyboard('{Enter}');
    await t.written();
    const after = blob('journal/2026-12-14.org');
    expect(after).toBe(
      appendUnderTopic(before, { ordinal: 3, line: '* Kitchen' }, 'Bread\nIn the oven at six.'),
    );
    expect(after).toBe(`${before}\n** Bread\nIn the oven at six.\n\n`);
    expect(await screen.findByRole('heading', { name: 'Bread' })).toBeTruthy();
    expect(screen.getByText('In the oven at six.')).toBeTruthy();
  });

  it('the topic changed elsewhere: refused, the text kept in the field, nothing written', async () => {
    now = new Date(2026, 11, 14, 19, 0);
    const t = tracked();
    await openApp('#/', t.api);
    const user = userEvent.setup();
    await addUnder(user, 'Frost');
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
      (screen.getByRole('textbox', { name: subtopicLabel('Frost') }) as HTMLTextAreaElement).value,
    ).toBe('Garlic looks fine.');
    expect(await head()).toBe(before);
  });

  it('a line that would change the outline: Add stays disabled with the reason', async () => {
    await openApp('#/');
    const user = userEvent.setup();
    await user.click(screen.getByRole('textbox', { name: 'New topic for today' }));
    await user.keyboard('Topic{Shift>}{Enter}{/Shift}* not a heading');
    expect(
      (screen.getByRole('button', { name: 'Add to today' }) as HTMLButtonElement).disabled,
    ).toBe(true);
    expect(screen.getByText(/cannot start with “\* ” or “#\+”/u)).toBeTruthy();
    // Enter does not send it either.
    await user.keyboard('{Enter}');
    expect(screen.getByText(/cannot start with “\* ” or “#\+”/u)).toBeTruthy();
  });
});

describe("a plus on every heading (Mason's decision, 2026-12-16)", () => {
  it('the composer opens where the subtopic lands: after the last descendant, one level deeper, its stars in the margin', async () => {
    await openApp('#/today/2026-12-14');
    const user = userEvent.setup();
    // Plus on ** Beds (which has *** North bed): the composer comes after North bed, inside Beds.
    await addUnder(user, 'Beds');
    const field = screen.getByRole('textbox', { name: subtopicLabel('Beds') });
    expect(document.activeElement).toBe(field);
    const form = field.closest('form') as HTMLElement;
    const beds = screen.getByRole('heading', { name: 'Beds' }).closest('section') as HTMLElement;
    const north = screen.getByRole('heading', { name: 'North bed' }).closest('section');
    // Its frame (`contents` until full screen) sits where the subtopic lands.
    const frame = form.parentElement as HTMLElement;
    expect(frame.className).toBe('contents');
    expect(frame.parentElement).toBe(beds);
    expect(beds.lastElementChild).toBe(frame);
    expect(north?.compareDocumentPosition(form)).toBe(Node.DOCUMENT_POSITION_FOLLOWING);
    // Indented one level deeper than Beds, with *** in the margin, hidden from screen readers.
    expect(form.dataset.level).toBe('3');
    expect(form.className).toContain('pl-(--org-indent)');
    const stars = form.querySelector('[data-org="stars"]') as HTMLElement;
    expect(stars.textContent).toBe('***');
    expect(stars.getAttribute('aria-hidden')).toBe('true');
    // Escape closes it.
    await user.keyboard('{Escape}');
    expect(screen.queryByRole('textbox', { name: subtopicLabel('Beds') })).toBeNull();
  });

  it('plus at levels 1, 2 and 3 writes level+1 stars at the end of that subtree', async () => {
    now = new Date(2026, 11, 14, 18, 0);
    const t = tracked();
    await openApp('#/', t.api);
    const user = userEvent.setup();
    for (const [name, line, ordinal, typed] of [
      ['North bed', '*** North bed', 2, 'Stakes'],
      ['Beds', '** Beds', 1, 'Mulch'],
      ['Frost', '* Frost :garden:weather:', 0, 'Fleece'],
    ] as const) {
      const before = blob('journal/2026-12-14.org') as string;
      await addUnder(user, name);
      await user.keyboard(`${typed}{Enter}`);
      await t.written();
      expect(blob('journal/2026-12-14.org'), name).toBe(
        appendUnderTopic(before, { ordinal, line }, typed),
      );
      await waitFor(() =>
        expect(screen.queryByRole('textbox', { name: subtopicLabel(name) })).toBeNull(),
      );
      await screen.findByRole('heading', { name: typed });
    }
    // The bytes: each subtopic one level below its heading, after its last descendant.
    // (Earlier tests share this fixture and may have changed the North bed's line.)
    expect(blob('journal/2026-12-14.org')).toMatch(
      /\n\*\*\* North bed\n[^*\n][^\n]*\n\n\*\*\*\* Stakes\n\n\*\*\* Mulch\n\n\*\* Fleece\n\n/u,
    );
  });

  it('one composer or section at a time: an empty one closes, one holding text refuses', async () => {
    await openApp('#/today/2026-12-14');
    const user = userEvent.setup();
    await addUnder(user, 'Frost');
    // Empty: another plus moves it.
    await addUnder(user, 'Kitchen');
    expect(screen.queryByRole('textbox', { name: subtopicLabel('Frost') })).toBeNull();
    expect(screen.getByRole('textbox', { name: subtopicLabel('Kitchen') })).toBeTruthy();
    // Holding text: the other pluses and the pencils wait, with the reason.
    await user.keyboard('Bread');
    for (const name of ['More actions for “Frost”', 'Edit “Frost”', 'Edit “Kitchen”']) {
      expect((screen.getByRole('button', { name }) as HTMLButtonElement).disabled, name).toBe(true);
    }
    expect(screen.getByText(finishAddingFirst('Kitchen'))).toBeTruthy();
    // Cleared: an empty composer closes when a section opens.
    await user.clear(screen.getByRole('textbox', { name: subtopicLabel('Kitchen') }));
    await user.click(screen.getByRole('button', { name: 'Edit “Frost”' }));
    expect(await screen.findByRole('textbox', { name: 'Edit “Frost”' }, WAIT)).toBeTruthy();
    expect(screen.queryByRole('textbox', { name: subtopicLabel('Kitchen') })).toBeNull();
    // While a section is open, the pluses and the composer refuse.
    expect(
      (screen.getByRole('button', { name: 'More actions for “Kitchen”' }) as HTMLButtonElement)
        .disabled,
    ).toBe(true);
    expect(
      (screen.getByRole('textbox', { name: 'New topic for today' }) as HTMLTextAreaElement)
        .disabled,
    ).toBe(true);
  });

  it('a subtopic whose heading was renamed elsewhere: kept at the top of its day with Discard, other days free (round 2, GD)', async () => {
    const DAY = 'journal/2026-11-21.org';
    const original = blob(DAY) as string;
    const t = tracked();
    const app = await openApp('#/today/2026-11-21', t.api);
    const user = userEvent.setup();
    await addUnder(user, 'Shed');
    await user.keyboard('Fix the latch');
    // Emacs renames the parent; the day is read again.
    await fx.remote.emacs.commit(DAY, original.replace('* Shed\n', '* Shed and greenhouse\n'));
    await fx.app.inject({ method: 'POST', url: '/api/sync' });
    await act(() => app.queryClient.invalidateQueries());
    expect(await screen.findByText(headingChanged('Shed'), {}, WAIT)).toBeTruthy();
    const kept = screen.getByRole('textbox', {
      name: subtopicLabel('Shed'),
    }) as HTMLTextAreaElement;
    expect(kept.value).toBe('Fix the latch');
    // Never retargeted: the renamed heading has no composer, nothing was sent.
    expect(
      await screen.findByRole('button', { name: 'More actions for “Shed and greenhouse”' }),
    ).toBeTruthy();
    expect(screen.getAllByRole('textbox', { name: subtopicLabel('Shed') })).toHaveLength(1);
    expect(t.sent).toHaveLength(0);
    // Another day's pencils and pluses are not held.
    act(() => {
      window.location.hash = '#/today/2026-12-15';
    });
    for (const name of ['Edit “Market”', 'More actions for “Market”']) {
      const b = (await screen.findByRole('button', { name }, WAIT)) as HTMLButtonElement;
      expect(b.disabled, name).toBe(false);
    }
    // Back on its day: still there; Discard ends it and frees the day.
    act(() => {
      window.location.hash = '#/today/2026-11-21';
    });
    await user.click(await screen.findByRole('button', { name: 'Discard' }, WAIT));
    expect(screen.queryByText(headingChanged('Shed'))).toBeNull();
    expect(screen.queryByRole('textbox', { name: subtopicLabel('Shed') })).toBeNull();
    expect(
      (screen.getByRole('button', { name: 'Edit “Shed and greenhouse”' }) as HTMLButtonElement)
        .disabled,
    ).toBe(false);
    expect(t.sent).toHaveLength(0);
    await fx.remote.emacs.commit(DAY, original);
    await fx.app.inject({ method: 'POST', url: '/api/sync' });
  });
});

describe('composers while a send is pending (review round 1)', () => {
  /** The fixture API whose journal writes wait for `release()`. */
  function gated() {
    let release: () => void = () => undefined;
    const gate = new Promise<void>((resolve) => (release = resolve));
    const t = tracked({
      ...fx.api,
      async addToJournal(body) {
        await gate;
        return (fx.api.addToJournal as NonNullable<NotesApi['addToJournal']>)(body);
      },
    });
    return { ...t, release };
  }

  it('both composers are read-only while their send is out; typing then is never lost', async () => {
    now = new Date(2026, 11, 14, 18, 0);
    const g = gated();
    await openApp('#/today/2026-12-14', g.api);
    const user = userEvent.setup();
    // The "Add to today…" composer.
    const field = screen.getByRole('textbox', {
      name: 'New topic for today',
    }) as HTMLTextAreaElement;
    await user.click(field);
    await user.keyboard('Sent topic{Enter}');
    await waitFor(() => expect(g.sent).toHaveLength(1));
    await user.type(field, ' and more');
    expect(field.value).toBe('Sent topic');
    expect(field.readOnly).toBe(true);
    g.release();
    await g.written();
    await waitFor(() => expect(field.value).toBe(''));
    expect(field.readOnly).toBe(false);

    // The subtopic composer.
    const h = gated();
    cleanup();
    await openApp('#/today/2026-12-14', h.api);
    await addUnder(user, 'Kitchen');
    const under = screen.getByRole('textbox', {
      name: subtopicLabel('Kitchen'),
    }) as HTMLTextAreaElement;
    await user.keyboard('Sent subtopic{Enter}');
    await waitFor(() => expect(h.sent).toHaveLength(1));
    await user.type(under, ' and more');
    expect(under.value).toBe('Sent subtopic');
    expect(under.readOnly).toBe(true);
    h.release();
    await h.written();
    await waitFor(() =>
      expect(screen.queryByRole('textbox', { name: subtopicLabel('Kitchen') })).toBeNull(),
    );
    expect(h.sent[0]?.under?.text).toBe('Sent subtopic');
  });

  it('"Add to today…": a send out across a remount keeps the field read-only, and settles only its own draft (round 2, GE)', async () => {
    now = new Date(2026, 11, 14, 18, 0);
    const g = gated();
    await openApp('#/', g.api);
    const user = userEvent.setup();
    await user.click(screen.getByRole('textbox', { name: 'New topic for today' }));
    await user.keyboard('Recurring{Enter}');
    await waitFor(() => expect(g.sent).toHaveLength(1));
    // Another tab, then a dated route: Today is mounted afresh.
    act(() => {
      window.location.hash = '#/new';
    });
    await waitFor(() => expect(document.querySelector('[data-today]')).toBeNull());
    act(() => {
      window.location.hash = '#/today/2026-12-13';
    });
    const field = (await screen.findByRole(
      'textbox',
      { name: 'New topic for December, 13 2026 (Sun)' },
      WAIT,
    )) as HTMLTextAreaElement;
    // Still the pending send's: read-only, never emptied or retyped meanwhile.
    expect(field.value).toBe('Recurring');
    expect(field.readOnly).toBe(true);
    await user.type(field, '{Backspace}{Backspace}x{Escape}');
    expect(field.value).toBe('Recurring');
    g.release();
    await g.written();
    await waitFor(() => expect(field.value).toBe(''));
    expect(field.readOnly).toBe(false);
    expect(g.sent[0]?.date).toBe('2026-12-14');
    // A new entry of the same heading for this day is its own draft.
    await user.type(field, 'Recurring');
    await fx.settled();
    expect(field.value).toBe('Recurring');
  });

  it('the subtopic composer: Escape does nothing while its send is out, and a remount keeps it read-only (round 2, GE)', async () => {
    now = new Date(2026, 11, 14, 18, 0);
    const g = gated();
    await openApp('#/today/2026-12-14', g.api);
    const user = userEvent.setup();
    await addUnder(user, 'Kitchen');
    await user.keyboard('Late subtopic{Enter}');
    await waitFor(() => expect(g.sent).toHaveLength(1));
    await user.keyboard('{Escape}');
    const under = () =>
      screen.queryByRole('textbox', { name: subtopicLabel('Kitchen') }) as HTMLTextAreaElement;
    expect(under()?.value).toBe('Late subtopic');
    // Another tab and back: Today is mounted afresh, the composer still waits.
    act(() => {
      window.location.hash = '#/new';
    });
    await waitFor(() => expect(document.querySelector('[data-today]')).toBeNull());
    act(() => {
      window.location.hash = '#/today/2026-12-14';
    });
    await waitFor(() => expect(under()).toBeTruthy(), WAIT);
    expect(under().readOnly).toBe(true);
    const form = under().closest('form') as HTMLFormElement;
    expect(
      (within(form).getByRole('button', { name: 'Cancel' }) as HTMLButtonElement).disabled,
    ).toBe(true);
    act(() => under().focus());
    await user.keyboard('{Escape}');
    expect(under()?.value).toBe('Late subtopic');
    g.release();
    await g.written();
    await waitFor(() => expect(under()).toBeNull());
    expect(g.sent[0]?.under?.text).toBe('Late subtopic');
  });

  it('a settled send clears only the draft instance it was sent from (round 2, GE)', () => {
    const sent: Sending = { gen: 1, text: 'A', day: '2026-12-14', target: 'topic' };
    const sending: TopicDraft = { text: 'A', day: '2026-12-14', gen: 1, sending: sent };
    const empty: TopicDraft = { text: '', day: null, gen: 0, sending: null };
    expect(settleSend(sending, sent, true, empty)).toBe(empty);
    expect(settleSend(sending, sent, false, empty)).toEqual({ ...sending, sending: null });
    // A newer draft of the same text and day (another instance) is never cleared.
    const newer: TopicDraft = { text: 'A', day: '2026-12-14', gen: 2, sending: null };
    expect(settleSend(newer, sent, true, empty)).toBe(newer);
    expect(settleSend(null, sent, true, empty)).toBeNull();
  });
});

describe('the "Add to today…" composer', () => {
  it('on another day it says "Add to <short date>…" and writes to the day shown', async () => {
    now = new Date(2026, 11, 14, 18, 0);
    const before = blob('journal/2026-12-11.org') as string;
    const t = tracked();
    await openApp('#/today/2026-12-11', t.api);
    await screen.findByText(/Cut back the currants/u);
    const field = screen.getByRole('textbox', { name: 'New topic for December, 11 2026 (Fri)' });
    expect((field as HTMLTextAreaElement).placeholder).toBe('Add to Fri 11…');
    const user = userEvent.setup();
    await user.click(field);
    await user.keyboard('Late entry{Enter}');
    await t.written();
    expect(t.sent[0]?.date).toBe('2026-12-11');
    expect(blob('journal/2026-12-11.org')).toBe(appendTopic(before, { heading: 'Late entry' }));
  });

  it('is pinned above the tab bar below 1024 px and sits under the header from 1024 px', async () => {
    await openApp('#/');
    const dock = document.querySelector('[data-composer-dock]') as HTMLElement;
    const cls = dock.className.split(/\s+/u);
    expect(cls).toContain('fixed');
    expect(cls).toContain('bottom-[calc(var(--tabbar-height)+env(safe-area-inset-bottom))]');
    expect(cls).toContain('lg:static');
    // In the reading column, right after the day's navigation row.
    expect(dock.previousElementSibling?.getAttribute('aria-label')).toBe('Day');
  });

  it('C12: one raised pill holding the field and its send, a rule above the dock, the same box resting and focused', async () => {
    await openApp('#/');
    const dock = document.querySelector('[data-composer-dock]') as HTMLElement;
    const dockCls = dock.className.split(/\s+/u);
    // The separator rule above the dock (phones and tablets).
    for (const c of ['border-t', 'border-solid', 'border-border']) expect(dockCls, c).toContain(c);
    const field = screen.getByRole('textbox', {
      name: 'New topic for today',
    }) as HTMLTextAreaElement;
    const pill = field.parentElement as HTMLElement;
    for (const c of ['bg-raised', 'border', 'border-border', 'rounded-[22px]']) {
      expect(pill.className.split(/\s+/u), c).toContain(c);
    }
    for (const c of ['auto-grow', 'placeholder:font-ui', 'placeholder:text-muted', 'border-0']) {
      expect(field.className.split(/\s+/u), c).toContain(c);
    }
    const add = screen.getByRole('button', { name: 'Add to today' }) as HTMLButtonElement;
    expect(pill.contains(add)).toBe(true);
    expect(add.className.split(/\s+/u)).toContain('size-11');
    expect(add.disabled).toBe(true);
    // Focus changes nothing about the box: rows and classes are what they were.
    const resting = [field.rows, field.className, pill.className, dock.className];
    const user = userEvent.setup();
    await user.click(field);
    expect([field.rows, field.className, pill.className, dock.className]).toEqual(resting);
    expect(field.rows).toBe(1);
    // Only the text does: send lights up.
    await user.keyboard('x');
    expect(add.disabled).toBe(false);
    expect([field.rows, field.className]).toEqual(resting.slice(0, 2));
    // The subtopic composer's field follows its content too.
    await user.clear(field);
    await addUnder(user, 'Kitchen');
    const under = screen.getByRole<HTMLTextAreaElement>('textbox', {
      name: subtopicLabel('Kitchen'),
    });
    // One container, the section field's: no box of its own.
    for (const c of ['bg-transparent', 'border-0', 'auto-grow']) {
      expect(under.className.split(/\s+/u), c).toContain(c);
    }
    const block = under.closest('.section-edit');
    expect(block?.querySelector('[data-org="stars"]')?.textContent).toBe('**');
    // Without a touch keyboard: Cancel, then Add (as a section field), under the field.
    const form = under.closest('form') as HTMLFormElement;
    expect([...form.querySelectorAll('button')].map((b) => b.textContent)).toEqual([
      'Cancel',
      'Add',
    ]);
    expect(under.rows).toBe(1);
    const bare = [under.rows, under.className];
    await user.click(under);
    await user.keyboard('a{Shift>}{Enter}{/Shift}b');
    expect([under.rows, under.className]).toEqual(bare);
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
    await addUnder(user, 'Pruning');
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
    await user.click(screen.getByRole('textbox', { name: 'New topic for today' }));
    await user.keyboard('Midnight topic');
    now = new Date(2026, 11, 25, 0, 2);
    await user.click(screen.getByRole('button', { name: /^Add to /u }));
    await t.written();
    expect(t.sent[0]?.date).toBe('2026-12-24');
    expect(blob('journal/2026-12-24.org')).not.toBeNull();
    expect(blob('journal/2026-12-25.org')).toBeNull();
  });
});

describe('days, midnight and stepping (review round 1)', () => {
  it('midnight with a subtopic holding text: never cleared, the day stays shown, it goes to that day', async () => {
    now = new Date(2026, 11, 14, 23, 59);
    const t = tracked();
    await openApp('#/', t.api);
    const user = userEvent.setup();
    await addUnder(user, 'Kitchen');
    await user.keyboard('Late bread');
    // The real clock rolls over; the screen reads the day again (as on returning to the app).
    now = new Date(2026, 11, 15, 0, 1);
    act(() => {
      window.dispatchEvent(new Event('focus'));
    });
    const field = screen.getByRole('textbox', { name: subtopicLabel('Kitchen') });
    expect((field as HTMLTextAreaElement).value).toBe('Late bread');
    expect(dayTitle()).toBe('December, 14 2026 (Mon)');
    const note = screen.getByText('Adds to December, 14 2026 (Mon).');
    expect(field.getAttribute('aria-describedby')).toBe(note.id);
    await user.click(field);
    await user.keyboard('{Enter}');
    await t.written();
    expect(t.sent[0]?.date).toBe('2026-12-14');
    // Nothing held any more: the live Today moves on to the device's day.
    await waitFor(() => expect(dayTitle()).toBe('December, 15 2026 (Tue)'));
  });

  it("another day's subtopic draft never pins the live Today across midnight (round 3, HD)", async () => {
    now = new Date(2026, 11, 14, 23, 59);
    await openApp('#/today/2026-11-21');
    const user = userEvent.setup();
    await addUnder(user, 'Shed');
    await user.keyboard('Old thought');
    act(() => {
      window.location.hash = '#/';
    });
    await waitFor(() => expect(dayTitle()).toBe('December, 14 2026 (Mon)'), WAIT);
    // Every field shown on the live Today is empty: midnight moves it on.
    now = new Date(2026, 11, 15, 0, 1);
    act(() => {
      window.dispatchEvent(new Event('focus'));
    });
    await waitFor(() => expect(dayTitle()).toBe('December, 15 2026 (Tue)'), WAIT);
    // The other day's subtopic is still kept on its day.
    act(() => {
      window.location.hash = '#/today/2026-11-21';
    });
    const kept = (await screen.findByRole(
      'textbox',
      { name: subtopicLabel('Shed') },
      WAIT,
    )) as HTMLTextAreaElement;
    expect(kept.value).toBe('Old thought');
  });

  it('a second entry typed across midnight without refocusing goes to the day captured when typed', async () => {
    now = new Date(2026, 11, 26, 23, 57);
    const t = tracked();
    await openApp('#/', t.api);
    const user = userEvent.setup();
    const field = screen.getByRole('textbox', { name: 'New topic for today' });
    await user.click(field);
    await user.keyboard('First{Enter}');
    await t.written();
    // The write is done once the day is read again: the field is free and empty, still focused.
    await waitFor(() => expect((field as HTMLTextAreaElement).readOnly).toBe(false), WAIT);
    expect((field as HTMLTextAreaElement).value).toBe('');
    expect(document.activeElement).toBe(field);
    await user.keyboard('Second');
    now = new Date(2026, 11, 27, 0, 2);
    await user.keyboard('{Enter}');
    await t.written();
    expect(t.sent.map((s) => s.date)).toEqual(['2026-12-26', '2026-12-26']);
    expect(blob('journal/2026-12-27.org')).toBeNull();
  });

  it('stepping away from Today and back keeps the composer, its text and its day', async () => {
    await openApp('#/');
    const user = userEvent.setup();
    await user.click(screen.getByRole('textbox', { name: 'New topic for today' }));
    await user.keyboard('Carry over');
    await user.click(screen.getByRole('button', { name: /^Previous day/u }));
    await waitFor(() => expect(dayTitle()).toBe('December, 13 2026 (Sun)'));
    const there = screen.getByRole('textbox', {
      name: 'New topic for December, 13 2026 (Sun)',
    }) as HTMLTextAreaElement;
    expect(there.value).toBe('Carry over');
    expect(screen.getByText('Adds to December, 14 2026 (Mon).')).toBeTruthy();
    await user.click(screen.getByRole('button', { name: 'Today' }));
    await waitFor(() => expect(dayTitle()).toBe('December, 14 2026 (Mon)'));
    expect(
      (screen.getByRole('textbox', { name: 'New topic for today' }) as HTMLTextAreaElement).value,
    ).toBe('Carry over');
  });
});

describe("touch: Return is a new line, the Add button adds (Mason's decision on Q119)", () => {
  /** A coarse pointer, as a phone or tablet reports it (the editor's touch test). */
  function touchPointer() {
    const fake = window.matchMedia;
    window.matchMedia = ((query: string) => {
      const m = fake(query);
      if (!query.includes('pointer: coarse')) return m;
      return Object.assign(Object.create(Object.getPrototypeOf(m) as object), m, { matches: true });
    }) as typeof window.matchMedia;
  }

  it('the "Add to today…" composer: Return inserts a line and sends nothing; the button sends heading and body', async () => {
    touchPointer();
    now = new Date(2026, 11, 14, 18, 0);
    const before = blob('journal/2026-12-14.org') as string;
    const t = tracked();
    await openApp('#/', t.api);
    const user = userEvent.setup();
    // A phone: the + button opens the field.
    await user.click(screen.getByRole('button', { name: 'Add to today' }));
    const field = screen.getByRole('textbox', {
      name: 'New topic for today',
    }) as HTMLTextAreaElement;
    expect(document.activeElement).toBe(field);
    await user.keyboard('Seed order{Enter}Onions and leeks.');
    expect(field.value).toBe('Seed order\nOnions and leeks.');
    expect(t.sent).toEqual([]);
    expect(screen.queryByText(HINT_TEXT)).toBeNull();
    const add = screen.getByRole('button', { name: 'Add' });
    // Enabled while the field holds text.
    expect((add as HTMLButtonElement).disabled).toBe(false);
    await user.click(add);
    await t.written();
    expect(t.sent[0]?.topic).toEqual({ heading: 'Seed order', body: 'Onions and leeks.' });
    expect(blob('journal/2026-12-14.org')).toBe(
      appendTopic(before, { heading: 'Seed order', body: 'Onions and leeks.' }),
    );
    // Added: back to the day, with an empty field for the next time.
    await waitFor(() => expect(document.querySelector('[data-quick-add]')).toBeNull());
    expect(await screen.findByRole('heading', { name: /^Seed order/u })).toBeTruthy();
    expect(field.value).toBe('');
  });

  it('the subtopic composer: Return inserts a line; Add sends the subtopic with its text', async () => {
    touchPointer();
    now = new Date(2026, 11, 14, 18, 0);
    const t = tracked();
    await openApp('#/', t.api);
    const user = userEvent.setup();
    await addUnder(user, 'Kitchen');
    const field = screen.getByRole('textbox', {
      name: subtopicLabel('Kitchen'),
    }) as HTMLTextAreaElement;
    await user.keyboard('Soup{Enter}Leek and potato.');
    expect(screen.queryByText(HINT_TEXT)).toBeNull();
    expect(field.getAttribute('aria-describedby')).toBeNull();
    expect(field.value).toBe('Soup\nLeek and potato.');
    expect(t.sent).toEqual([]);
    const add = screen.getByRole('button', { name: 'Add' });
    expect(add.className).toContain('min-h-11');
    await user.click(add);
    await t.written();
    expect(t.sent[0]?.under?.text).toBe('Soup\nLeek and potato.');
  });
});

describe('offline, and the New tab shortcut', () => {
  /** The device's IndexedDB for this test (the queue lives there). */
  let idb: Awaited<ReturnType<typeof installFakeIdb>> | null = null;
  afterEach(async () => {
    await idb?.restore();
    idb = null;
  });
  const queuedItems = () => [...document.querySelectorAll<HTMLElement>('[data-queued]')];
  const marker = (el: HTMLElement) => el.querySelector('.text-status-queued')?.textContent;

  it('offline (batch 11): the pencils are disabled; Add and the pluses stay on, they queue', async () => {
    idb = await installFakeIdb();
    await openApp('#/');
    await screen.findByText(/Hard frost overnight/u);
    act(() => setOnline(false));
    const user = userEvent.setup();
    await user.click(screen.getByRole('textbox', { name: 'New topic for today' }));
    await user.keyboard('Typed offline');
    expect(
      (screen.getByRole('button', { name: 'Add to today' }) as HTMLButtonElement).disabled,
    ).toBe(false);
    expect(screen.getByText(TODAY_OFFLINE)).toBeTruthy();
    expect(screen.getByText(TODAY_EDIT_OFFLINE)).toBeTruthy();
    expect(
      (screen.getByRole('button', { name: 'More actions for “Frost”' }) as HTMLButtonElement)
        .disabled,
    ).toBe(false);
    expect(
      (screen.getByRole('button', { name: 'Edit “Frost”' }) as HTMLButtonElement).disabled,
    ).toBe(true);
  });

  it('spec: Queue a topic (it shows in Today marked queued, the count goes up by one)', async () => {
    idb = await installFakeIdb();
    const t = tracked();
    const app = await openApp('#/', t.api);
    await screen.findByText(/Hard frost overnight/u);
    act(() => setOnline(false));
    const user = userEvent.setup();
    await user.click(screen.getByRole('textbox', { name: 'New topic for today' }));
    await user.keyboard('Sample topic');
    await user.click(screen.getByRole('button', { name: 'Add to today' }));
    await waitFor(() => expect(queuedItems()).toHaveLength(1));
    const item = queuedItems()[0] as HTMLElement;
    expect(item.textContent).toContain('Sample topic');
    expect(marker(item)).toBe('queued');
    expect(item.dataset.level).toBe('1');
    expect(app.queue.snapshot().entries.map((e) => [e.target, e.date, e.text])).toEqual([
      ['journal-new-topic', '2026-12-14', 'Sample topic'],
    ]);
    expect(
      (
        await screen.findAllByRole('button', { name: 'Sync status: 1 queued. Show queued items' })
      )[0],
    ).toBeTruthy();
    // The composer let go of the text: it is on the device. Nothing was sent.
    expect(
      (screen.getByRole('textbox', { name: 'New topic for today' }) as HTMLTextAreaElement).value,
    ).toBe('');
    expect(t.sent).toEqual([]);
  });

  it('C16: each queued entry is a dashed --status-queued card, its marker in the top row, its title in the reading face', async () => {
    idb = await installFakeIdb();
    await openApp('#/');
    await screen.findByText(/Hard frost overnight/u);
    act(() => setOnline(false));
    const user = userEvent.setup();
    await user.click(screen.getByRole('textbox', { name: 'New topic for today' }));
    await user.keyboard('Sample topic{Shift>}{Enter}{/Shift}Its text.');
    await user.click(screen.getByRole('button', { name: 'Add to today' }));
    await waitFor(() => expect(queuedItems()).toHaveLength(1));
    await addUnder(user, 'Frost');
    await user.keyboard('Fleece');
    await user.click(screen.getByRole('button', { name: 'Add' }));
    await waitFor(() => expect(queuedItems()).toHaveLength(2));
    for (const item of queuedItems()) {
      const cls = item.className.split(/\s+/u);
      for (const c of ['border', 'border-dashed', 'border-status-queued', 'rounded-md']) {
        expect(cls, c).toContain(c);
      }
      // The top row: the title, then the marker pushed to the right.
      const top = item.querySelector('[data-queued-top]') as HTMLElement;
      const title = top.querySelector('[data-queued-title]') as HTMLElement;
      const mark = top.querySelector('.text-status-queued') as HTMLElement;
      expect(top.firstElementChild).toBe(title);
      expect(mark.className).toContain('ml-auto');
      expect(mark.className).toContain('type-ui');
      expect(mark.className).not.toContain('text-[13px]');
      expect(title.className.split(/\s+/u)).toEqual(
        expect.arrayContaining(['font-reading', 'font-semibold']),
      );
    }
    const [topic, under] = [...queuedItems()].sort((a, b) =>
      (a.dataset.level ?? '').localeCompare(b.dataset.level ?? ''),
    ) as [HTMLElement, HTMLElement];
    expect(marker(topic)).toBe('queued');
    expect(topic.querySelector('[data-queued-title]')?.className).toContain('text-org-h1');
    expect(topic.textContent).toContain('Its text.');
    expect(marker(under)).toBe('queued · under Frost');
    expect(under.querySelector('[data-queued-title]')?.className).toContain('text-org-h2');
  });

  it('C16: a queued level-3 title is weight 400 italic, like an ordinary level-3 heading', async () => {
    idb = await installFakeIdb();
    await openApp('#/');
    await screen.findByText(/Hard frost overnight/u);
    act(() => setOnline(false));
    const user = userEvent.setup();
    await addUnder(user, 'Beds');
    await user.keyboard('Mulch');
    await user.click(screen.getByRole('button', { name: 'Add' }));
    await waitFor(() => expect(queuedItems()).toHaveLength(1));
    const item = queuedItems()[0] as HTMLElement;
    expect(item.dataset.level).toBe('3');
    const cls = (item.querySelector('[data-queued-title]') as HTMLElement).className.split(/\s+/u);
    for (const c of ['font-reading', 'font-normal', 'italic', 'text-org-h3']) {
      expect(cls, c).toContain(c);
    }
    expect(cls).not.toContain('font-semibold');
  });

  it('spec: Queue under an existing topic (shown under it, marked "queued · under <topic>")', async () => {
    idb = await installFakeIdb();
    const t = tracked();
    const app = await openApp('#/', t.api);
    await screen.findByText(/Hard frost overnight/u);
    act(() => setOnline(false));
    const user = userEvent.setup();
    await addUnder(user, 'Frost');
    await user.keyboard('Fleece{Shift>}{Enter}{/Shift}Checked at noon.');
    await user.click(screen.getByRole('button', { name: 'Add' }));
    await waitFor(() => expect(queuedItems()).toHaveLength(1));
    const item = queuedItems()[0] as HTMLElement;
    expect(marker(item)).toBe('queued · under Frost');
    expect(item.dataset.level).toBe('2');
    // Inside Frost's section, after its own text.
    const frost = screen.getByRole('heading', { name: /^Frost/u }).closest('section');
    expect(frost?.contains(item)).toBe(true);
    const [entry] = app.queue.snapshot().entries;
    expect(entry?.target).toBe('journal-under-topic');
    expect(entry?.under).toMatchObject({
      ordinal: 0,
      line: '* Frost :garden:weather:',
      name: 'Frost',
    });
    expect(entry?.text).toBe('Fleece\nChecked at noon.');
    expect(t.sent).toEqual([]);
  });

  it('spec: Offline with two queued items (the chip reads "2 queued", the header says so)', async () => {
    idb = await installFakeIdb();
    await openApp('#/');
    await screen.findByText(/Hard frost overnight/u);
    act(() => setOnline(false));
    const user = userEvent.setup();
    const field = screen.getByRole('textbox', { name: 'New topic for today' });
    for (const text of ['First sample', 'Second sample']) {
      await user.click(field);
      await user.keyboard(text);
      await user.click(screen.getByRole('button', { name: 'Add to today' }));
      await waitFor(() => expect((field as HTMLTextAreaElement).value).toBe(''));
    }
    expect(
      (
        await screen.findAllByRole('button', { name: 'Sync status: 2 queued. Show queued items' })
      )[0],
    ).toBeTruthy();
    expect(
      screen.getByText('Offline. Reading from cache; new journal text is queued.'),
    ).toBeTruthy();
    // In captured order.
    expect(
      queuedItems().map((el) => el.querySelector('p')?.textContent?.replace(/^\*+/u, '')),
    ).toEqual(['First sample', 'Second sample']);
    // No blocking banner.
    expect(document.querySelector('[data-banner]')).toBeNull();
  });

  it('a lost answer: Add again sends the same id (added once); a changed text gets a new id (review round 1, PG)', async () => {
    now = new Date(2027, 0, 6, 8, 0);
    const path = 'journal/2027-01-06.org';
    let lose = true;
    const t = tracked({
      ...fx.api,
      async addToJournal(body) {
        const res = await (fx.api.addToJournal as NonNullable<NotesApi['addToJournal']>)(body);
        if (!lose) return res;
        lose = false;
        // Written and pushed, but the answer never arrived.
        return { kind: 'uncertain', message: 'The answer was lost. Try again.' };
      },
    });
    await openApp('#/', t.api);
    await screen.findByText(EMPTY_TODAY, {}, WAIT);
    const user = userEvent.setup();
    const field = screen.getByRole('textbox', { name: 'New topic for today' });
    await user.click(field);
    await user.keyboard('Seed list');
    await user.click(screen.getByRole('button', { name: 'Add to today' }));
    expect((await screen.findByRole('alert', {}, WAIT)).textContent).toBe(
      'The answer was lost. Try again.',
    );
    expect((field as HTMLTextAreaElement).value).toBe('Seed list');
    await user.click(screen.getByRole('button', { name: 'Add to today' }));
    await waitFor(() => expect((field as HTMLTextAreaElement).value).toBe(''), WAIT);
    await t.written();
    expect(t.sent).toHaveLength(2);
    expect(t.sent[1]?.queueId).toBe(t.sent[0]?.queueId);
    expect(blob(path)?.split('* Seed list').length).toBe(2);
    // Another text: another id.
    await user.click(field);
    await user.keyboard('Tool list');
    await user.click(screen.getByRole('button', { name: 'Add to today' }));
    await waitFor(() => expect((field as HTMLTextAreaElement).value).toBe(''), WAIT);
    await t.written();
    expect(t.sent[2]?.queueId).not.toBe(t.sent[0]?.queueId);
  });

  it('a lost answer, then a character typed and undone: Add again sends the same id (review round 2, QG)', async () => {
    now = new Date(2027, 0, 12, 8, 0);
    const path = 'journal/2027-01-12.org';
    let lose = true;
    const t = tracked({
      ...fx.api,
      async addToJournal(body) {
        const res = await (fx.api.addToJournal as NonNullable<NotesApi['addToJournal']>)(body);
        if (!lose) return res;
        lose = false;
        return { kind: 'uncertain', message: 'The answer was lost. Try again.' };
      },
    });
    await openApp('#/', t.api);
    await screen.findByText(EMPTY_TODAY, {}, WAIT);
    const user = userEvent.setup();
    const field = screen.getByRole('textbox', { name: 'New topic for today' });
    await user.click(field);
    await user.keyboard('Bulb order');
    await user.click(screen.getByRole('button', { name: 'Add to today' }));
    expect((await screen.findByRole('alert', {}, WAIT)).textContent).toBe(
      'The answer was lost. Try again.',
    );
    await user.click(field);
    await user.keyboard('s{Backspace}');
    expect((field as HTMLTextAreaElement).value).toBe('Bulb order');
    await user.click(screen.getByRole('button', { name: 'Add to today' }));
    await waitFor(() => expect((field as HTMLTextAreaElement).value).toBe(''), WAIT);
    await t.written();
    expect(t.sent).toHaveLength(2);
    expect(t.sent[1]?.queueId).toBe(t.sent[0]?.queueId);
    expect(blob(path)?.split('* Bulb order').length).toBe(2);
  });

  it('too long for the journal route: never queued, the text stays with the reason (review round 1, PI)', async () => {
    idb = await installFakeIdb();
    const app = await openApp('#/');
    await screen.findByText(/Hard frost overnight/u);
    act(() => setOnline(false));
    const field = screen.getByRole('textbox', { name: 'New topic for today' });
    const long = 'a'.repeat(JOURNAL_LIMITS.heading + 1);
    fireEvent.change(field, { target: { value: long } });
    const user = userEvent.setup();
    await user.click(screen.getByRole('button', { name: 'Add to today' }));
    expect((await screen.findByRole('alert')).textContent).toBe(
      'The first line is too long: at most 1,000 characters. Nothing was added.',
    );
    expect((field as HTMLTextAreaElement).value).toBe(long);
    expect(app.queue.snapshot().entries).toEqual([]);
    expect(await idbAllStrict('queue')).toEqual([]);
  });

  it.each(['topic', 'under'] as const)(
    'review round 1, PL: the queue transaction aborts after its put succeeded (%s): the text stays, nothing queued',
    async (target) => {
      idb = await installFakeIdb();
      const { IDBObjectStore } = await import('fake-indexeddb');
      const put = IDBObjectStore.prototype.put;
      // The put request succeeds, then the device aborts the transaction (quota, eviction).
      IDBObjectStore.prototype.put = function (
        this: IDBObjectStore,
        ...args: [unknown, IDBValidKey?]
      ) {
        const req = put.apply(this, args);
        if (this.name === 'queue') req.addEventListener('success', () => this.transaction.abort());
        return req;
      } as typeof put;
      try {
        const app = await openApp('#/');
        await screen.findByText(/Hard frost overnight/u);
        act(() => setOnline(false));
        const user = userEvent.setup();
        let field: HTMLTextAreaElement;
        if (target === 'topic') {
          field = screen.getByRole('textbox', { name: 'New topic for today' });
          await user.click(field);
          await user.keyboard('Kept on abort');
          await user.click(screen.getByRole('button', { name: 'Add to today' }));
        } else {
          await addUnder(user, 'Frost');
          field = screen.getByRole('textbox', { name: subtopicLabel('Frost') });
          await user.keyboard('Kept on abort');
          await user.click(screen.getByRole('button', { name: 'Add' }));
        }
        expect((await screen.findByRole('alert')).textContent).toMatch(
          /^This device could not keep the text.*It is still here; nothing was queued\.$/u,
        );
        expect(field.value).toBe('Kept on abort');
        expect(app.queue.snapshot().entries).toEqual([]);
        expect(await idbAllStrict('queue')).toEqual([]);
      } finally {
        IDBObjectStore.prototype.put = put;
      }
    },
  );

  it('the device refuses to keep queued text: it stays in the composer with the reason (never lost silently)', async () => {
    // No IndexedDB on this device.
    await openApp('#/');
    await screen.findByText(/Hard frost overnight/u);
    act(() => setOnline(false));
    const user = userEvent.setup();
    const field = screen.getByRole('textbox', { name: 'New topic for today' });
    await user.click(field);
    await user.keyboard('Kept here');
    await user.click(screen.getByRole('button', { name: 'Add to today' }));
    expect((await screen.findByRole('alert')).textContent).toMatch(
      /^This device could not keep the text.*It is still here; nothing was queued\.$/u,
    );
    expect((field as HTMLTextAreaElement).value).toBe('Kept here');
    expect(queuedItems()).toEqual([]);
  });

  it('back online: the queue flushes in captured order to the captured day, and the markers go', async () => {
    idb = await installFakeIdb();
    now = new Date(2027, 0, 5, 8, 0);
    const path = 'journal/2027-01-05.org';
    expect(blob(path)).toBeNull();
    const t = tracked();
    const app = await openApp('#/', t.api);
    await screen.findByText(EMPTY_TODAY);
    act(() => setOnline(false));
    const user = userEvent.setup();
    const field = screen.getByRole('textbox', { name: 'New topic for today' });
    for (const text of ['Seed order{Shift>}{Enter}{/Shift}Beans and peas.', 'Tool shed']) {
      await user.click(field);
      await user.keyboard(text);
      await user.click(screen.getByRole('button', { name: 'Add to today' }));
      await waitFor(() => expect((field as HTMLTextAreaElement).value).toBe(''));
    }
    const ids = app.queue.snapshot().entries.map((e) => e.id);
    expect(ids).toHaveLength(2);
    act(() => setOnline(true));
    await waitFor(() => expect(app.queue.snapshot().entries).toEqual([]), WAIT);
    await t.written();
    expect(t.sent.map((r) => r.queueId)).toEqual(ids);
    expect(blob(path)).toBe(
      appendTopic(
        newJournalText('2027-01-05', { heading: 'Seed order', body: 'Beans and peas.' }),
        {
          heading: 'Tool shed',
        },
      ),
    );
    expect(await screen.findByRole('heading', { name: 'Tool shed' }, WAIT)).toBeTruthy();
    await waitFor(() => expect(queuedItems()).toEqual([]));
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
      (screen.getByRole('button', { name: 'More actions for “Kitchen”' }) as HTMLButtonElement)
        .disabled,
    ).toBe(true);
    expect(screen.getByText(finishEditingFirst('Frost'))).toBeTruthy();
    // Cancel discards: nothing written, nothing kept.
    const before = await head();
    await user.click(screen.getByRole('button', { name: 'Cancel' }));
    await fx.settled();
    expect(await head()).toBe(before);
    expect(window.localStorage.getItem('orp-draft:2026-12-14')).toBeNull();
  });

  describe('toolbar (pilot T4)', () => {
    const toolbarNames = () =>
      within(screen.getByRole('toolbar', { name: 'Formatting' }))
        .getAllByRole('button')
        .map((b) => b.getAttribute('aria-label'));

    it('offers link, list, TODO and tag only: no heading moves, no new sibling', async () => {
      await openApp('#/today/2026-12-15');
      const user = userEvent.setup();
      await user.click(await screen.findByRole('button', { name: 'Edit “Market”' }));
      const view = await sectionView('Market');
      expect(toolbarNames()).toEqual(['Insert link', 'List item', 'Toggle TODO', 'Add tag']);
      // The heading shortcuts are not bound: no heading changes level, none is added.
      const text = view.state.doc.toString();
      for (const k of [
        { key: 'ArrowLeft', altKey: true },
        { key: 'ArrowRight', altKey: true },
      ]) {
        fireEvent.keyDown(view.contentDOM, k);
      }
      expect(view.state.doc.toString()).toBe(text);
      // Mod-Enter is CodeMirror's own blank line here, not a new sibling heading.
      fireEvent.keyDown(view.contentDOM, { key: 'Enter', ctrlKey: true });
      expect(
        view.state.doc
          .toString()
          .split('\n')
          .filter((l) => l.startsWith('*')),
      ).toEqual(['* Market']);
      act(() => {
        view.dispatch({ changes: { from: 0, to: view.state.doc.length, insert: text } });
      });
      // The enabled actions still work: List item.
      await user.click(screen.getByRole('button', { name: 'List item' }));
      expect(view.state.doc.toString().split('\n')).toContain('- ');
    });

    it('a tag in a heading section goes on the heading, never into #+filetags', async () => {
      const DAY11 = 'journal/2026-12-11.org';
      const before = blob(DAY11) as string;
      const s = savesOf();
      await openApp('#/today/2026-12-11', s.api);
      const user = userEvent.setup();
      await user.click(await screen.findByRole('button', { name: 'Edit “Pruning”' }));
      const view = await sectionView('Pruning');
      const field = view.state.doc.toString();
      expect(field.startsWith('* Pruning\n')).toBe(true);
      await user.click(screen.getByRole('button', { name: 'Add tag' }));
      const dialog = await screen.findByRole('dialog', { name: 'Add tag' });
      await user.type(within(dialog).getByRole('textbox', { name: 'Tag' }), 'errand{Enter}');
      expect(view.state.doc.toString()).toBe(field.replace('* Pruning\n', '* Pruning :errand:\n'));
      await user.click(screen.getByRole('button', { name: 'Save' }));
      await s.saved();
      const after = blob(DAY11) as string;
      // Only the heading line changed; the file's own tags line is as it was.
      expect(after).toBe(before.replace('* Pruning\n', '* Pruning :errand:\n'));
      expect(after).toContain('#+filetags: :journal:\n');
      expect(after.match(/#\+filetags/gu)).toHaveLength(1);
    });

    it('link insert is a byte-preserving splice of the saved file', async () => {
      const before = blob(DAY15) as string;
      const s = savesOf();
      await openApp('#/today/2026-12-15', s.api);
      const user = userEvent.setup();
      await user.click(await screen.findByRole('button', { name: 'Edit “Call with Pat”' }));
      const view = await sectionView('Call with Pat');
      const field = view.state.doc.toString();
      act(() => {
        view.dispatch({ selection: { anchor: view.state.doc.length } });
      });
      await user.click(screen.getByRole('button', { name: 'Insert link' }));
      const dialog = await screen.findByRole('dialog', { name: 'Insert link' });
      await user.type(
        within(dialog).getByRole('combobox', { name: 'Search titles and aliases' }),
        'Pat Sample',
      );
      await user.click(await within(dialog).findByRole('option', { name: /Pat Sample/u }, WAIT));
      // Pat Sample's ID, as the day's own link to it has it.
      const patId = /\[\[id:([^\]]+)\]\[Pat Sample\]\]/u.exec(before)?.[1];
      expect(patId).toBeTruthy();
      const link = `[[id:${patId}][Pat Sample]]`;
      expect(view.state.doc.toString()).toBe(field + link);
      await user.click(screen.getByRole('button', { name: 'Save' }));
      await s.saved();
      // Every byte outside the inserted link is the file as it was.
      expect(before.includes(field)).toBe(true);
      expect(blob(DAY15)).toBe(before.replace(field, field + link));
    });

    it('offline: no link button (the picker needs a connection); the rest stay', async () => {
      await openApp('#/today/2026-12-15');
      const user = userEvent.setup();
      await user.click(await screen.findByRole('button', { name: 'Edit “Market”' }));
      await sectionView('Market');
      act(() => setOnline(false));
      await waitFor(() => expect(toolbarNames()).toEqual(['List item', 'Toggle TODO', 'Add tag']));
    });
  });

  it('Cancel after typing and a pause longer than the old idle save: nothing committed, Today shows the original (round 1)', async () => {
    const original = blob('journal/2026-12-14.org') as string;
    const s = savesOf();
    await openApp('#/today/2026-12-14', s.api);
    const user = userEvent.setup();
    const tip = await head();
    await user.click(await screen.findByRole('button', { name: 'Edit “Kitchen”' }));
    typeAtEnd(await sectionView('Kitchen'), '\nTyped, then cancelled.');
    // Longer than the editor's idle save: the section field never commits on idle.
    await act(() => new Promise((resolve) => setTimeout(resolve, IDLE_SAVE_MS + 500)));
    await s.saved();
    await fx.settled();
    expect(window.localStorage.getItem('orp-draft:2026-12-14')).toContain('Typed, then cancelled.');
    await user.click(screen.getByRole('button', { name: 'Cancel' }));
    await s.saved();
    await fx.settled();
    expect(await head()).toBe(tip);
    expect(blob('journal/2026-12-14.org')).toBe(original);
    expect(window.localStorage.getItem('orp-draft:2026-12-14')).toBeNull();
    expect(screen.queryByText(/Typed, then cancelled\./u)).toBeNull();
    expect(screen.getByRole('heading', { name: 'Kitchen' })).toBeTruthy();
  }, 30_000);

  it('edit, save: one commit, only the section changed, and the view shows the saved text', async () => {
    const before = blob(DAY15) as string;
    const s = savesOf();
    await openApp('#/today/2026-12-15', s.api);
    const user = userEvent.setup();
    const tip = await head();
    await user.click(await screen.findByRole('button', { name: 'Edit “Market”' }));
    const view = await sectionView('Market');
    typeAtEnd(view, '\nAnd seed potatoes.');
    await user.click(screen.getByRole('button', { name: 'Save' }));
    await s.saved();
    // Exactly one commit on the tip captured before editing, changing only this file.
    const git = (...args: string[]) =>
      execFileSync('git', ['-C', fx.remote.bare, ...args], { encoding: 'utf8' }).trim();
    expect(git('rev-parse', 'main^')).toBe(tip);
    expect(git('diff', '--name-only', tip, 'main')).toBe(DAY15);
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
    // Meanwhile (the field open, nothing typed yet) Emacs rewrites the same line.
    const current = blob(DAY15) as string;
    await fx.remote.emacs.commit(
      DAY15,
      current.replace('worm bin plan.', 'worm bin plan, from Emacs.'),
    );
    const text = view.state.doc.toString();
    act(() => {
      const at = text.indexOf('worm bin plan.');
      view.dispatch({
        changes: { from: at, to: at + 'worm bin plan.'.length, insert: 'worm bin plan, typed.' },
      });
    });
    const before = await head();
    await user.click(screen.getByRole('button', { name: 'Save' }));
    await s.saved();
    expect((await screen.findByRole('alert', {}, WAIT)).textContent).toBe(CONFLICT_PLACEHOLDER);
    expect(await head()).toBe(before);
    const draft = JSON.parse(window.localStorage.getItem('orp-draft:2026-12-15') ?? 'null');
    expect(draft?.conflictId).toBeTruthy();
    expect(draft?.text).toContain('worm bin plan, typed.');
    // Close, Today kept mounted: the draft and its conflict stay, every pencil
    // and plus of the day waits, and Today points to the note view (round 1).
    await user.click(screen.getByRole('button', { name: 'Close' }));
    expect(await screen.findByText(DAY_DRAFT_CONFLICT)).toBeTruthy();
    for (const name of ['Edit “Market”', 'Edit “Call with Pat”', 'More actions for “Market”']) {
      expect((screen.getByRole('button', { name }) as HTMLButtonElement).disabled, name).toBe(true);
    }
    await fx.settled();
    expect(screen.queryByText(/worm bin plan, typed\./u)).toBeNull();
    const kept = JSON.parse(window.localStorage.getItem('orp-draft:2026-12-15') ?? 'null');
    expect({ ...kept, updatedAt: 0 }).toEqual({ ...draft, updatedAt: 0 });
    expect(await head()).toBe(before);
  });

  it('a failed Save keeps the draft: Today kept mounted, every pencil and plus waits (round 1)', async () => {
    const before = blob('journal/2026-11-21.org') as string;
    const failing = savesOf(fx.api, true);
    await openApp('#/today/2026-11-21', failing.api);
    const user = userEvent.setup();
    await user.click(await screen.findByRole('button', { name: 'Edit “Shed”' }));
    typeAtEnd(await sectionView('Shed'), '\nAnd the gutter.');
    await user.click(screen.getByRole('button', { name: 'Save' }));
    await failing.saved();
    await waitFor(() => expect(screen.queryByRole('textbox', { name: 'Edit “Shed”' })).toBeNull());
    await fx.settled();
    for (const name of ['Edit “Seed trays”', 'Edit “Shed”', 'More actions for “Seed trays”']) {
      expect((screen.getByRole('button', { name }) as HTMLButtonElement).disabled, name).toBe(true);
    }
    expect(screen.getByText(sectionUnsaved('Shed'))).toBeTruthy();
    // The view shows the server's text, the draft keeps the typing.
    expect(screen.queryByText(/And the gutter\./u)).toBeNull();
    const draft = JSON.parse(window.localStorage.getItem('orp-draft:2026-11-21') ?? 'null');
    expect(draft?.text).toContain('And the gutter.');
    expect(draft?.notSynced).toBe(true);
    expect(blob('journal/2026-11-21.org')).toBe(before);
  });

  /** Draft writes fail as a full device does, until the returned switch turns them back on. */
  function storageFull(): { works: () => void } {
    let full = true;
    const real = Storage.prototype.setItem;
    vi.spyOn(Storage.prototype, 'setItem').mockImplementation(function (
      this: Storage,
      key: string,
      value: string,
    ) {
      if (full && key.startsWith('orp-draft:')) {
        throw new DOMException('quota', 'QuotaExceededError');
      }
      real.call(this, key, value);
    });
    return { works: () => (full = false) };
  }

  it('a failed Save whose draft this device cannot keep: the field stays open with its text, Save again and Discard (round 2, GB)', async () => {
    const before = blob('journal/2026-11-21.org') as string;
    storageFull();
    const failing = savesOf(fx.api, true);
    await openApp('#/today/2026-11-21', failing.api);
    const user = userEvent.setup();
    await user.click(await screen.findByRole('button', { name: 'Edit “Shed”' }));
    const view = await sectionView('Shed');
    typeAtEnd(view, '\nAnd the gutter.');
    await user.click(screen.getByRole('button', { name: 'Save' }));
    await failing.saved();
    await fx.settled();
    // Never closed: the field is the only copy.
    expect(await screen.findByText(DRAFT_NOT_KEPT)).toBeTruthy();
    expect((await sectionView('Shed')).state.doc.toString()).toContain('And the gutter.');
    expect(screen.queryByRole('button', { name: 'Cancel' })).toBeNull();
    expect(window.localStorage.getItem('orp-draft:2026-11-21')).toBeNull();
    // Save again tries again (still offline): still open.
    await user.click(screen.getByRole('button', { name: 'Save again' }));
    await failing.saved();
    expect(screen.getByText(DRAFT_NOT_KEPT)).toBeTruthy();
    expect((await sectionView('Shed')).state.doc.toString()).toContain('And the gutter.');
    // Only an explicit Discard ends it.
    await user.click(screen.getByRole('button', { name: 'Discard' }));
    await waitFor(() => expect(screen.queryByRole('textbox', { name: 'Edit “Shed”' })).toBeNull());
    expect(screen.queryByText(DRAFT_NOT_KEPT)).toBeNull();
    expect(screen.queryByText(sectionUnsaved('Shed'))).toBeNull();
    expect(blob('journal/2026-11-21.org')).toBe(before);
  });

  it('a Conflict whose draft this device cannot keep: Close keeps the field open until Save again keeps it (round 2, GB)', async () => {
    const storage = storageFull();
    const s = savesOf();
    await openApp('#/today/2026-12-15', s.api);
    const user = userEvent.setup();
    await user.click(await screen.findByRole('button', { name: 'Edit “Market”' }));
    const view = await sectionView('Market');
    const current = blob(DAY15) as string;
    await fx.remote.emacs.commit(DAY15, current.replace('a bag of grit.', 'a bag of grit, Emacs.'));
    const text = view.state.doc.toString();
    act(() => {
      const at = text.indexOf('a bag of grit.');
      view.dispatch({
        changes: { from: at, to: at + 'a bag of grit.'.length, insert: 'a bag of grit, typed.' },
      });
    });
    await user.click(screen.getByRole('button', { name: 'Save' }));
    await s.saved();
    // The conflict could not be kept: no Close, the field stays with its text.
    expect(await screen.findByText(DRAFT_NOT_KEPT, {}, WAIT)).toBeTruthy();
    expect(screen.queryByRole('button', { name: 'Close' })).toBeNull();
    expect((await sectionView('Market')).state.doc.toString()).toContain('typed.');
    expect(window.localStorage.getItem('orp-draft:2026-12-15')).toBeNull();
    // Storage back: Save again keeps the conflict draft, then the field closes.
    storage.works();
    await user.click(screen.getByRole('button', { name: 'Save again' }));
    expect(await screen.findByText(DAY_DRAFT_CONFLICT)).toBeTruthy();
    const draft = JSON.parse(window.localStorage.getItem('orp-draft:2026-12-15') ?? 'null');
    expect(draft?.conflictId).toBeTruthy();
    expect(draft?.text).toContain('a bag of grit, typed.');
  });

  it('storage failing: stepping, picking a day or opening the note is held while the field holds text it could not keep or its save is out (round 3, HC)', async () => {
    storageFull();
    let release: () => void = () => undefined;
    const gate = new Promise<void>((resolve) => (release = resolve));
    const s = savesOf({
      ...fx.api,
      async saveNote() {
        await gate;
        throw new TypeError('Failed to fetch');
      },
    });
    await openApp('#/today/2026-11-21', s.api);
    const user = userEvent.setup();
    await user.click(await screen.findByRole('button', { name: 'Edit “Shed”' }));
    typeAtEnd(await sectionView('Shed'), '\nAnd the gutter.');
    expect(await screen.findByText(DRAFT_NOT_KEPT, {}, WAIT)).toBeTruthy();
    const stillHere = async () => {
      expect(dayTitle()).toBe('November, 21 2026 (Sat)');
      expect((await sectionView('Shed')).state.doc.toString()).toContain('And the gutter.');
      expect(screen.getByText(DRAFT_NOT_KEPT)).toBeTruthy();
    };
    await user.click(screen.getByRole('button', { name: /^Previous day/u }));
    await stillHere();
    fireEvent.change(screen.getByLabelText('Pick a date'), { target: { value: '2026-11-20' } });
    await stillHere();
    await user.click(screen.getByRole('link', { name: 'Open as note' }));
    await stillHere();
    // A save out holds too.
    await user.click(screen.getByRole('button', { name: 'Save again' }));
    await user.click(screen.getByRole('button', { name: /^Next day/u }));
    await stillHere();
    release();
    await s.saved();
    await stillHere();
    // Only Discard frees the day.
    await user.click(screen.getByRole('button', { name: 'Discard' }));
    await user.click(screen.getByRole('button', { name: /^Previous day/u }));
    await waitFor(() => expect(dayTitle()).toBe('November, 20 2026 (Fri)'));
  });

  it('storage failing: a step taken before the warning, or the tab bar, unmounts the field; back on the day it opens with its text, Save again and Discard (round 3, HC)', async () => {
    storageFull();
    await openApp('#/');
    const user = userEvent.setup();
    await user.click(await screen.findByRole('button', { name: 'Edit “Kitchen”' }, WAIT));
    typeAtEnd(await sectionView('Kitchen'), '\nFresh loaf.');
    // At once, before the draft writer has tried storage.
    fireEvent.click(screen.getByRole('button', { name: /^Previous day/u }));
    await waitFor(() => expect(dayTitle()).toBe('December, 13 2026 (Sun)'));
    const reopened = async () => {
      expect((await sectionView('Kitchen')).state.doc.toString()).toContain('Fresh loaf.');
      expect(await screen.findByText(DRAFT_NOT_KEPT, {}, WAIT)).toBeTruthy();
      expect(screen.getByRole('button', { name: 'Save again' })).toBeTruthy();
      expect(screen.getByRole('button', { name: 'Discard' })).toBeTruthy();
    };
    await user.click(screen.getByRole('button', { name: 'Today' }));
    await waitFor(() => expect(dayTitle()).toBe('December, 14 2026 (Mon)'));
    await reopened();
    // The tab bar unmounts Today altogether.
    const tabBar = screen
      .getAllByRole('navigation', { name: 'Primary' })
      .find((n) => n.closest('aside') === null)!;
    await user.click(within(tabBar).getByRole('link', { name: 'Find' }));
    await waitFor(() => expect(dayTitle()).toBeUndefined());
    await user.click(within(tabBar).getByRole('link', { name: 'Today' }));
    await waitFor(() => expect(dayTitle()).toBe('December, 14 2026 (Mon)'));
    await reopened();
    // Discard ends it; nothing comes back.
    await user.click(screen.getByRole('button', { name: 'Discard' }));
    await waitFor(() =>
      expect(screen.queryByRole('textbox', { name: 'Edit “Kitchen”' })).toBeNull(),
    );
    await user.click(within(tabBar).getByRole('link', { name: 'Find' }));
    await user.click(within(tabBar).getByRole('link', { name: 'Today' }));
    expect(await screen.findByRole('button', { name: 'Edit “Kitchen”' }, WAIT)).toBeTruthy();
    expect(screen.queryByRole('textbox', { name: 'Edit “Kitchen”' })).toBeNull();
  });

  /** Saves wait for `release()`, then come back as a conflict (a late 409). */
  function lateConflict() {
    let release: () => void = () => undefined;
    const gate = new Promise<void>((resolve) => (release = resolve));
    const s = savesOf({
      ...fx.api,
      async saveNote() {
        await gate;
        return { kind: 'conflict', conflictId: 'late-409' };
      },
    });
    return { ...s, release };
  }
  const stored = (id: string) =>
    JSON.parse(window.localStorage.getItem(`orp-draft:${id}`) ?? 'null');

  it('one owner per note while a save is out: back on the day nothing opens on it, on any screen; a late conflict keeps A (round 2, GC)', async () => {
    const before = blob('journal/2026-11-21.org') as string;
    const late = lateConflict();
    await openApp('#/today/2026-11-21', late.api);
    const user = userEvent.setup();
    await user.click(await screen.findByRole('button', { name: 'Edit “Shed”' }));
    typeAtEnd(await sectionView('Shed'), '\nText A.');
    await user.click(screen.getByRole('button', { name: 'Save' }));
    // The stepper waits while the save is out (round 3, HC).
    await user.click(screen.getByRole('button', { name: /^Previous day/u }));
    expect(dayTitle()).toBe('November, 21 2026 (Sat)');
    // Away by the route and back while the save is out.
    act(() => {
      window.location.hash = '#/today/2026-11-20';
    });
    await waitFor(() => expect(dayTitle()).toBe('November, 20 2026 (Fri)'));
    act(() => {
      window.location.hash = '#/today/2026-11-21';
    });
    await waitFor(() => expect(dayTitle()).toBe('November, 21 2026 (Sat)'));
    // Refused: the draft does not reopen, the pencils wait, and Today says why.
    expect(await screen.findByText(NOTE_STILL_SAVING)).toBeTruthy();
    expect(screen.queryByRole('textbox', { name: 'Edit “Shed”' })).toBeNull();
    for (const name of ['Edit “Shed”', 'Edit “Seed trays”']) {
      const pencil = (await screen.findByRole('button', { name }, WAIT)) as HTMLButtonElement;
      expect(pencil.disabled, name).toBe(true);
    }
    // The editor on another screen is refused too.
    act(() => {
      window.location.hash = '#/note/2026-11-21';
    });
    await user.click(await screen.findByRole('radio', { name: 'Edit' }, WAIT));
    expect(await screen.findByText(NOTE_STILL_SAVING)).toBeTruthy();
    expect(screen.queryByRole('textbox', { name: 'Note text' })).toBeNull();
    // The late conflict: nothing newer, so the stored draft is A with it.
    late.release();
    await late.saved();
    expect(stored('2026-11-21')).toMatchObject({ conflictId: 'late-409' });
    expect(stored('2026-11-21')?.text).toContain('Text A.');
    expect(blob('journal/2026-11-21.org')).toBe(before);
  });

  it('a late outcome never overwrites a newer session’s draft, also through Close (round 2, GC; round 3, HB)', async () => {
    const late = lateConflict();
    await openApp('#/today/2026-11-21', late.api);
    const user = userEvent.setup();
    await user.click(await screen.findByRole('button', { name: 'Edit “Shed”' }));
    typeAtEnd(await sectionView('Shed'), '\nText A.');
    await user.click(screen.getByRole('button', { name: 'Save' }));
    await waitFor(() => expect(stored('2026-11-21')?.text).toContain('Text A.'));
    // A newer session (another tab, or a page reloaded) stores B meanwhile.
    const a = stored('2026-11-21');
    const newer = {
      ...a,
      text: a.text.replace('Text A.', 'Text B.'),
      gen: a.gen + 1,
      writer: 'another-tab',
    };
    window.localStorage.setItem('orp-draft:2026-11-21', JSON.stringify(newer));
    late.release();
    await late.saved();
    await waitFor(() => expect(screen.getByRole('alert').textContent).toBe(CONFLICT_PLACEHOLDER));
    expect(stored('2026-11-21')).toEqual(newer);
    // Close keeps the field's conflict only where nothing newer is stored: B stays.
    await user.click(screen.getByRole('button', { name: 'Close' }));
    await waitFor(() => expect(screen.queryByRole('textbox', { name: 'Edit “Shed”' })).toBeNull());
    expect(stored('2026-11-21')).toEqual(newer);
  });

  it('a late failed save, then the field closes and unmounts: the newer draft stays (round 3, HB)', async () => {
    let release: () => void = () => undefined;
    const gate = new Promise<void>((resolve) => (release = resolve));
    const s = savesOf({
      ...fx.api,
      async saveNote() {
        await gate;
        throw new TypeError('Failed to fetch');
      },
    });
    await openApp('#/today/2026-11-21', s.api);
    const user = userEvent.setup();
    await user.click(await screen.findByRole('button', { name: 'Edit “Shed”' }));
    typeAtEnd(await sectionView('Shed'), '\nText A.');
    await user.click(screen.getByRole('button', { name: 'Save' }));
    await waitFor(() => expect(stored('2026-11-21')?.text).toContain('Text A.'));
    const a = stored('2026-11-21');
    const newer = {
      ...a,
      text: a.text.replace('Text A.', 'Text B.'),
      gen: a.gen + 1,
      writer: 'another-tab',
    };
    window.localStorage.setItem('orp-draft:2026-11-21', JSON.stringify(newer));
    release();
    await s.saved();
    // Not synced: the field closes (kept) and unmounts; its cleanup flush leaves B alone.
    await waitFor(() => expect(screen.queryByRole('textbox', { name: 'Edit “Shed”' })).toBeNull());
    await user.click(screen.getByRole('button', { name: /^Previous day/u }));
    await waitFor(() => expect(dayTitle()).toBe('November, 20 2026 (Fri)'));
    expect(stored('2026-11-21')).toEqual(newer);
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
    // Leaving keeps the restored draft on this device (nothing sent); start clean.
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

describe('the composer without field-sizing, and beside an open section', () => {
  it('writes its height from the text (useAutoGrow is wired to both composers)', async () => {
    vi.stubGlobal('CSS', { ...globalThis.CSS, supports: () => false });
    const height = vi
      .spyOn(HTMLElement.prototype, 'scrollHeight', 'get')
      .mockImplementation(function (this: HTMLElement) {
        return 44 + 24 * ((this as HTMLTextAreaElement).value?.split('\n').length - 1 || 0);
      });
    try {
      await openApp('#/');
      await screen.findByText(/Hard frost overnight/u);
      const user = userEvent.setup();
      const topic = screen.getByRole('textbox', { name: 'New topic for today' });
      expect(topic.style.height).toBe('44px');
      await user.type(topic, 'a{Shift>}{Enter}{/Shift}b');
      expect(topic.style.height).toBe('68px');
      await user.clear(topic);
      await addUnder(user, 'Kitchen');
      const under = screen.getByRole('textbox', { name: subtopicLabel('Kitchen') });
      await user.type(under, 'a{Shift>}{Enter}{/Shift}b');
      expect(under.style.height).toBe('68px');
    } finally {
      height.mockRestore();
      vi.unstubAllGlobals();
    }
  });

  it('on touch, an open section takes the + button away and puts nothing above the section', async () => {
    const restore = window.matchMedia;
    window.matchMedia = ((query: string) => ({
      matches: query.includes('coarse'),
      media: query,
      addEventListener: () => undefined,
      removeEventListener: () => undefined,
    })) as unknown as typeof window.matchMedia;
    try {
      await openApp('#/');
      await screen.findByText(/Hard frost overnight/u);
      const plus = () => screen.queryByRole('button', { name: 'Add to today' });
      expect(plus()).not.toBeNull();
      const user = userEvent.setup();
      // Even with Quick Add open (its day is inert to a person, not to the
      // screen itself: a restored draft opens a section the same way).
      await user.click(plus()!);
      expect(document.querySelector('[data-quick-add]')).not.toBeNull();
      fireEvent.click(document.querySelector('[aria-label="Edit “Kitchen”"]')!);
      expect(document.querySelector('[data-quick-add]')).toBeNull();
      expect(plus()).toBeNull();
      expect(screen.getByText('Finish editing “Kitchen” first.').className).toContain(
        'max-lg:hidden',
      );
    } finally {
      window.matchMedia = restore;
    }
  });
});

describe('the composer and a press elsewhere (found by the batch 11 browser tests)', () => {
  it('focus, blur and a press never change the field: its height is its text', async () => {
    await openApp('#/');
    await screen.findByText(/Hard frost overnight/u);
    const field = screen.getByRole('textbox', {
      name: 'New topic for today',
    }) as HTMLTextAreaElement;
    const plus = screen.getByRole('button', { name: 'More actions for “Kitchen”' });
    const resting = field.className;
    act(() => field.focus());
    fireEvent.pointerDown(plus);
    act(() => field.blur());
    fireEvent.pointerUp(plus);
    expect([field.rows, field.className]).toEqual([1, resting]);
  });
});
