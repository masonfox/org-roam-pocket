/** @vitest-environment jsdom */
/**
 * Batch 10 screens without the app: Settings's sync details (task 10.4), the Not
 * synced detail (10.3) and the conflict view with Merge by hand (10.2), on an
 * in-memory API. The app-level flows (toast, pull, routes) are in
 * `test/sync-flow.test.tsx`; the bytes of every resolution path are in
 * `test/byte-preservation.test.ts`.
 */
import { act, cleanup, fireEvent, screen, waitFor, within } from '@testing-library/react';
import { EditorView } from '@codemirror/view';
import userEvent from '@testing-library/user-event';
import type { ReactElement } from 'react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type {
  ConflictRecord,
  NotesApi,
  ResolveRequest,
  ResolveResult,
  SyncDetails,
  SyncOutcome,
} from '../api/client';
import {
  draftKey,
  keptKey,
  readDraft,
  unhideDraft,
  writeDraft,
  type Draft,
} from '../editor/drafts';
import { anyWriteOut } from '../editor/pending-saves';
import { SettingsScreen } from '../shell/screens/SettingsScreen';
import { installMatchMedia, renderWithQuery } from '../test-utils';
import { ThemeProvider } from '../theme/ThemeProvider';
import { CONFLICT_OFFLINE, ConflictScreen, type KeptTheirs } from './ConflictScreen';
import { MARKERS_LEFT } from './MergeEditor';
import { causeSentence, NOT_REACHED, NotSyncedScreen } from './NotSyncedScreen';

afterEach(() => {
  cleanup();
  localStorage.clear();
});

const DETAILS: SyncDetails = {
  lastPullAt: '2026-12-14T09:41:00.000Z',
  lastPushAt: '2026-12-14T09:40:00.000Z',
  head: 'abcdef0123456789',
  remoteHead: '0123456789abcdef',
  unpushed: 2,
  unpushedCommits: [
    {
      rev: 'r2',
      subject: '#pocket: UPDATE sample_idea.org - 2026-12-14 09:42 AM',
      time: '2026-12-14T09:42:00.000Z',
      files: ['permanent/sample_idea.org'],
    },
    {
      rev: 'r3',
      subject: '#pocket: UPDATE sample_idea.org, garden_plan.org - 2026-12-14 09:43 AM',
      time: '2026-12-14T09:43:00.000Z',
      files: ['permanent/sample_idea.org', 'permanent/garden_plan.org'],
    },
  ],
  lastError: {
    cause: 'network',
    message: 'The repository could not be reached over the network.',
    at: '2026-12-14T09:43:00.000Z',
  },
  writes: { enabled: true },
  blocked: null,
  conflicts: 0,
};

/** Settings holds the theme switcher, so it renders inside the theme provider. */
const renderSettings = (ui: ReactElement) => {
  installMatchMedia(false);
  return renderWithQuery(<ThemeProvider>{ui}</ThemeProvider>);
};

describe('Settings: sync details (task 10.4)', () => {
  it('shows last pull, last push, branch head, unpushed count and last error, and Sync now', async () => {
    const user = userEvent.setup();
    const onSyncNow = vi.fn(async (): Promise<SyncOutcome> => ({
      kind: 'synced',
      changed: true,
      details: DETAILS,
    }));
    renderSettings(
      <SettingsScreen status={{ kind: 'not-synced' }} details={DETAILS} onSyncNow={onSyncNow} />,
    );
    const row = (term: string) => screen.getByText(term, { selector: 'dt' }).nextElementSibling!;
    expect(row('Last pull').textContent).not.toBe('—');
    expect(row('Last push').textContent).not.toBe('—');
    expect(row('Branch head').textContent).toBe('abcdef0');
    expect(row('Remote head').textContent).toBe('0123456');
    expect(row('Not pushed').textContent).toBe('2');
    expect(row('Queued').textContent).toBe('0');
    expect(row('Last error').textContent).toBe(DETAILS.lastError!.message);
    expect(screen.queryByRole('note')).toBeNull();
    await user.click(screen.getByRole('button', { name: 'Sync now' }));
    expect(onSyncNow).toHaveBeenCalledOnce();
    expect((await screen.findByRole('status')).textContent).toBe('Synced. New changes pulled.');
  });

  it('shows dashes before the details load, and the result of a failed Sync now', async () => {
    const user = userEvent.setup();
    renderSettings(
      <SettingsScreen
        status={{ kind: 'saved' }}
        details={null}
        onSyncNow={async () => ({ kind: 'offline' })}
      />,
    );
    expect(
      screen.getByText('Branch head', { selector: 'dt' }).nextElementSibling!.textContent,
    ).toBe('—');
    await user.click(screen.getByRole('button', { name: 'Sync now' }));
    expect((await screen.findByRole('status')).textContent).toBe('Could not reach the server.');
  });

  it.each([
    ['no deploy key', 'Writes disabled: no deploy key'],
    ['key file permissions', 'Writes disabled: key file permissions'],
  ])(
    'spec: Key file too open (and %s): Settings shows the server reason, never the key or its path',
    (reason, line) => {
      const details: SyncDetails = {
        ...DETAILS,
        writes: { enabled: false, reason, message: line },
      };
      const { container } = renderSettings(
        <SettingsScreen status={{ kind: 'saved' }} details={details} />,
      );
      expect(screen.getByRole('note').textContent).toBe(line);
      expect(container.textContent).not.toMatch(/secrets|deploy_key|BEGIN/);
    },
  );
});

describe('Not synced detail (task 10.3)', () => {
  const props = {
    titleOf: (d: { file?: string }) =>
      d.file === 'permanent/sample_idea.org' ? 'Sample Idea' : (d.file ?? ''),
    syncing: false,
    onOpenNote: () => undefined,
  };

  it('spec: Error state on a screen: one sentence on what failed, the files not pushed, and Retry now', async () => {
    const user = userEvent.setup();
    const onRetry = vi.fn(async (): Promise<SyncOutcome> => ({
      kind: 'not-synced',
      cause: 'network',
      message: DETAILS.lastError!.message,
      details: DETAILS,
    }));
    renderWithQuery(
      <NotSyncedScreen details={DETAILS} deviceDrafts={[]} onRetry={onRetry} {...props} />,
    );
    expect(screen.getByRole('heading', { name: 'Not synced' })).toBeTruthy();
    expect(screen.getByText(DETAILS.lastError!.message, { selector: 'p' })).toBeTruthy();
    // Each file once, though two commits touch it.
    const items = screen.getAllByRole('listitem').map((li) => li.textContent);
    expect(items).toEqual([
      'Sample Ideapermanent/sample_idea.org',
      'permanent/garden_plan.orgpermanent/garden_plan.org',
    ]);
    await user.click(screen.getByRole('button', { name: 'Retry now' }));
    expect(onRetry).toHaveBeenCalledOnce();
    expect((await screen.findByRole('status')).textContent).toBe(DETAILS.lastError!.message);
  });

  it('lists saves kept only on this device with Open, never sending them by itself', async () => {
    const user = userEvent.setup();
    const onOpenNote = vi.fn();
    const onRetry = vi.fn(async () => null);
    const draft: Draft = {
      v: 1,
      noteId: 'n1',
      file: 'permanent/sample_idea.org',
      baseRev: 'r1',
      baseText: 'a\n',
      text: 'b\n',
      updatedAt: 1,
      notSynced: true,
    };
    renderWithQuery(
      <NotSyncedScreen
        details={null}
        deviceDrafts={[draft]}
        {...props}
        onOpenNote={onOpenNote}
        onRetry={onRetry}
      />,
    );
    expect(screen.getByText(NOT_REACHED)).toBeTruthy();
    await user.click(screen.getByRole('button', { name: 'Open' }));
    expect(onOpenNote).toHaveBeenCalledWith('n1');
    expect(onRetry).not.toHaveBeenCalled();
  });

  it('the cause sentence: blocked, writes disabled, the last error, or not reached', () => {
    expect(causeSentence(null)).toBe(NOT_REACHED);
    expect(
      causeSentence({
        ...DETAILS,
        blocked: { error: 'blocked', message: 'Server needs attention.' },
      }),
    ).toBe('Server needs attention.');
    expect(
      causeSentence({
        ...DETAILS,
        writes: {
          enabled: false,
          reason: 'no deploy key',
          message: 'Writes disabled: no deploy key',
        },
      }),
    ).toBe('Writes disabled: no deploy key');
    expect(causeSentence({ ...DETAILS, lastError: null })).toMatch(/did not complete/);
  });

  it('says everything is synced when nothing is owed', () => {
    renderWithQuery(
      <NotSyncedScreen
        details={{ ...DETAILS, unpushed: 0, unpushedCommits: [], lastError: null }}
        deviceDrafts={[]}
        onRetry={async () => null}
        {...props}
      />,
    );
    expect(screen.getByText('Everything is synced.')).toBeTruthy();
  });
});

describe('conflict view (task 10.2)', () => {
  const MINE = 'Title\r\nshared one\r\nshared two\r\nmy line\r\nshared three\r\n';
  const THEIRS = 'Title\r\nshared one\r\nshared two\r\ntheir line\r\nshared three\r\n';
  const RECORD: ConflictRecord = {
    id: 'c1',
    path: 'permanent/sample_idea.org',
    createdAt: '2026-12-14T09:45:00.000Z',
    theirsSubject: '#desktop: UPDATE sample_idea.org - 2026-12-14 09:41 AM',
    theirsTime: new Date(2026, 11, 14, 9, 41).toISOString(),
    noteId: 'n1',
    title: 'Sample Idea',
    base: 'Title\r\n',
    mine: MINE,
    theirs: THEIRS,
    theirsRev: 'theirs-rev',
  };

  let resolveAnswer: ResolveResult;
  let sent: ResolveRequest[];
  beforeEach(() => {
    resolveAnswer = { kind: 'resolved', rev: 'new', changed: true };
    sent = [];
  });

  const api = (record: Partial<ConflictRecord> = {}): NotesApi =>
    ({
      getConflict: async () => ({ ...RECORD, ...record }),
      resolveNote: async (_id: string, body: ResolveRequest) => {
        sent.push(body);
        return resolveAnswer;
      },
    }) as unknown as NotesApi;

  function open(over: Partial<ConflictRecord> = {}) {
    const on = {
      onResolved: vi.fn(),
      onConflictAgain: vi.fn(),
      onKeepTheirs: vi.fn<(k: KeptTheirs) => void>(),
      onSettled: vi.fn(),
    };
    renderWithQuery(
      <ConflictScreen api={api(over)} id="c1" now={() => new Date(2026, 11, 14, 12, 0)} {...on} />,
    );
    return on;
  }

  it('round 1, JH: Keep mine holds the shared in-flight write state until it settles, refused or not', async () => {
    let answer!: (r: ResolveResult) => void;
    const deferred: NotesApi = {
      ...api(),
      resolveNote: () => new Promise<ResolveResult>((done) => (answer = done)),
    };
    renderWithQuery(
      <ConflictScreen
        api={deferred}
        id="c1"
        now={() => new Date(2026, 11, 14, 12, 0)}
        onResolved={vi.fn()}
        onConflictAgain={vi.fn()}
        onKeepTheirs={vi.fn()}
        onSettled={vi.fn()}
      />,
    );
    const user = userEvent.setup();
    expect(anyWriteOut()).toBe(false);
    await user.click(await screen.findByRole('button', { name: 'Keep mine' }));
    expect(anyWriteOut()).toBe(true);
    await act(async () => answer({ kind: 'refused', status: 503, message: 'Paused.' }));
    expect(await screen.findByText('Paused.')).toBeTruthy();
    expect(anyWriteOut()).toBe(false);
  });

  it('the headline names the other side from the commit tag; its card says "pushed 9:41" (C36)', async () => {
    open();
    expect(
      await screen.findByRole('heading', {
        level: 1,
        name: 'This note changed in Emacs · desktop while you were editing',
      }),
    ).toBeTruthy();
    expect(
      screen.getByText(
        'Both versions of “Sample Idea” are kept. Nothing is committed until you choose.',
      ),
    ).toBeTruthy();
    expect(
      document.querySelectorAll('[data-side]')[1]?.querySelector('[data-side-time]')?.textContent,
    ).toBe('pushed 9:41');
    expect(screen.getByRole('button', { name: 'Keep Emacs · desktop' })).toBeTruthy();
  });

  /** The "Your edit" card's time, from the first [data-side]. */
  const mineTime = () =>
    document.querySelectorAll('[data-side]')[0]?.querySelector('[data-side-time]') ?? null;
  const savedAt939 = () =>
    writeDraft(localStorage, {
      v: 1,
      noteId: 'n1',
      file: RECORD.path,
      baseRev: 'b',
      baseText: 'Title\r\n',
      text: MINE,
      updatedAt: new Date(2026, 11, 14, 9, 39).getTime(),
      conflictId: 'c1',
    });

  it.each([
    ['conflict', {}],
    ['deleted', { theirs: null, deleted: true }],
  ] as const)(
    'C36 (%s): your card says "saved 9:39" from the draft; without a draft it has no time',
    async (_view, over) => {
      savedAt939();
      open(over);
      await screen.findByRole('heading', { level: 1 });
      await waitFor(() => expect(mineTime()?.textContent).toBe('saved 9:39'));
      cleanup();
      localStorage.clear();
      open(over);
      await screen.findByRole('heading', { level: 1 });
      expect(document.querySelectorAll('[data-side]').length).toBeGreaterThan(0);
      expect(mineTime()).toBeNull();
    },
  );

  it.each([
    ['#laptop: UPDATE sample_idea.org', 'Keep Emacs · laptop'],
    ['Edited by hand', 'Keep Elsewhere'],
  ])('labels %s as "%s"', async (subject, button) => {
    open({ theirsSubject: subject });
    expect(await screen.findByRole('button', { name: button })).toBeTruthy();
  });

  it('Changed section shows each changed place with context; Whole file shows both versions', async () => {
    const user = userEvent.setup();
    const { container } = { container: document.body };
    open();
    await screen.findByRole('heading', {
      level: 1,
      name: 'This note changed in Emacs · desktop while you were editing',
    });
    const hunk = container.querySelector('[data-hunk="0"]')!;
    expect(hunk.textContent).toContain('my line');
    expect(hunk.textContent).toContain('their line');
    expect(hunk.textContent).toContain('shared two');
    expect(hunk.textContent).not.toContain('Title');
    await user.click(screen.getByRole('radio', { name: 'Whole file' }));
    expect(container.querySelector('[data-hunk]')).toBeNull();
    const sides = screen.getAllByRole('heading', { level: 2 });
    expect(sides.map((h) => h.textContent)).toEqual(['Your edit · Browser', 'Emacs · desktop']);
    // C36: each side marks only the lines that differ, with "+" in the gutter.
    const marked = (side: Element) =>
      [...side.querySelectorAll('[data-diff-line="changed"]')].map((l) => l.textContent);
    const [mineSide, theirSide] = [...container.querySelectorAll('[data-side]')];
    expect(marked(mineSide!)).toEqual(['+my line']);
    expect(marked(theirSide!)).toEqual(['+their line']);
    expect(mineSide!.querySelector('[data-diff-line="same"] [data-gutter]')?.textContent).toBe(' ');
    // Keep mine first and primary (C36, a recorded exception to the design).
    const dock = container.querySelector('[data-action-dock]')!;
    expect([...dock.querySelectorAll('button')].map((b) => b.textContent)).toEqual([
      'Keep mine',
      'Merge by hand',
      'Keep Emacs · desktop',
    ]);
    // No drawn carriage returns.
    expect(document.body.textContent).not.toContain('\r');
  });

  it('spec: Keep mine: sends mine byte for byte against the other side, then closes', async () => {
    const user = userEvent.setup();
    const on = open();
    await user.click(await screen.findByRole('button', { name: 'Keep mine' }));
    await waitFor(() => expect(on.onResolved).toHaveBeenCalledWith('n1'));
    expect(sent).toEqual([
      { text: MINE, theirsRev: 'theirs-rev', kind: 'mine', conflictId: 'c1', device: 'Browser' },
    ]);
  });

  it('a resolution overtaken by a newer remote change ends in Conflict again, with the draft moved over', async () => {
    const user = userEvent.setup();
    resolveAnswer = { kind: 'conflict', conflictId: 'c2', message: 'Changed again.' };
    const draft: Draft = {
      v: 1,
      noteId: 'n1',
      file: RECORD.path,
      baseRev: 'b',
      baseText: 'Title\r\n',
      text: MINE,
      updatedAt: 1,
      conflictId: 'c1',
    };
    writeDraft(localStorage, draft);
    const on = open();
    await user.click(await screen.findByRole('button', { name: 'Keep mine' }));
    await waitFor(() => expect(on.onConflictAgain).toHaveBeenCalledWith('c2'));
    expect(on.onResolved).not.toHaveBeenCalled();
    expect(readDraft(localStorage, 'n1')).toMatchObject({ text: MINE, conflictId: 'c2' });
  });

  it.each([
    ['the same text: the draft moves to the replacement', MINE, 'c2'],
    [
      'a different text: the draft stays as this device’s own conflict',
      'typed\r\n',
      'local:theirs-rev',
    ],
  ])(
    'round 2, MB: a draft naming a replaced record reaches its replacement; %s',
    async (_name, text, after) => {
      const draft: Draft = {
        v: 1,
        noteId: 'n1',
        file: RECORD.path,
        baseRev: 'b',
        baseText: 'Title\r\n',
        text,
        updatedAt: 1,
        conflictId: 'c1',
      };
      writeDraft(localStorage, draft);
      // The server answers c1 with the record that replaced it.
      open({ id: 'c2' });
      expect(
        await screen.findByRole('heading', {
          level: 1,
          name: 'This note changed in Emacs · desktop while you were editing',
        }),
      ).toBeTruthy();
      expect(readDraft(localStorage, 'n1')).toEqual({ ...draft, conflictId: after });
    },
  );

  it('a failed resolution says nothing was saved and keeps both versions', async () => {
    const user = userEvent.setup();
    resolveAnswer = { kind: 'offline' };
    const on = open();
    await user.click(await screen.findByRole('button', { name: 'Keep mine' }));
    expect((await screen.findByRole('alert')).textContent).toBe(
      'No connection. Nothing was saved; both versions are kept.',
    );
    expect(on.onResolved).not.toHaveBeenCalled();
  });

  it('spec: Keep the other side: the draft is hidden (still stored, round 1 JG) and handed over whole, for Undo', async () => {
    const user = userEvent.setup();
    const draft: Draft = {
      v: 1,
      noteId: 'n1',
      file: RECORD.path,
      baseRev: 'b',
      baseText: 'Title\r\n',
      text: MINE,
      updatedAt: 1,
      conflictId: 'c1',
    };
    writeDraft(localStorage, draft);
    const on = open();
    await user.click(await screen.findByRole('button', { name: 'Keep Emacs · desktop' }));
    expect(sent).toEqual([]);
    expect(readDraft(localStorage, 'n1')).toBeNull();
    // Set aside in its own slot (round 2, MA), the note's slot free.
    expect(localStorage.getItem(keptKey(draft))).toBe(JSON.stringify(draft));
    expect(localStorage.getItem(draftKey('n1'))).toBeNull();
    unhideDraft('n1');
    expect(on.onKeepTheirs).toHaveBeenCalledWith({
      routeId: 'c1',
      recordId: 'c1',
      noteId: 'n1',
      path: 'permanent/sample_idea.org',
      theirsRev: expect.any(String) as string,
      label: 'Emacs · desktop',
      draft: expect.objectContaining({ text: MINE, conflictId: 'c1' }) as Draft,
    });
  });

  it('spec: Merge by hand: both versions marked; Done stays disabled until no marker line remains', async () => {
    const user = userEvent.setup();
    const on = open();
    await user.click(await screen.findByRole('button', { name: 'Merge by hand' }));
    const region = await screen.findByRole('region', { name: 'Merge by hand: Sample Idea' });
    const done = within(region).getByRole('button', { name: 'Done' });
    expect(done).toHaveProperty('disabled', true);
    expect(within(region).getByRole('status').textContent).toBe(MARKERS_LEFT);
    const content = region.querySelector<HTMLElement>('.cm-content')!;
    const view = EditorView.findFromDOM(content)!;
    const doc = view.state.doc.toString();
    expect(doc).toBe(
      'Title\r\nshared one\r\nshared two\r\n<<<<<<< Your edit · Browser\r\nmy line\r\n=======\r\ntheir line\r\n>>>>>>> Emacs · desktop\r\nshared three\r\n',
    );
    // Remove the marker lines and their line: a merge keeping both lines.
    const merged = 'Title\r\nshared one\r\nshared two\r\nmy line\r\ntheir line\r\nshared three\r\n';
    // Leaving one marker keeps Done disabled.
    view.dispatch({ changes: { from: 0, to: doc.length, insert: `${merged}=======\r\n` } });
    await waitFor(() => expect(done).toHaveProperty('disabled', true));
    view.dispatch({ changes: { from: 0, to: view.state.doc.length, insert: merged } });
    await waitFor(() => expect(done).toHaveProperty('disabled', false));
    fireEvent.click(done);
    await waitFor(() => expect(on.onResolved).toHaveBeenCalledWith('n1'));
    expect(sent).toEqual([
      {
        text: merged,
        theirsRev: 'theirs-rev',
        kind: 'merged',
        conflictId: 'c1',
        device: 'Browser',
      },
    ]);
  });

  /** Connectivity as the browser reports it (useOnline follows the events). */
  const setOnline = (on: boolean) =>
    act(() => {
      Object.defineProperty(navigator, 'onLine', { value: on, configurable: true });
      window.dispatchEvent(new Event(on ? 'online' : 'offline'));
    });

  it('review round 1, PL: offline with Merge by hand open, Done is disabled with the reason; nothing sent; the merge survives reconnect', async () => {
    const user = userEvent.setup();
    const draft: Draft = {
      v: 1,
      noteId: 'n1',
      file: RECORD.path,
      baseRev: 'b',
      baseText: 'Title\r\n',
      text: MINE,
      updatedAt: 1,
      conflictId: 'c1',
    };
    writeDraft(localStorage, draft);
    const stored = localStorage.getItem(draftKey('n1'));
    open();
    await user.click(await screen.findByRole('button', { name: 'Merge by hand' }));
    const region = await screen.findByRole('region', { name: 'Merge by hand: Sample Idea' });
    const done = within(region).getByRole('button', { name: 'Done' });
    const view = EditorView.findFromDOM(region.querySelector<HTMLElement>('.cm-content')!)!;
    const merged = 'Title\r\nshared one\r\nshared two\r\nmy line\r\ntheir line\r\nshared three\r\n';
    view.dispatch({ changes: { from: 0, to: view.state.doc.length, insert: merged } });
    await waitFor(() => expect(done).toHaveProperty('disabled', false));
    try {
      setOnline(false);
      await waitFor(() => expect(done).toHaveProperty('disabled', true));
      expect(within(region).getByText(CONFLICT_OFFLINE)).toBeTruthy();
      fireEvent.click(done);
      expect(sent).toEqual([]);
      setOnline(true);
      await waitFor(() => expect(done).toHaveProperty('disabled', false));
      expect(view.state.doc.toString()).toBe(merged);
      expect(localStorage.getItem(draftKey('n1'))).toBe(stored);
      expect(sent).toEqual([]);
    } finally {
      setOnline(true);
    }
  });

  it('review round 1, PL: offline with the deletion confirm open, Discard mine is disabled with the reason; the draft survives reconnect', async () => {
    const user = userEvent.setup();
    const draft: Draft = {
      v: 1,
      noteId: 'n1',
      file: RECORD.path,
      baseRev: 'b',
      baseText: 'Title\r\n',
      text: MINE,
      updatedAt: 1,
      conflictId: 'c1',
    };
    writeDraft(localStorage, draft);
    const stored = localStorage.getItem(draftKey('n1'));
    const discarded: unknown[] = [];
    renderWithQuery(
      <ConflictScreen
        api={
          {
            ...api({ theirs: null, deleted: true }),
            discardConflict: (id: string) => {
              discarded.push(id);
              return Promise.resolve({ kind: 'discarded' });
            },
            restoreConflict: () => Promise.resolve({ kind: 'resolved', rev: 'x', changed: true }),
            restorePath: () => Promise.resolve({ kind: 'resolved', rev: 'x', changed: true }),
          } as unknown as NotesApi
        }
        id="c1"
        now={() => new Date(2026, 11, 14, 12, 0)}
        onResolved={vi.fn()}
        onConflictAgain={vi.fn()}
        onKeepTheirs={vi.fn()}
        onSettled={vi.fn()}
      />,
    );
    await user.click(await screen.findByRole('button', { name: 'Accept deletion' }));
    const discard = screen.getByRole('button', { name: 'Discard mine' });
    expect(discard).toHaveProperty('disabled', false);
    try {
      setOnline(false);
      await waitFor(() => expect(discard).toHaveProperty('disabled', true));
      expect(screen.getByText(CONFLICT_OFFLINE)).toBeTruthy();
      fireEvent.click(discard);
      expect(discarded).toEqual([]);
      setOnline(true);
      await waitFor(() => expect(discard).toHaveProperty('disabled', false));
      expect(localStorage.getItem(draftKey('n1'))).toBe(stored);
      expect(discarded).toEqual([]);
    } finally {
      setOnline(true);
    }
  });

  it('a conflict that is gone shows an empty state with Retry', async () => {
    const getConflict = vi
      .fn()
      .mockRejectedValueOnce(new Error('404'))
      .mockResolvedValueOnce({
        id: 'gone',
        path: 'permanent/gone.org',
        createdAt: '2026-12-14T09:45:00.000Z',
        theirsSubject: '#desktop: UPDATE gone.org',
        theirsTime: new Date(2026, 11, 14, 9, 41).toISOString(),
        noteId: 'n1',
        title: 'Gone',
        base: 'Title\r\n',
        mine: 'Title\r\nmine\r\n',
        theirs: 'Title\r\ntheirs\r\n',
        theirsRev: 'theirs-rev',
      });
    renderWithQuery(
      <ConflictScreen
        api={{ getConflict } as unknown as NotesApi}
        id="gone"
        now={() => new Date()}
        onResolved={() => undefined}
        onConflictAgain={() => undefined}
        onKeepTheirs={() => undefined}
        onSettled={() => undefined}
      />,
    );
    expect(await screen.findByText('This conflict is no longer open.')).toBeTruthy();
    // Removing the focused Retry button when it resolves must not drop
    // focus to <body> (loading-feedback spec).
    const retryButton = screen.getByRole('button', { name: 'Retry' });
    retryButton.focus();
    await userEvent.click(retryButton);
    await waitFor(() => {
      expect(screen.queryByText('This conflict is no longer open.')).toBeNull();
    });
    expect(document.activeElement).not.toBe(document.body);
  });
});
