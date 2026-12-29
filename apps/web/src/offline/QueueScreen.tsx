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
import { useRef, useState } from 'react';
import { Button } from '../components/Button';
import { EmptyState } from '../components/EmptyState';
import { FocusSentinel, claimFocusSentinel } from '../loading/focusSentinel';
import { Placeholder, WaitStatus } from '../loading/Placeholder';
import { useWait } from '../loading/useWait';
import {
  cardCanClear,
  cardCanEdit,
  cardMarker,
  cardReason,
  entryState,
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

/**
 * The marker an item carries on Today and in the list (offline-queue
 * "Queue under an existing topic"; design decision 9, task 4.2): online,
 * this is `cardMarker` with the device's own connectivity; kept as a
 * thin wrapper so existing callers that only know about "queued" (not
 * online/offline) still get a sensible reading.
 */
export function queuedMarker(e: QueueEntry): string {
  return cardMarker(e, null, true);
}

/** `2026-12-14T09:30:05` as the device shows a local time. */
function capturedLabel(at: string): string {
  const [d = '', t = ''] = at.split('T');
  return `${d} ${t.slice(0, 5)}`;
}

export function QueueScreen({
  state,
  queue,
  online = true,
  onRetry,
  onOpenDay,
  onQueued,
}: {
  state: QueueState;
  queue: Pick<JournalQueue, 'remove'> & { editRefused?: JournalQueue['editRefused'] };
  /** The device's own connectivity (design decision 9's wording table, task 4.2). */
  online?: boolean;
  /** Retry now (pull and push, then the queue). */
  onRetry: () => Promise<void>;
  onOpenDay: (date: string) => void;
  /** An edit was saved and should be sent (task 4.2: a flush after every editRefused). */
  onQueued?: () => void;
}) {
  const [asking, setAsking] = useState<string | null>(null);
  const [editing, setEditing] = useState<string | null>(null);
  const [draft, setDraft] = useState('');
  const [message, setMessage] = useState<string | null>(null);
  const [retrying, setRetrying] = useState(false);
  // One shared sentinel for the whole list (review round 1, finding 3): a
  // row's own focused control can be the very thing that unmounts — Cancel,
  // Keep, the delete confirm's own button, or the Edit field after a
  // successful Save and send — so it is claimed from a sibling that always
  // survives, never from inside the row being swapped out.
  const listSentinel = useRef<HTMLSpanElement>(null);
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
    claimFocusSentinel(listSentinel);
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
  const startEdit = (e: QueueEntry) => {
    setMessage(null);
    setDraft(e.text);
    setEditing(e.id);
  };
  const saveEdit = async (id: string) => {
    if (draft.trim() === '' || !queue.editRefused) return;
    const res = await queue.editRefused(id, draft);
    if (res === 'updated') {
      claimFocusSentinel(listSentinel);
      setEditing(null);
      if (navigator.onLine) onQueued?.();
    } else {
      setMessage('This device could not keep the edit. It is still here; nothing was sent.');
    }
  };
  const copy = (e: QueueEntry) => {
    void navigator.clipboard?.writeText(e.text).catch(() => undefined);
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
      <FocusSentinel ref={listSentinel} />
      {n > 0 && (
        <ol
          aria-label="Queued journal text"
          className="m-0 list-none border-0 border-t border-solid border-border p-0"
        >
          {state.entries.map((e) => {
            const { heading, body } = splitEntry(e.text);
            const sending = state.sending === e.id;
            const reason = cardReason(e);
            const canEdit = cardCanEdit(e) && Boolean(queue.editRefused);
            const canClear = cardCanClear(e);
            const errorRow = entryState(e, state.sending) === 'refused';
            if (editing === e.id) {
              return (
                <li
                  key={e.id}
                  data-queue-item={e.id}
                  data-editing
                  className="flex flex-col gap-2 border-0 border-b border-solid border-border py-3"
                >
                  <div className="flex flex-wrap items-baseline justify-between gap-x-3">
                    <span className="type-ui text-accent">{journalTitle(e.date)}</span>
                    <span className="type-ui fs-13 text-status-queued">
                      {cardMarker(e, state.sending, online)}
                    </span>
                  </div>
                  {reason && <p className="type-ui m-0 text-status-error">{reason}</p>}
                  <textarea
                    autoFocus
                    aria-label={`Edit “${heading}”`}
                    value={draft}
                    onChange={(ev) => setDraft(ev.target.value)}
                    rows={Math.min(Math.max(draft.split('\n').length, 2), 8)}
                    className="touch-field w-full resize-none rounded-md border border-solid border-accent bg-raised px-3 py-2 font-reading fs-17 leading-[1.4] text-ink"
                  />
                  <div className="flex flex-wrap items-center justify-end gap-2">
                    <Button
                      variant="quiet"
                      onClick={() => {
                        claimFocusSentinel(listSentinel);
                        setEditing(null);
                      }}
                    >
                      Cancel
                    </Button>
                    <Button
                      variant="primary"
                      disabled={draft.trim() === ''}
                      onClick={() => void saveEdit(e.id)}
                    >
                      Save and send
                    </Button>
                  </div>
                </li>
              );
            }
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
                  <span
                    className={`type-ui fs-13 ${errorRow ? 'text-status-error' : 'text-status-queued'}`}
                  >
                    {sending && sendWait !== 'quiet'
                      ? 'Sending…'
                      : cardMarker(e, state.sending, online)}
                  </span>
                </div>
                <p className="type-body m-0 font-semibold text-ink">{heading}</p>
                {body.trim() !== '' && (
                  <p className="type-body m-0 whitespace-pre-wrap text-ink">{body}</p>
                )}
                <p className="type-ui m-0 fs-13 text-muted">
                  Captured {capturedLabel(e.capturedAt)}
                </p>
                {reason && (
                  <p
                    data-queue-failure={e.failure ? '' : undefined}
                    data-queue-refused={e.refused ? '' : undefined}
                    className="type-ui m-0 text-status-error"
                  >
                    {reason}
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
                      <Button
                        variant="quiet"
                        onClick={() => {
                          claimFocusSentinel(listSentinel);
                          setAsking(null);
                        }}
                      >
                        Keep
                      </Button>
                    </>
                  ) : canClear ? (
                    <>
                      {canEdit && (
                        <Button variant="quiet" className="-ml-4" onClick={() => startEdit(e)}>
                          Edit
                        </Button>
                      )}
                      <Button
                        variant="quiet"
                        className={canEdit ? '' : '-ml-4'}
                        onClick={() => copy(e)}
                      >
                        Copy
                      </Button>
                      <Button
                        variant="quiet"
                        className="text-status-error"
                        aria-label={`Delete “${heading}”`}
                        disabled={sending}
                        onClick={() => {
                          setMessage(null);
                          setAsking(e.id);
                        }}
                      >
                        Delete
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
