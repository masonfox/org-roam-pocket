# Decision record

**Disposition: approved for build. UI waits for Mason's "approve vN" (task 1.1).**

Direction: queue first, because all 140 timed adds took over 2.2 s (`timings.md`).

An independent read-only review of the draft against the code found three gaps,
now fixed in the design: status flicker between sends, deleting a sent entry, and
lost refusal reasons.

## Decisions by Mason (2026-12-28)

| # | Question | Decision |
| --- | --- | --- |
| Q1 | May the server add a queued subtopic under its topic when the topic only gained text at its end (design 7)? | Yes |
| Q2 | For about 3 s after an add, should that day's pencils wait (design 6)? | Yes, they wait |
| Q3 | Is a refused add fixed by editing it on its card (design 5)? | Yes |

## Design gate (2026-12-28)

Mason approved mockup v1, design A (buttons on the card), including that day's
task checkboxes waiting while an add is on its way (AC10). No merge approval.

## The checkbox risk (settled by the gate)

Completing a task on a day with a pending add can conflict (design, Risks). Dev
recommends that day's task checkboxes wait like the pencils.

Accepting the queue also means a send can still be pending after the composer
closes: closing the app at that moment delays the add until the next open.

## Acceptance criteria

- AC1: Quick Add and Add under free the composer within 0.5 s of the tap, whatever the server takes.
- AC2: An added entry is visible at all times from card to heading, never twice.
- AC3: A refused entry's text can be recovered and does not block later entries.
- AC4: A failure that may clear is retried without a lifecycle event, in order, never adding twice.
- AC5: Adding then editing the last section does not conflict.
- AC6: Online entries read as sending and offline entries as queued.
- AC7: With storage unavailable, the text is never lost and the direct path still works.
- AC8: Two subtopics added in a row under one topic stay under it.
- AC9: An open subtopic composer and waiting cards stay under their heading when earlier adds land.
- AC10: While a day has a pending add, completing or reopening a task in that day's journal waits; other tasks do not.

## Test plan

| AC | Verification |
| --- | --- |
| AC1 | e2e with a held POST: composer closed and card shown under 500 ms |
| AC2 | e2e MutationObserver over every frame: exactly one of card or heading, existing day and new day |
| AC3 | queue unit tests for 400/409; e2e Edit, Copy, Delete with a second entry behind |
| AC4 | queue unit tests with fake timers for each failure class; API idempotency test |
| AC5 | e2e: add a topic, edit the last section, save: no conflict |
| AC6 | component tests toggling online for card, queue screen and status |
| AC7 | component tests with a queue that refuses writes, with and without waiting entries |
| AC8 | API test and e2e: two subtopics from one rev |
| AC9 | component test: earlier add lands with composer open under a later topic |
| AC10 | component test: held add, task of that day waits with the still-saving sentence and writes nothing, a task elsewhere completes; the hold ends after the day is read |

Change class: user-facing. UI work starts with the mockup gate (task 1.1).

## Review notes (Multi Review round 1, fix round)

- The refusal toast fires on every refusal, same as before this change: the
  composer that produced it has always already closed under queue-first (the
  text moves to its card with the server's reason), so there is no "still
  open composer" case where the toast would be redundant with an inline
  message.
- Two queued subtopics whose original topic is gone (design decision 7's
  "second subtopic on a fallback topic" case) each get their own fallback
  topic rather than joining the first: unchanged by this fix round, and
  still the documented, intentional trade-off (never the wrong placement,
  review rounds 1-2, PF/QB), not a regression introduced here.
