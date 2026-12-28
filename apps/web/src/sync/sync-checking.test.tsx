/** @vitest-environment jsdom */
/**
 * tasks.md 4.2: "Checking sync status..." and "Could not check sync
 * status." with Retry in Settings and the Not synced detail, for a fast,
 * slow and failed check; a failed check keeps known details (4.1 `known`).
 */
import { act, cleanup, screen } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import type { SyncDetails } from '../api/client';
import { installMatchMedia, renderWithQuery } from '../test-utils';
import { ThemeProvider } from '../theme/ThemeProvider';
import { SettingsScreen } from '../shell/screens/SettingsScreen';
import { NotSyncedScreen } from './NotSyncedScreen';

afterEach(() => {
  cleanup();
  vi.useRealTimers();
});

const DETAILS: SyncDetails = {
  lastPullAt: '2026-12-10T09:00:00.000Z',
  lastPushAt: '2026-12-10T09:00:00.000Z',
  head: 'abcdef0',
  remoteHead: 'abcdef0',
  unpushed: 0,
  unpushedCommits: [],
  lastError: null,
  writes: { enabled: true },
  blocked: null,
  conflicts: 0,
};

function showSettings(props: {
  checking?: boolean;
  failed?: boolean;
  details?: SyncDetails | null;
  onSyncNow?: () => Promise<null>;
}) {
  installMatchMedia(false);
  return renderWithQuery(
    <ThemeProvider>
      <SettingsScreen status={{ kind: 'saved' }} view="root" details={null} {...props} />
    </ThemeProvider>,
  );
}

describe('Settings: checking sync status (tasks.md 4.2)', () => {
  it('a fast check never shows "Checking..." (no minimum display time)', () => {
    showSettings({ checking: false, details: DETAILS });
    expect(screen.getByText(/^Last synced/u)).toBeTruthy();
    expect(screen.queryByText('Checking sync status…')).toBeNull();
  });

  it('a slow check: nothing, then "Checking sync status…"', () => {
    vi.useFakeTimers();
    showSettings({ checking: true, details: null });
    expect(screen.queryByText('Checking sync status…')).toBeNull();
    act(() => {
      vi.advanceTimersByTime(200);
    });
    expect(screen.getByText('Checking sync status…')).toBeTruthy();
  });

  it('a failed check (no details yet): "Could not check sync status." with Retry', () => {
    showSettings({
      checking: false,
      failed: true,
      details: null,
      onSyncNow: () => Promise.resolve(null),
    });
    expect(screen.getAllByText('Could not check sync status.').length).toBeGreaterThan(0);
    expect(screen.getAllByRole('button', { name: 'Retry' }).length).toBeGreaterThan(0);
  });

  it('a failed check keeps known details: "Last synced ..." stays, not the failure text', () => {
    showSettings({ checking: false, failed: true, details: DETAILS });
    expect(screen.getByText(/^Last synced/u)).toBeTruthy();
    expect(screen.queryByText('Could not check sync status.')).toBeNull();
  });
});

function showNotSynced(props: {
  checking?: boolean;
  failed?: boolean;
  details?: SyncDetails | null;
}) {
  return renderWithQuery(
    <NotSyncedScreen
      details={null}
      deviceDrafts={[]}
      titleOf={() => ''}
      onRetry={() => Promise.resolve(null)}
      syncing={false}
      onOpenNote={() => undefined}
      {...props}
    />,
  );
}

describe('Not synced detail: checking sync status (tasks.md 4.2)', () => {
  it('a slow check: nothing, then "Checking sync status…", a block placeholder', () => {
    vi.useFakeTimers();
    showNotSynced({ checking: true, details: null });
    expect(document.querySelector('[data-placeholder]')).toBeNull();
    act(() => {
      vi.advanceTimersByTime(200);
    });
    expect(document.querySelector('[data-placeholder="rows"]')).toBeTruthy();
    act(() => {
      vi.advanceTimersByTime(1800);
    });
    expect(screen.getByText('Checking sync status…')).toBeTruthy();
  });

  it('a failed check (no details yet): "Could not check sync status." with Retry', () => {
    showNotSynced({ checking: false, failed: true, details: null });
    expect(screen.getByText('Could not check sync status.')).toBeTruthy();
    expect(screen.getByRole('button', { name: 'Retry' })).toBeTruthy();
  });

  it('a failed check keeps known details: the usual Not synced content shows, not the failure text', () => {
    showNotSynced({
      checking: false,
      failed: true,
      details: {
        ...DETAILS,
        unpushed: 1,
        unpushedCommits: [
          { rev: 'a', subject: 's', time: '2026-12-10T09:00:00.000Z', files: ['x.org'] },
        ],
      },
    });
    expect(screen.getByText('Saved on the server, not pushed yet')).toBeTruthy();
    expect(screen.queryByText('Could not check sync status.')).toBeNull();
  });
});
