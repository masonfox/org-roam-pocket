/**
 * The Not synced detail (batch 10, task 10.3; sync-and-conflict "Error state
 * on a screen"): one plain sentence on what failed (the server's cause, from
 * its `CAUSE_MESSAGES`), the files not yet pushed, and Retry now. The status
 * stays until a push succeeds. Saves kept only on this device (they never
 * reached the server) are listed too, each with Open: the editor sends them
 * again on Save (C07: never retried silently). Batch 11: queued journal text
 * whose replay failed is listed with its reason ("Failed replay surfaces");
 * Retry now also replays the queue.
 */
import { journalTitle } from '@org-roam-pocket/org';
import { splitEntry, type QueueEntry } from '../offline/queue';
import type { Draft } from '../editor/drafts';
import type { SyncDetails, SyncOutcome } from '../api/client';
import { Button } from '../components/Button';
import { EmptyState } from '../components/EmptyState';
import { Placeholder, WaitStatus } from '../loading/Placeholder';
import { useWait } from '../loading/useWait';
import { useState } from 'react';

/** The detail's sentence when the server gave no cause (the device could not reach it). */
export const NOT_REACHED = 'This device could not reach the server. Your changes are kept here.';

export interface NotSyncedScreenProps {
  details: SyncDetails | null;
  /** The details query's own state (tasks.md 4.1): before the first answer only. */
  checking?: boolean;
  failed?: boolean;
  deviceDrafts: readonly Draft[];
  /** A note title for a file path or note id, when the index has it. */
  titleOf: (d: { file?: string; noteId?: string }) => string;
  onRetry: () => Promise<SyncOutcome | null>;
  syncing: boolean;
  onOpenNote: (noteId: string) => void;
  /** Queued entries whose last replay failed (batch 11). */
  queueFailed?: readonly QueueEntry[];
  onOpenQueue?: () => void;
}

/** One sentence for what failed. */
export function causeSentence(details: SyncDetails | null): string {
  if (!details) return NOT_REACHED;
  if (details.blocked) return details.blocked.message;
  if (!details.writes.enabled) return details.writes.message;
  return details.lastError?.message ?? 'The last push did not complete. Your changes are kept.';
}

export function NotSyncedScreen({
  details,
  checking = false,
  failed = false,
  deviceDrafts,
  titleOf,
  onRetry,
  syncing,
  onOpenNote,
  queueFailed = [],
  onOpenQueue,
}: NotSyncedScreenProps) {
  const [result, setResult] = useState<string | null>(null);
  // tasks.md 4.2: before the first details answer, this screen cannot yet
  // say why it is Not synced; "known" details (4.1) always win once they
  // exist, even after a later failed check.
  const wait = useWait(checking && !details, 'not-synced-check');
  if (!details && (checking || failed)) {
    return (
      <article aria-labelledby="not-synced-title" className="flex flex-col gap-4">
        <h1 id="not-synced-title" className="type-display m-0 text-ink">
          Not synced
        </h1>
        {failed ? (
          <>
            <p className="type-body m-0 text-ink">Could not check sync status.</p>
            <div>
              <Button variant="secondary" onClick={() => void onRetry()}>
                Retry
              </Button>
            </div>
          </>
        ) : (
          <>
            {wait !== 'quiet' && <Placeholder variant="rows" rows={2} />}
            <WaitStatus show={wait === 'status'} text="Checking sync status…" />
          </>
        )}
      </article>
    );
  }
  const files = [...new Set((details?.unpushedCommits ?? []).flatMap((c) => c.files))];
  const nothing =
    files.length === 0 &&
    deviceDrafts.length === 0 &&
    queueFailed.length === 0 &&
    (details?.unpushed ?? 0) === 0;
  if (nothing && details) {
    return (
      <EmptyState
        message="Everything is synced."
        {...(details.lastPushAt
          ? { detail: `Last push ${new Date(details.lastPushAt).toLocaleString()}.` }
          : {})}
      />
    );
  }
  return (
    <article aria-labelledby="not-synced-title" className="flex flex-col gap-4">
      <h1 id="not-synced-title" className="type-display m-0 text-ink">
        Not synced
      </h1>
      <p className="type-body m-0 text-ink">
        {queueFailed.length > 0 && files.length === 0 && deviceDrafts.length === 0
          ? (queueFailed[0]?.failure?.message ?? causeSentence(details))
          : causeSentence(details)}
      </p>
      {files.length > 0 && (
        <section>
          <h2 className="type-label m-0 mb-2 text-muted uppercase">
            Saved on the server, not pushed yet
          </h2>
          <ul className="m-0 list-none border-0 border-t border-solid border-border p-0">
            {files.map((f) => (
              <li
                key={f}
                className="flex min-h-11 flex-col justify-center border-0 border-b border-solid border-border py-1"
              >
                <span className="type-ui text-ink">{titleOf({ file: f })}</span>
                <span className="type-ui break-all text-muted">{f}</span>
              </li>
            ))}
          </ul>
        </section>
      )}
      {deviceDrafts.length > 0 && (
        <section>
          <h2 className="type-label m-0 mb-2 text-muted uppercase">
            Kept on this device, not sent yet
          </h2>
          <ul className="m-0 list-none border-0 border-t border-solid border-border p-0">
            {deviceDrafts.map((d) => (
              <li
                key={d.noteId}
                className="flex min-h-11 items-center justify-between gap-3 border-0 border-b border-solid border-border py-1"
              >
                <span className="min-w-0">
                  <span className="type-ui block text-ink">
                    {titleOf({ file: d.file, noteId: d.noteId })}
                  </span>
                  <span className="type-ui block break-all text-muted">{d.file}</span>
                </span>
                <Button variant="quiet" onClick={() => onOpenNote(d.noteId)}>
                  Open
                </Button>
              </li>
            ))}
          </ul>
          <p className="type-ui m-0 mt-2 text-muted">Open a note and tap Save to send it again.</p>
        </section>
      )}
      {queueFailed.length > 0 && (
        <section>
          <h2 className="type-label m-0 mb-2 text-muted uppercase">
            Queued on this device, not added yet
          </h2>
          <ul className="m-0 list-none border-0 border-t border-solid border-border p-0">
            {queueFailed.map((e) => (
              <li
                key={e.id}
                data-queue-failed={e.id}
                className="flex min-h-11 flex-col justify-center border-0 border-b border-solid border-border py-1"
              >
                <span className="type-ui text-ink">{splitEntry(e.text).heading}</span>
                <span className="type-ui text-muted">
                  {journalTitle(e.date)} · {e.failure?.message}
                </span>
              </li>
            ))}
          </ul>
          {onOpenQueue && (
            <Button variant="quiet" className="-ml-4" onClick={onOpenQueue}>
              Show queued items
            </Button>
          )}
        </section>
      )}
      <div className="flex flex-wrap items-center gap-3">
        <Button
          variant="primary"
          disabled={syncing}
          onClick={() =>
            void onRetry().then((res) => {
              if (!res) return;
              setResult(
                res.kind === 'synced'
                  ? 'Pushed.'
                  : res.kind === 'offline'
                    ? NOT_REACHED
                    : res.kind === 'conflict'
                      ? 'Pulled, but a note now has a conflict.'
                      : res.message,
              );
            })
          }
        >
          {syncing ? 'Retrying…' : 'Retry now'}
        </Button>
        {result && (
          <p role="status" className="type-ui m-0 text-muted">
            {result}
          </p>
        )}
      </div>
    </article>
  );
}
