import { useState } from 'react';
import { isActionable, statusLabel, type SyncStatus, type SyncStatusKind } from './status';

const TEXT: Record<SyncStatusKind, string> = {
  saved: 'text-status-saved',
  saving: 'text-status-saving',
  queued: 'text-status-queued',
  conflict: 'text-status-conflict',
  'not-synced': 'text-status-error',
};

/**
 * Each state has its own glyph shape, so the state never rests on colour alone
 * (C17): Saved a filled 6px dot, Saving an open ring, N queued a hollow ring,
 * Conflict a diamond, Not synced a square. Drawn in `currentColor` (the
 * state's status token) on an 8px box.
 */
export const GLYPH: Record<SyncStatusKind, 'dot' | 'open-ring' | 'ring' | 'diamond' | 'square'> = {
  saved: 'dot',
  saving: 'open-ring',
  queued: 'ring',
  conflict: 'diamond',
  'not-synced': 'square',
};

function StatusGlyph({ kind }: { kind: SyncStatusKind }) {
  const glyph = GLYPH[kind];
  return (
    <svg
      aria-hidden="true"
      focusable="false"
      data-glyph={glyph}
      viewBox="0 0 8 8"
      className={`size-2 shrink-0 ${kind === 'saving' ? 'motion-safe:animate-pulse' : ''}`}
    >
      {glyph === 'dot' && <circle cx="4" cy="4" r="3" fill="currentColor" />}
      {glyph === 'open-ring' && (
        // Three quarters of a ring: open at the top right.
        <path
          d="M4 1a3 3 0 1 0 3 3"
          fill="none"
          stroke="currentColor"
          strokeWidth="1.5"
          strokeLinecap="round"
        />
      )}
      {glyph === 'ring' && (
        <circle cx="4" cy="4" r="3" fill="none" stroke="currentColor" strokeWidth="1.5" />
      )}
      {glyph === 'diamond' && <path d="M4 0.5 7.5 4 4 7.5 0.5 4Z" fill="currentColor" />}
      {glyph === 'square' && <rect x="1" y="1" width="6" height="6" fill="currentColor" />}
    </svg>
  );
}

interface StatusIndicatorProps {
  status: SyncStatus;
  /**
   * Opens the conflict view, the Not synced detail, or (batch 11) the queued
   * items for N queued; Saved and Saving are no buttons.
   */
  onOpen?: (status: SyncStatus) => void;
  className?: string;
  /**
   * Saved shown with this text beside its dot (the desktop sidebar's "All
   * changes saved", C37) instead of the bare dot; other states keep their labels.
   */
  savedLabel?: string;
}

/**
 * The sync status chip. Saved is a 6px dot and nothing more (its label is for
 * screen readers only) unless `savedLabel` names it; the other states show their glyph (GLYPH) and their label. Conflict
 * and Not synced are buttons when `onOpen` is given, with a 44px hit area; so
 * is N queued (batch 11), which opens the queued items.
 * This component is not a live region: `StatusAnnouncer` announces changes once.
 */
export function StatusIndicator({
  status,
  onOpen,
  className = '',
  savedLabel,
}: StatusIndicatorProps) {
  const saved = status.kind === 'saved';
  const label = saved && savedLabel ? savedLabel : statusLabel(status);
  const quiet = saved && !savedLabel;
  const content = (
    <>
      <StatusGlyph kind={status.kind} />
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
