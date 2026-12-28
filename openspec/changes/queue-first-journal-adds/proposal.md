# Proposal: queue-first journal adds

Status: **proposal for Mason's review. Not approved for build.**

## Why

An online journal add keeps the composer read-only on "Adding…" for a median
2.6 s (90th percentile 3.1 s, worst 5.8 s, 140 samples; see `timings.md`). Every
sample was over 2.2 s, far above the 0.5 s line under which a smaller fix would
have done. About 2 s of it is one `git fetch` and one `git push` to GitHub.
Reusing the SSH connection would save about 0.8 s and still leave about 1.8 s.

## Direction

**Queue first.** Every Quick Add and Add under is stored in the device queue, the
composer closes, the entry shows in the day as a card, and it is sent in the
background. There is no in-memory-only optimistic state.

The smaller fix (close sooner, skip the re-read) is rejected: skipping both
re-reads saves about 0.04 to 0.34 s of 2.6 s.

## What Changes

- Both composers close as soon as the entry is stored on the device.
- A sent entry's card stays until the day shows the entry, so nothing flickers.
- Online, a waiting card reads "sending" and the status reads Saving, not queued.
- A refused entry (400 or 409) stays on its card with the reason, offers Edit,
  Copy and Delete, and no longer blocks the entries behind it.
- Failures that may clear retry on a timer.
- Editing, moving and deleting on a day wait until its pending adds are shown.
- An open subtopic composer stays on its heading when an earlier add lands.
- **Server change:** a queued subtopic is added under its topic when the topic only
  gained text at its end since the subtopic was typed. Today the second of two
  such subtopics becomes a duplicate top-level topic, also in the shipped offline
  queue.
- When the device cannot store the text, the composer waits for the server as now.

Out of scope: making the server faster (SSH connection reuse, fewer git calls),
Background Sync, queueing edits, moves, deletes or note creation.

## Capabilities

### New Capabilities

None.

### Modified Capabilities

- `offline-queue`: every add is queued first; sent-entry, wording, retry, refusal,
  recovery, edit-wait and consecutive-subtopic behaviour.
- `journal-today`: composers close once the add is stored; an open subtopic
  composer follows its heading.
- `sync-and-conflict`: adds waiting to send while online show Saving.

## Impact

- `apps/web/src`: `journal/TodayScreen.tsx`, `journal/useJournalWrite.ts`,
  `offline/queue.ts`, `offline/useQueue.ts`, `offline/QueueScreen.tsx`,
  `shell/AppFrame.tsx`, `sync/model.ts`.
- `apps/api/src/git/repo.ts`: the queued-subtopic placement rule only. No route or
  request shape change.
- IndexedDB queue entries gain optional fields; old entries still read.
- **Depends on PR #162 (loading continuity, t_8717d38c).** Build after it merges.
