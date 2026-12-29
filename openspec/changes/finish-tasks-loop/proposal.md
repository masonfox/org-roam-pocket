## Why

The Tasks tab can tick off a one-off task and nothing else. Rescheduling, finishing a repeating task and adding a task all still need Emacs, so the phone cannot run the task loop on its own. This change lifts the limits listed in `tasks`, "Limits of the first version", that matter for that loop.

Checking the writes against the pinned Org also found two places where today's completion does not do what Emacs does. They are fixed first:

- A task whose only repeater is in its body (not on the planning line) is marked `DONE` with a `CLOSED:` stamp. Org keeps it open and moves that body date on.
- A heading with open subtasks can be completed. With Doom's `org-enforce-todo-dependencies`, Emacs refuses.

## What Changes

- **Completion safety (fix).** Refuse what Emacs refuses or would do differently: open subtasks and `ORDERED` siblings, repeaters outside the planning line, per-file or per-heading logging overrides.
- **Reschedule.** Set, change or clear SCHEDULED and DEADLINE, writing the planning line as `org-schedule` and `org-deadline` do.
- **Repeating tasks.** Complete `+`, `++` and `.+` repeaters (days, weeks, months, years): shift the dates, keep the task open, set `LAST_REPEAT` and add the `State "DONE"` line, as `org-todo` does.
- **Add a task** from Tasks: `* TODO <title>` at the end of today's journal note, with an optional date.
- **Overdue badge** on the Tasks tab and sidebar entry.
- **Today block**: overdue and today's tasks on Today.
- **`ARCHIVE` tag**: archived headings leave every task list and count.
- A LOOP heading with no repeater completes to DONE, as in Emacs (today it is disabled).

Still deferred, one line each:

| v1 limit | In or deferred | Why |
| --- | --- | --- |
| Complete repeating tasks | **In** (hour repeaters deferred) | Core of the loop. Hour repeaters depend on time zone and time of day, and Org itself errors on one with no time. |
| Queue completions offline | Deferred | Assessed by the separate offline-edit design work (card "org-roam-pocket: assess offline edits to existing notes"). |
| Overdue count or badge | **In** | |
| Warning periods | Deferred | Would change what Agenda lists, not what is written. Writes keep them. |
| Time of day | Deferred | Display and ordering only. Writes keep it; no time editing yet. |
| Keyword other than DONE | Deferred | The note editor already toggles keywords; KILL or WAIT from a row needs its own design. |
| Add or reschedule tasks | **In** | |
| Agenda block on Today | **In** | |
| `ARCHIVE` tag | **In** | A badge and a Today block would otherwise count archived work. Emacs' agenda skips it. |

Departures from the proposed priority: the two completion fixes go first; `ARCHIVE` is in; hour repeaters are deferred; adding a task works offline because it is a journal append, which the app already queues.

## Needs a mockup round with Mason before build

No mockups are made here. These are new controls or surfaces, and their build tasks are gated on an approved mockup:

- the reschedule control: how a row opens it, the date picker, quick picks, clear;
- the add-task entry and its sheet;
- the Today block;
- the badge (tab and sidebar).

## Capabilities

### New Capabilities

None.

### Modified Capabilities

- `tasks`: completion rules, repeating completion, reschedule, add, badge, `ARCHIVE`, refusal reasons; the v1 limits list is replaced.
- `journal-today`: the Today block.
- `note-index`: the task list carries what the screen needs to refuse a write and to hide archived work.
- `offline-queue`: rescheduling and repeat completion need a connection; an added task queues like journal text.
- `ci-pipeline`: conformance cases for every new write, run with Org's real logging and a fixed clock.

## Impact

- `packages/org`: `tasks.ts` (eligibility, repeat shift, planning-line edits), extraction fields.
- `apps/web`: Tasks screen, new reschedule and add sheets, Today block, tab and sidebar badge.
- `apps/api`: no new write route. Reschedule and repeat completion are note saves; adding uses `POST /api/journal`; `GET /api/tasks` gains fields.
- `conformance` and `fixtures/tasks`: new cases; the oracle image gains `libfaketime`.
- No change to org or org-roam pins. No data migration. No version bump (release-time versioning).
