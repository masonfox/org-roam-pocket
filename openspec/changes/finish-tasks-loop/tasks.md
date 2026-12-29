## How to ship this

Stacked PRs, one per numbered group, in order. Groups 1 to 5 deliver reschedule and repeating tasks and need nothing from groups 6 to 9. Each write layer (1 to 3, and 6) merges before the UI that calls it. A build's DONE MEANS for any write slice is **0 mismatches** in task conformance, with every case named in its group present. Sizes are rough changed lines, tests and fixtures included.

| Slice | What | Size | Mockup first? |
| --- | --- | --- | --- |
| 1 | Oracle modes and completion safety fixes | M (~500) | no |
| 2 | Reschedule write layer | M (~500) | no |
| 3 | Repeat completion write layer | L (~800) | no |
| 4 | Repeat completion in the UI | S (~250) | no |
| 5 | Reschedule UI | M (~600) | **yes** |
| 6 | Add-task write layer | S (~200) | no |
| 7 | Add-task UI | M (~450) | **yes** |
| 8 | Archive filter and overdue badge | S (~300) | **yes** (badge) |
| 9 | Today block | M (~450) | **yes** |

The `ARCHIVE` requirement is met only when slice 8 lands (slice 1 adds the flag, nothing filters on it yet). Archive this change after the last slice.

Case names below are files under `fixtures/tasks/notes/<set>/`, invented content only, clock 2026-12-20 13:42.

## 1. Oracle modes and completion safety

- [ ] 1.1 Get Mason's answer to Open Question 1 and record it in `fixtures/tasks/README.md`; verify: the oracle settings in `sidecar.el` match it.
- [ ] 1.2 Add `faketime` to the sidecar image and a manifest-driven oracle entry point that runs `post-command-hook` and restores a final newline; verify: the existing `completion/` cases still give 0 mismatches, and a repeat probe shows the `State "DONE"` line.
- [ ] 1.3 Refuse completion for subtasks and `ORDERED` siblings; verify with `blocked/`: `open-child`, `open-grandchild`, `checkbox-keyword-child`, `ordered-second-sibling`, plus allowed `completion/`: `done-and-kill-children`, `noblocking`, `ordered-first-sibling`, `ancestor-ordered`, `list-checkbox-open`, `inactive-body-repeater`, `repeater-in-child`, `repeater-in-block`, `zero-repeater`, `loop-no-repeater` (existing).
- [ ] 1.4 Refuse completion for a repeater outside the planning line and for logging overrides; verify: unit tests for each scenario of `tasks` "Logging overrides refuse writes" and "Repeaters the app will not move", each failing on `main`.
- [ ] 1.5 Add the archived flag and refusal reasons to extraction and `GET /api/tasks`, and show the reason in the row (existing disabled style); verify: `note-index` scenarios as tests, `npm run conformance` 0 mismatches.

## 2. Reschedule write layer

- [ ] 2.1 Implement the planning-line edit (set, change, clear) as a pure function with the refusal reasons; verify: a unit test per scenario in `tasks` "Rescheduling a task", "Where a new date is written", "What a changed date keeps" and "Clearing a date".
- [ ] 2.2 Add `reschedule/` cases: `s-add-bare`, `d-add-drawer`, `s-add-level-2`, `s-add-no-final-newline`, `s-add-blank-before-old`, `s-change-alone`, `d-change-alone`, `s-add-to-d`, `d-add-to-s`, `s-change-first`, `s-change-second`, `d-change-first`, `d-change-second`, `d-change-three-spaces`, `s-repeater`, `d-repeater-warning`, `d-warning`, `d-double-dash-warning`, `s-delay`, `s-habit-range`, `s-time`, `s-time-range`, `s-date-range`, `s-stale-closed`, `d-add-stale-closed-only`, `s-indented`, `d-add-indented`, `s-tags`, `s-body-repeater`, `s-past-date`, `s-next-year`, `s-crlf`, `clear-only`, `clear-only-drawer`, `clear-only-no-final-newline`, `clear-first-of-two`, `clear-last-of-two`, `clear-three-spaces`, `clear-keeps-closed`, `clear-indented`, `clear-absent`, `clear-crlf`; verify: 0 mismatches.

## 3. Repeat completion write layer

- [ ] 3.1 Implement the repeat edit (date shift, keyword, `LAST_REPEAT`, log line) on calendar fields; verify: a unit test per scenario in `tasks` "Repeat completion moves the task on", "Repeat date arithmetic", "Repeat keeps and drops planning parts" and "Repeat record placement", and Undo restoring the exact bytes.
- [ ] 3.2 Add `repeat/` cases: `plus-overdue`, `catchup-overdue`, `restart-overdue`, `plus-future`, `catchup-future`, `restart-future`, `catchup-lands-today`, `catchup-time-passed`, `unit-day`, `unit-two-weeks`, `unit-three-days`, `unit-month`, `unit-year`, `month-end-plus`, `month-end-catchup`, `leap-year`, `time`, `time-range`, `date-range`, `warning`, `double-dash-warning`, `habit-range`, `both-repeat`, `sched-plain-removed`, `deadline-plain-kept`, `extra-spaces`, `stale-closed`, `from-loop`, `from-wait`, `from-idea`, `from-strt`, `from-proj`, `from-hold`, `repeat-to-state`, `drawer-with-id`, `drawer-not-under-planning`, `lowercase-last-repeat`, `irregular-tag-spacing`, `second-completion`, `body-list`, `blank-before-body`, `blank-before-heading`, `blank-at-eof`, `heading-follows`, `child-follows`, `table-body`, `logbook-present`, `other-drawer`, `level-2-priority-tags`, `indented-planning`, `indented-drawer`, `indented-planning-flush-body`, `body-indented-only`, `no-final-newline`, `crlf`; plus `blocked/repeat-open-child`; verify: 0 mismatches.
- [ ] 3.3 Add a generated sweep to the conformance run (`+`, `++`, `.+` × `d`, `w`, `m`, `y` over start dates including month ends and 29 February); verify: 0 mismatches, and the job's time stays inside `ci-pipeline` "Fast feedback".

## 4. Repeat completion in the UI

- [ ] 4.1 Make a repeating checkbox complete, move the row to its new group, and toast "Moved to <date>: <title>" with Undo; verify: component tests for the `tasks` scenarios "Repeating row moves", "Repeating task", "LOOP", offline and conflict; e2e on fixtures; a repeat completion is exactly one commit.
- [ ] 4.2 Update `docs/tasks.md` and README; verify: `npm run hygiene`.

## 5. Reschedule UI (mockup round with Mason first)

- [ ] 5.1 Mockup round: entry point on a row, date picker, quick picks, clear, the stop-repeating confirmation, disabled and offline states; verify: Mason's "approve vN" on the card.
- [ ] 5.2 Build it to the approved mockup, saving through the note save with Undo; verify: component and e2e tests for "Rescheduling a task" and "Undo for reschedule and repeat", a11y spec, captures beside each mockup frame.

## 6. Add-task write layer

- [ ] 6.1 Build the journal entry for a task (title checks, planning line) and send it through `POST /api/journal`; verify: unit and API tests for "Adding a task", including the new-file case.
- [ ] 6.2 Add `add/` cases: `undated`, `scheduled`, `deadline`, `into-new-day`, `after-body`, `after-subtree`, `file-without-final-newline`, `crlf`, `title-with-tags-priority`; the oracle applies `org-schedule` or `org-deadline` to the appended heading and the extraction dump must list it; verify: 0 mismatches.

## 7. Add-task UI (mockup round with Mason first)

- [ ] 7.1 Mockup round: entry on Tasks (phone and wide), the sheet, queued row; verify: "approve vN".
- [ ] 7.2 Build it, including the offline queue path; verify: `offline-queue` "A task added offline is queued" as e2e, replayed exactly once.

## 8. Archive filter and overdue badge (badge mockup first)

- [ ] 8.1 Leave archived tasks out of every list and count; verify: "Archived subtree" test and an extraction fixture with own, inherited and file-level `ARCHIVE`.
- [ ] 8.2 Mockup the badge (tab and sidebar, one and two digits, "99+"), then build it; verify: "Overdue badge" tests, accessible name, bundle-size spec with a new allowance file.

## 9. Today block (mockup round with Mason first)

- [ ] 9.1 Mockup round: placement against the day's topics and the composer, long list, empty, offline; verify: "approve vN".
- [ ] 9.2 Build it from the shared row; verify: `journal-today` "Tasks on Today" scenarios, existing Today e2e and screenshots updated.
- [ ] 9.3 Run `openspec validate --all --strict`, the full test suite and `npm run hygiene`; verify: all green.
