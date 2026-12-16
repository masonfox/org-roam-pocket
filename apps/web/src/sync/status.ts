/**
 * The one sync status vocabulary (sync-and-conflict spec, "One status
 * vocabulary"): Saved, Saving, N queued, Conflict, Not synced. Every place that
 * shows sync state uses these labels and the matching `--status-*` token.
 * The state machine that drives it arrives in batch 10 (task 10.1).
 */
export type SyncStatus =
  | { kind: 'saved' }
  | { kind: 'saving' }
  | { kind: 'queued'; count: number }
  | { kind: 'conflict' }
  | { kind: 'not-synced' };

export type SyncStatusKind = SyncStatus['kind'];

/**
 * A change to the shell's one status: a value, or a function of the current
 * one (so a writer can leave a status someone else set since alone).
 */
export type StatusUpdate = SyncStatus | ((current: SyncStatus) => SyncStatus);

export const SYNC_STATUS_KINDS: readonly SyncStatusKind[] = [
  'saved',
  'saving',
  'queued',
  'conflict',
  'not-synced',
];

export function statusLabel(status: SyncStatus): string {
  switch (status.kind) {
    case 'saved':
      return 'Saved';
    case 'saving':
      return 'Saving';
    case 'queued':
      return `${status.count} queued`;
    case 'conflict':
      return 'Conflict';
    case 'not-synced':
      return 'Not synced';
  }
}

/** Conflict opens the conflict view and Not synced opens the error detail. */
export function isActionable(status: SyncStatus): boolean {
  return status.kind === 'conflict' || status.kind === 'not-synced';
}
