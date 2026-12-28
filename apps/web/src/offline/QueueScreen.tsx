/**
 * Batch 11, task 11.4 (offline-queue "Queue durability and visibility",
 * "Delete a queued item"): the journal text queued on this device
 * (`#/queue`, from the N queued status, Settings and the Not synced detail).
 * Each pending item shows its day, where it goes, its text, and why its last
 * replay failed, if it did. Delete asks once ("Delete" then "Delete this
 * text"), never while the item is being sent (QUEUE_SENDING), and the count
 * goes down.
 */
import { journalTitle } from '@org-roam-pocket/org';
import { useState } from 'react';
import { Button } from '../components/Button';
import { EmptyState } from '../components/EmptyState';
import { Placeholder, WaitStatus } from '../loading/Placeholder';
import { useWait } from '../loading/useWait';
import {
  QUEUE_DELETE_FAILED,
  QUEUE_SENDING,
  QUEUE_SENT_LOCKED,
  splitEntry,
  type JournalQueue,
  type QueueEntry,
  type QueueState,
} from './queue';

export const QUEUE_EMPTY = 'Nothing is queued on this device.';
export const QUEUE_INTRO =
  'New journal text waiting for a connection. It is added in this order when the app is online.';

/** The marker an item carries on Today and in the list (offline-queue "Queue under an existing topic"). */
export function queuedMarker(e: QueueEntry): string {
  return e.under ? `queued · under ${e.under.name}` : 'queued';
}

/** `2026-12-14T09:30:05` as the device shows a local time. */
function capturedLabel(at: string): string {
  const [d = '', t = ''] = at.split('T');
  return `${d} ${t.slice(0, 5)}`;
}

export function QueueScreen({
  state,
  queue,
  onRetry,
  onOpenDay,
}: {
  state: QueueState;
  queue: Pick<JournalQueue, 'remove'>;
  /** Retry now (pull and push, then the queue). */
  onRetry: () => Promise<void>;
  onOpenDay: (date: string) => void;
}) {
  const [asking, setAsking] = useState<string | null>(null);
  const [message, setMessage] = useState<string | null>(null);
  const [retrying, setRetrying] = useState(false);
  // tasks.md 3.5: one wait clock for the read (this screen's own load) and
  // one for whichever entry is sending (never more than one at a time).
  const loadWait = useWait(!state.loadError && !state.loaded, 'queue-read');
  const sendWait = useWait(state.sending !== null, state.sending ?? 'queue-none');
  const title = (
    <h1 id="queue-title" className="type-display m-0 text-ink">
      Queued on this device
    </h1>
  );
  if (state.loadError || !state.loaded) {
    return (
      <article aria-labelledby="queue-title" className="flex flex-col gap-4">
        {title}
        {state.loadError ? (
          <EmptyState message={state.loadError} />
        ) : (
          <>
            {loadWait !== 'quiet' && <Placeholder variant="rows" />}
            <WaitStatus show={loadWait === 'status'} text="Loading…" />
          </>
        )}
      </article>
    );
  }
  // Not yet shown (task 3.1): never counted, never a row with Delete.
  const n = state.entries.filter((e) => !e.sent).length;
  const failed = state.entries.some((e) => e.failure || e.refused);
  const remove = async (id: string) => {
    const res = await queue.remove(id);
    setAsking(null);
    setMessage(
      res === 'removed'
        ? 'Deleted. It will not be added to the journal.'
        : res === 'sending'
          ? QUEUE_SENDING
          : res === 'sent'
            ? QUEUE_SENT_LOCKED
            : res === 'failed'
              ? QUEUE_DELETE_FAILED
              : null,
    );
  };
  return (
    <article aria-labelledby="queue-title" className="flex flex-col gap-4">
      {title}
      <p className="type-ui m-0 text-muted" data-queue-count={n}>
        {n === 0 ? QUEUE_EMPTY : `${n} queued. ${QUEUE_INTRO}`}
      </p>
      {message && (
        <p role="status" className="type-ui m-0 text-ink">
          {message}
        </p>
      )}
      {n > 0 && (
        <ol
          aria-label="Queued journal text"
          className="m-0 list-none border-0 border-t border-solid border-border p-0"
        >
          {state.entries.map((e) => {
            const { heading, body } = splitEntry(e.text);
            const sending = state.sending === e.id;
            return (
              <li
                key={e.id}
                data-queue-item={e.id}
                className="flex flex-col gap-1 border-0 border-b border-solid border-border py-3"
              >
                <div className="flex flex-wrap items-baseline justify-between gap-x-3">
                  <button
                    type="button"
                    onClick={() => onOpenDay(e.date)}
                    className="type-ui min-h-11 cursor-pointer border-0 bg-transparent p-0 text-left text-accent"
                  >
                    {journalTitle(e.date)}
                  </button>
                  <span className="type-ui fs-13 text-status-queued">
                    {sending && sendWait !== 'quiet' ? 'Sending…' : queuedMarker(e)}
                  </span>
                </div>
                <p className="type-body m-0 font-semibold text-ink">{heading}</p>
                {body.trim() !== '' && (
                  <p className="type-body m-0 whitespace-pre-wrap text-ink">{body}</p>
                )}
                <p className="type-ui m-0 fs-13 text-muted">
                  Captured {capturedLabel(e.capturedAt)}
                </p>
                {e.failure && (
                  <p data-queue-failure className="type-ui m-0 text-status-error">
                    Not added: {e.failure.message}
                  </p>
                )}
                {e.refused && (
                  <p data-queue-refused className="type-ui m-0 text-status-error">
                    Not added: {e.refused.message}
                  </p>
                )}
                <div className="flex flex-wrap items-center gap-2">
                  {e.sent ? null : asking === e.id ? (
                    <>
                      <span className="type-ui text-ink">
                        Delete this text? It cannot be undone.
                      </span>
                      <Button variant="danger" onClick={() => void remove(e.id)}>
                        Delete this text
                      </Button>
                      <Button variant="quiet" onClick={() => setAsking(null)}>
                        Keep
                      </Button>
                    </>
                  ) : (
                    <Button
                      variant="quiet"
                      className="-ml-4"
                      aria-label={`Delete “${heading}”`}
                      disabled={sending}
                      onClick={() => {
                        setMessage(null);
                        setAsking(e.id);
                      }}
                    >
                      Delete
                    </Button>
                  )}
                </div>
              </li>
            );
          })}
        </ol>
      )}
      {failed && (
        <div className="flex flex-wrap items-center gap-3">
          <Button
            variant="primary"
            disabled={retrying || state.sending !== null}
            onClick={() => {
              setRetrying(true);
              void onRetry().finally(() => setRetrying(false));
            }}
          >
            {retrying ? 'Retrying…' : 'Retry now'}
          </Button>
        </div>
      )}
    </article>
  );
}
