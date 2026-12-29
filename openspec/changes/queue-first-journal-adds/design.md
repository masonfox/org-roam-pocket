# Design

Code references are to `origin/main` cbd43e05.

## Context

- `TodayScreen.submitTopic` / `submitUnder` call `useJournalWrite.send` when online
  with an empty queue, else `enqueue`. The shared `pending` flag holds every
  composer while a send is out.
- `JournalQueue.sendHead` deletes an entry as soon as the server answers
  `written`; `useQueueFlush` invalidates the index and notes after the whole flush.
- A flush stops at the first failure of any kind; nothing retries on a timer.
- Server: a queued subtopic whose topic changed since `baseRev` is three-way
  placed directly if the topic and its subtree are exactly as at `baseRev`, else
  three-way merged, and appended as a new topic when the merge cannot place it
  (`NotesRepo.journalLocked`).

## Goals / Non-Goals

**Goals:** composer free in well under 0.5 s; text never only in memory; no
duplicate or lost text; no new way to reach a conflict.

**Non-Goals:** faster git; queueing anything but journal adds; a new status state.

## Decisions

### 1. One path: store, close, send

Submit validates as now, calls `queue.add`, closes the composer and asks for a
flush. `useJournalWrite.send` is used only by the fallback in decision 2. The
entry id stays the `queueId`, so retries stay idempotent.

### 2. Fallback when the device cannot store

If `queue.add` throws, or there is no readable queue, and the device is online and
no entry waits, send with today's wait-for-server path (read-only field,
"Adding…"). If entries wait, keep the text in the composer with the reason: a
direct send would overtake them. Offline, keep the text, as now.

### 3. No flicker (card item 1)

A `written` or `already-applied` answer marks the entry `sent` (persisted) instead
of deleting it. The flush then reads the index if the day is new, reads the day's
note, and puts it in the Query cache. The entry is deleted only after that. The
screen hides a sent card in the same render that shows the new note; setting the
cache and deleting the entry in separate ticks would leave one frame with both or
neither, so this needs a frame-level test. A sent entry is never counted, never
resent, cannot be deleted (no Delete control, and `remove` refuses it as it does a
sending entry, from any tab), and is dropped on the next successful read of its day. The next entry's
send does not wait for the read.

For a new day the note is read into the cache before the index makes the day
exist, so the day never drops back to a loading line under the card.

### 4. Failures (card items 2 and 3)

| Answer | Class | Effect |
| --- | --- | --- |
| no answer, 500, 502, 503, 504, any other status (including an expired Access session) | may clear | flush stops, order kept, timer retry |
| 403 writes disabled | server-wide | flush stops, no timer |
| 400, 409 | refused | entry marked refused; flush goes on |

A 500 `not-created` also wrote nothing, but the cause is the server, not the
text, so it retries. Copy and Delete are offered on every failed entry, so one that
never clears can still be taken out of the way. The reason shown is the server's
own for every answer that carries one; today `journalMessage` replaces it for 403
and 500.

Timer: 5 s, 15 s, 60 s, then every 5 min, only while the page is visible and the
browser is online. Success or a lifecycle trigger resets it. A new add may also
trigger a try when the head may clear; it is a user action.

Only `refused` entries are editable, because only then is it certain nothing was
written. An entry with an uncertain outcome keeps its text unchanged: an edit
would be lost when the server answers "already applied" for its id.

Skipping a refused entry breaks captured order for that entry only. 409s about the
day's file refuse every entry of that day in turn, each with its reason.

### 5. Recovery (card item 2)

The refused card (and its row on the queue screen) offers **Edit** (the card's text
becomes a field; saving updates the same durable entry and sends it again),
**Copy**, and **Delete** (asks once, as now). Editing on the card, not moving the
text back to the composer, because composer drafts live only in memory and the
composer may already hold other text. A toast says an add was refused when the
composer has closed.

### 6. Editing right after an add (card item 4: confirmed)

Reproduced against the built server with a local remote:

| After an add, edit from the older rev | Result |
| --- | --- |
| add topic, edit the **last** section | **conflict**, edit not saved to the note |
| add topic, edit the first section | saved |
| add subtopic under a section, edit that section | saved |

So it is real but narrow. It cannot happen online today, because the pencils wait
while a send is out. Keep that: while a day has a queued entry that has not failed
(device online), or a sent entry not yet shown, that day's pencil, Move, Delete and
editor wait with the existing "still saving" sentence. Composers stay usable. The
hold must not register as a write in `pending-saves`, or the queue would block
itself. After a failure the hold ends; an entry under a topic edited meanwhile then
takes the existing fallback.

*Alternative:* allow editing and accept the conflict screen. Rejected: it is the
common "add, then fix a typo in the last topic" path.

### 7. Consecutive subtopics (found while testing)

Two queued subtopics for one topic, typed from the same rev: the first is added,
the second lands as a duplicate top-level topic. Reproduced; the shipped offline
queue does the same. Queue-first makes it routine, since Add under is free again
before the day is re-read.

Server rule: when the entry is queued (has a `fallback`), the topic is found by its
heading path, and the subtree at `baseRev` is a whole-line prefix of the subtree
now, append at the end of the current subtree. Any other change still takes the
fallback. This relaxes "never joined with a change at the same place" for
pure appends only, including Emacs appends: the result is the same as if the
subtopic had been typed after them.

Tests: another writer's topic added elsewhere, another writer's subtopic or body
line at the end of this topic, a second subtopic on a fallback topic, a drawer
added to a bare heading, and each case that must still fall back.

*Alternative:* the client re-bases later entries on the returned rev. Rejected: it
cannot tell its own append from another writer's, and does not fix a restart.

### 8. Cards and composers when headings shift

Cards are placed by ordinal and line, and an open composer is "stranded" (Discard
only) when its ordinal moves. An earlier add under an earlier topic moves every
later ordinal. Locate both by heading path (`relocateTopic`'s rule) against the text
they were opened on; a path that is not unique falls back to today's behaviour.

A new subtopic cannot be added under a heading that exists only as a card; it can
once the card has become a heading.

### 9. Wording (card item 5)

| State | Card and queue screen | Status |
| --- | --- | --- |
| online, waiting or sending | `sending` / `sending · under X` | Saving |
| sent, day not yet read | same | Saving |
| offline | `queued` / `queued · under X` | N queued |
| may-clear failure | `not sent yet` with the reason | Not synced |
| refused | `not added` with the reason | Not synced |

Saving is derived from the entries (online, not failed, waiting or sent), not from
the single `sending` id, which is empty for a moment between two sends and would
flash "N queued".

The status region announces politely once when an add is shown in the day; a
refusal is announced as an error. The composer closing moves focus where it does
today.

### 10. Loading continuity (card item 7, PR #162 head 492ba6cb)

No conflict in intent, and `git merge-tree` against cbd43e05 is clean today. It does
change the same files, so implement after it merges. Points to honour:

- It clears every day preview on any journal write, so returning to Today right
  after an add is a cold load. Cards come from the live queue and still show.
- The post-send read must start after the write settles, or preview eviction's
  generation check discards it. Test it.
- While a preview is being checked, Add under waits (its rule); Quick Add works.
- Its 200 ms rule applies to the queue screen's "Sending…". Today's card text
  changes state at once and needs no placeholder.

## Risks / Trade-offs

- [Entry stays unsent if the app is closed at once] → It is durable and goes on the
  next open. Before, the user was held until it was sent; now they can leave. The
  card and status say it has not been added yet.
- [iOS may evict storage] → `persist()` is already requested on the first entry.
- [Pencils wait about 3 s after an add] → Accepted over the conflict screen.
- [Timer retries a server that needs a person] → Backs off to 5 minutes.
- [More requests after refusals] → Refused entries are sent again only after Edit.

- [Completing a task on that day] → **Confirmed, narrow** (API probe, 2026-12-28).
  The completion reads the note, then saves against that rev. If an add lands in
  between, the save answers 409 `conflict` when the task's heading or planning line
  is the last line of the file (as Emacs can leave it). It saves cleanly when a
  blank line or body text follows, which is how the app writes topics. In the other
  order, a queued subtopic under a topic completed first is appended as a new
  top-level topic. Proposed: that day's task checkboxes wait like its pencils
  (decision 6). The same window exists today during a direct send. Mason approved
  the hold on 2026-12-28.

## Migration Plan

Queue entries gain optional `sent` and `refused` fields; existing entries read
unchanged. An older app meeting a `sent` entry would resend it and be told
"already applied". Rollback is a revert.

## Open Questions

See `decision.md`.
