/** @vitest-environment jsdom */
/**
 * tasks.md 3.6: the conflict view and merge editor's own waits.
 * `useConflict` keeps `gcTime: 0`, no action shows before both versions
 * load, and both versions stay mounted (and visible) while the merge
 * editor's chunk is loading.
 */
import { act, cleanup, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, describe, expect, it, vi } from 'vitest';
import type { ConflictRecord, NotesApi, ResolveResult } from '../api/client';
import { renderWithQuery } from '../test-utils';
import { ConflictScreen } from './ConflictScreen';

afterEach(() => {
  cleanup();
  vi.useRealTimers();
  vi.doUnmock('./MergeEditor');
  vi.resetModules();
});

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
const api = (over: Partial<ConflictRecord> = {}): NotesApi =>
  ({
    getConflict: async () => ({ ...RECORD, ...over }),
    resolveNote: async (): Promise<ResolveResult> => ({
      kind: 'resolved',
      rev: 'new',
      changed: true,
    }),
  }) as unknown as NotesApi;

function open(a: NotesApi = api()) {
  renderWithQuery(
    <ConflictScreen
      api={a}
      id="c1"
      now={() => new Date(2026, 11, 14, 12, 0)}
      onResolved={vi.fn()}
      onConflictAgain={vi.fn()}
      onKeepTheirs={vi.fn()}
      onSettled={vi.fn()}
    />,
  );
}

describe('ConflictScreen waits (tasks.md 3.6)', () => {
  it('useConflict keeps gcTime: 0', async () => {
    // Source-level guard: a change here would be a real behaviour change
    // (previews must never apply to conflicts), not just a wording one.
    // import.meta.url under Vitest is not always a real file:// URL, so this
    // resolves relative to this test file via Vitest's own module graph.
    const mod = await import('./ConflictScreen.tsx?raw');
    const text = (mod as { default: string }).default;
    const m = /queryKey:\s*syncKeys\.conflict\(id\),\s*\n\s*gcTime:\s*(\d+)/.exec(text);
    expect(m?.[1]).toBe('0');
  });

  it('no action is offered before both versions have loaded', async () => {
    let resolve: (r: ConflictRecord) => void = () => undefined;
    const slow: NotesApi = {
      ...api(),
      getConflict: () => new Promise((r) => (resolve = r)),
    };
    open(slow);
    expect(screen.queryByRole('button', { name: 'Keep mine' })).toBeNull();
    expect(screen.queryByRole('button', { name: 'Merge by hand' })).toBeNull();
    await act(async () => {
      resolve(RECORD);
      await Promise.resolve();
    });
    await waitFor(() => expect(screen.getByRole('button', { name: 'Keep mine' })).toBeTruthy());
  });

  it('both versions stay visible while the merge editor loads, then it replaces them', async () => {
    const user = userEvent.setup();
    open();
    await screen.findByRole('heading', { level: 1 });
    await user.click(await screen.findByRole('button', { name: 'Merge by hand' }));
    // Still visible: the changed-section view with both sides (no code is
    // mocked slow here, but this asserts it was never unmounted up front).
    expect(document.querySelectorAll('[data-side]').length).toBeGreaterThan(0);
    await waitFor(() => {
      expect(screen.getByRole('region', { name: 'Merge by hand: Sample Idea' })).toBeTruthy();
    });
    // Once ready, the merge editor is what is shown (the hunk view is gone).
    expect(document.querySelectorAll('[data-hunk]').length).toBe(0);
  });

  it('a slow merge-editor chunk keeps both versions and the action dock shows a status, not buttons', async () => {
    let release: () => void = () => undefined;
    vi.doMock('./MergeEditor', async () => {
      await new Promise<void>((r) => (release = r));
      const real = await vi.importActual<typeof import('./MergeEditor')>('./MergeEditor');
      return real;
    });
    vi.resetModules();
    const { ConflictScreen: FreshConflictScreen } = await import('./ConflictScreen');
    const user = userEvent.setup();
    renderWithQuery(
      <FreshConflictScreen
        api={api()}
        id="c1"
        now={() => new Date(2026, 11, 14, 12, 0)}
        onResolved={vi.fn()}
        onConflictAgain={vi.fn()}
        onKeepTheirs={vi.fn()}
        onSettled={vi.fn()}
      />,
    );
    await screen.findByRole('heading', { level: 1 });
    await user.click(await screen.findByRole('button', { name: 'Merge by hand' }));
    expect(document.querySelectorAll('[data-side]').length).toBeGreaterThan(0);
    expect(screen.getByText('Opening merge editor…')).toBeTruthy();
    expect(screen.queryByRole('button', { name: 'Keep mine' })).toBeNull();
    await act(async () => {
      release();
      await Promise.resolve();
      await Promise.resolve();
    });
    await waitFor(() => {
      expect(screen.getByRole('region', { name: 'Merge by hand: Sample Idea' })).toBeTruthy();
    });
  });
});
