/**
 * The sync status state machine (batch 10, task 10.1): one function from
 * everything that can be pending to the one status the app shows. Every
 * writer keeps reporting what it does through the status owner
 * (`status-owner.ts`: the editor's save flow, a create, a journal write, the
 * conflict view); that value is the `activity` here. The rest are standing
 * conditions that outlive any one screen: what the server holds (unpushed
 * commits, open conflicts), what this device holds (drafts kept as a
 * conflict or not yet synced), and the offline queue (batch 11).
 *
 * Priority, highest first (open item: Saving shows over Not synced while a
 * write that may clear it is out):
 *   Conflict > Saving > Not synced > N queued > Saved
 */
import {
  DRAFT_PREFIX,
  isHiddenDraft,
  KEPT_PREFIX,
  type Draft,
  type DraftStorage,
} from '../editor/drafts';
import type { SyncStatus } from './status';

export interface SyncInputs {
  /** The last writer's report (status owner): Saving, Saved, Not synced, Conflict. */
  activity: SyncStatus;
  /** Commits the server holds but has not pushed (`GET /api/sync`). */
  serverUnpushed: number;
  /** Open conflict records on the server. */
  serverConflicts: number;
  /** Drafts on this device kept as a conflict. */
  deviceConflicts: number;
  /** Drafts on this device whose save is owed (C07). */
  deviceNotSynced: number;
  /** Offline journal entries waiting on this device (batch 11's queue). */
  queued: number;
  /**
   * Queued entries whose last replay could not be written (batch 11,
   * offline-queue "Failed replay surfaces"): Not synced until written or deleted.
   */
  queueFailed: number;
  /** A queued entry is being sent right now (Saving). */
  queueSending: boolean;
}

export const NO_INPUTS: SyncInputs = {
  activity: { kind: 'saved' },
  serverUnpushed: 0,
  serverConflicts: 0,
  deviceConflicts: 0,
  deviceNotSynced: 0,
  queued: 0,
  queueFailed: 0,
  queueSending: false,
};

/** The one status shown everywhere, from every pending thing. */
export function deriveStatus(i: SyncInputs): SyncStatus {
  const a = i.activity.kind;
  if (a === 'conflict' || i.serverConflicts > 0 || i.deviceConflicts > 0) {
    return { kind: 'conflict' };
  }
  if (a === 'saving' || i.queueSending) return { kind: 'saving' };
  if (a === 'not-synced' || i.serverUnpushed > 0 || i.deviceNotSynced > 0 || i.queueFailed > 0) {
    return { kind: 'not-synced' };
  }
  const queued = Math.max(i.queued, i.activity.kind === 'queued' ? i.activity.count : 0);
  if (queued > 0) return { kind: 'queued', count: queued };
  return { kind: 'saved' };
}

/** What the offline queue (batch 11) reports into the status. */
export interface QueueReport {
  queued: number;
  queueFailed: number;
  queueSending: boolean;
}

export const NO_QUEUE: QueueReport = { queued: 0, queueFailed: 0, queueSending: false };

/**
 * Every draft kept on this device (`orp-draft:<noteId>`, and conflict drafts
 * set aside by Keep <other side>, `orp-kept:`, round 2 MA), unreadable ones
 * skipped.
 */
export function deviceDrafts(
  storage: (DraftStorage & Pick<Storage, 'key' | 'length'>) | null,
): Draft[] {
  if (!storage) return [];
  const out: Draft[] = [];
  try {
    for (let i = 0; i < storage.length; i++) {
      const key = storage.key(i);
      if (!key || !(key.startsWith(DRAFT_PREFIX) || key.startsWith(KEPT_PREFIX))) continue;
      try {
        const raw = storage.getItem(key) ?? 'null';
        const d = JSON.parse(raw) as Draft | null;
        if (d && d.v === 1 && typeof d.noteId === 'string' && typeof d.text === 'string') {
          // Hidden during Keep <other side>'s Undo (round 1, JG).
          if (!isHiddenDraft(d.noteId, raw)) out.push(d);
        }
      } catch {
        // An unreadable draft is left to the editor (it reports it on opening).
      }
    }
  } catch {
    return out;
  }
  return out;
}

/** Drafts kept as a conflict, and drafts whose save is owed. */
export function draftConditions(drafts: readonly Draft[]): {
  conflicts: Draft[];
  notSynced: Draft[];
} {
  return {
    conflicts: drafts.filter((d) => d.conflictId !== undefined),
    notSynced: drafts.filter(
      (d) => d.conflictId === undefined && (d.notSynced === true || d.unverified !== undefined),
    ),
  };
}

/** The route id of a device draft's conflict: its server record, or `note:<id>` for a local one. */
export function conflictRouteId(d: Draft): string {
  return d.conflictId && !d.conflictId.startsWith('local:') ? d.conflictId : `note:${d.noteId}`;
}
