# Decision record

**Disposition: awaiting Mason. Proposal only; nothing is approved for build.**

Direction: queue first, because all 140 timed adds took over 2.2 s (`timings.md`).

An independent read-only review of the draft against the code found three gaps,
now fixed in the design: status flicker between sends, deleting a sent entry, and
lost refusal reasons.

## Open questions for Mason

| # | Question | Recommendation |
| --- | --- | --- |
| Q1 | May the server add a queued subtopic under its topic when the topic only gained text at its end (design 7)? Without it, a second quick "Add under" makes a duplicate top-level topic. This already happens offline today. | Yes |
| Q2 | For about 3 s after an add, should that day's pencils wait (design 6)? The other choice is to allow editing and sometimes hit the conflict screen. | Wait |
| Q3 | A refused add is fixed by editing it on its card (design 5), not by moving it back into the composer. | Edit on the card |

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

Change class: user-facing. UI work starts with the mockup gate (task 1.1).
