import { useState } from 'react';
import { isActionable, statusLabel, type SyncStatus, type SyncStatusKind } from './status';

const TEXT: Record<SyncStatusKind, string> = {
  saved: 'text-status-saved',
  saving: 'text-status-saving',
  queued: 'text-status-queued',
  conflict: 'text-status-conflict',
  'not-synced': 'text-status-error',
};

const DOT: Record<SyncStatusKind, string> = {
  saved: 'bg-status-saved',
  saving: 'bg-status-saving motion-safe:animate-pulse',
  queued: 'bg-status-queued',
  conflict: 'bg-status-conflict',
  'not-synced': 'bg-status-error',
};

interface StatusIndicatorProps {
  status: SyncStatus;
  /**
   * Opens the conflict view, the Not synced detail, or (batch 11) the queued
   * items for N queued; Saved and Saving are no buttons.
   */
  onOpen?: (status: SyncStatus) => void;
  className?: string;
}

/**
 * The sync status chip. Saved is a 6px dot and nothing more (its label is for
 * screen readers only); the other states show the dot and their label. Conflict
 * and Not synced are buttons when `onOpen` is given, with a 44px hit area; so
 * is N queued (batch 11), which opens the queued items.
 * This component is not a live region: `StatusAnnouncer` announces changes once.
 */
export function StatusIndicator({ status, onOpen, className = '' }: StatusIndicatorProps) {
  const label = statusLabel(status);
  const quiet = status.kind === 'saved';
  const content = (
    <>
      <span
        aria-hidden="true"
        className={`inline-block size-1.5 shrink-0 rounded-full ${DOT[status.kind]}`}
      />
      <span className={quiet ? 'sr-only' : 'type-ui whitespace-nowrap'}>{label}</span>
    </>
  );
  const base = `inline-flex min-h-11 items-center gap-2 ${TEXT[status.kind]} ${className}`;

  const queued = status.kind === 'queued';
  if (onOpen && (isActionable(status) || queued)) {
    return (
      <button
        type="button"
        data-status={status.kind}
        className={`${base} min-w-11 cursor-pointer justify-center rounded-full border-0 bg-transparent px-2`}
        onClick={() => onOpen(status)}
        aria-label={`Sync status: ${label}. ${queued ? 'Show queued items' : 'Show details'}`}
      >
        {content}
      </button>
    );
  }
  return (
    <span data-status={status.kind} className={`${base} px-2`} {...(quiet ? {} : { title: label })}>
      <span className="sr-only">Sync status: </span>
      {content}
    </span>
  );
}

/** What the assistive-technology announcement says for a status change. */
export function announcement(status: SyncStatus): string {
  switch (status.kind) {
    case 'conflict':
      return 'Sync status: Conflict. A note changed in two places; open the status to choose.';
    case 'not-synced':
      return 'Sync status: Not synced. Changes are kept but not pushed; open the status for details.';
    default:
      return statusLabel(status);
  }
}

/**
 * Announces status changes to assistive technology, once per change
 * (app-shell spec, "Status announced"; task 10.1): politely, except Conflict
 * and Not synced, which are announced assertively, once each time the status
 * becomes one of them. Render exactly one per screen. The first status is
 * not announced; only changes are. Each region is cleared when the other
 * speaks, so a later visit to the same state is announced again.
 */
export function StatusAnnouncer({ status }: { status: SyncStatus }) {
  const label = statusLabel(status);
  const [seen, setSeen] = useState(label);
  const [polite, setPolite] = useState('');
  const [assertive, setAssertive] = useState('');
  // Adjusted while rendering (not in an effect): once per change of label.
  if (seen !== label) {
    setSeen(label);
    if (isActionable(status)) {
      setPolite('');
      setAssertive(announcement(status));
    } else {
      setAssertive('');
      setPolite(announcement(status));
    }
  }
  return (
    <>
      <div role="status" aria-live="polite" aria-atomic="true" className="sr-only">
        {polite}
      </div>
      <div aria-live="assertive" aria-atomic="true" data-announcer="assertive" className="sr-only">
        {assertive}
      </div>
    </>
  );
}
