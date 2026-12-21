# Tasks tab screenshots (task 8.2, the approved mockup's states S01 to S14)

These are **harness captures, not device captures**: Playwright Chromium (headless) against the
built app served by `vite preview`, with `/api` proxied to the real API (`buildApp`, `NotesRepo`,
`ServedIndex`, an in-memory SQLite FTS5 store) over local bare remotes seeded from
`fixtures/read-view/`, `fixtures/journal-days/`, `fixtures/tasks-garden/` and
`fixtures/tasks-screens-extra/` (the main set), or `fixtures/tasks-empty/` (S04) or
`fixtures/tasks-nothing-due/` (S05). Regenerate with
`npm run screenshots` (script: `apps/web/scripts/screenshots-tasks.ts`).

- **320×568**, **390×844**, **820×1180** (all device scale 2, touch except 820), **1280×800**
  (scale 1).
- The device clock is fixed to Sun 20 Dec 2026, 09:30 (decisions-v3.md's own capture clock).
- S01 is captured at the viewport resized to the page's full content height ("full length" in
  the design); every other state is the plain viewport, S02 scrolled so its pinned group header
  shows mid-scroll.
- S07 is its own API instance with writes disabled; S09 (Undo) is its own instance where a real
  completion is made and then undone before the browser context closes, so no other state's data
  moves; S10's conflict is a real save request answered 409 once by `page.route` (as the
  `tasks-tab.spec.ts` e2e test does), with no second attempt made, so nothing is actually written.
- Animations are finished before each capture; reduced motion is on. The harness checks every
  visible control is at least 44×44 px. All content is invented sample text.

| File                                       | Task | Width  | Theme      | Shows                                                                                                                                                         |
| ------------------------------------------ | ---- | ------ | ---------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `S01-happy-390-light.png`                  | 8.2  | 390px  | light      | Agenda happy path: switch, chips with view counts, Overdue/Today/Next 7 days groups, two-line rows, the Backlog foot link                                     |
| `S01-happy-390-dark.png`                   | 8.2  | 390px  | dark       | Agenda happy path: switch, chips with view counts, Overdue/Today/Next 7 days groups, two-line rows, the Backlog foot link                                     |
| `S01-happy-320-light.png`                  | 8.2  | 320px  | light      | Agenda happy path: switch, chips with view counts, Overdue/Today/Next 7 days groups, two-line rows, the Backlog foot link                                     |
| `S01-happy-320-dark.png`                   | 8.2  | 320px  | dark       | Agenda happy path: switch, chips with view counts, Overdue/Today/Next 7 days groups, two-line rows, the Backlog foot link                                     |
| `S01-happy-1280-light.png`                 | 8.2  | 1280px | light      | Agenda happy path: switch, chips with view counts, Overdue/Today/Next 7 days groups, two-line rows, the Backlog foot link                                     |
| `S01-happy-1280-dark.png`                  | 8.2  | 1280px | dark       | Agenda happy path: switch, chips with view counts, Overdue/Today/Next 7 days groups, two-line rows, the Backlog foot link                                     |
| `S01-happy-820-light.png`                  | 8.2  | 820px  | light      | Agenda happy path: switch, chips with view counts, Overdue/Today/Next 7 days groups, two-line rows, the Backlog foot link                                     |
| `S01-happy-820-dark.png`                   | 8.2  | 820px  | dark       | Agenda happy path: switch, chips with view counts, Overdue/Today/Next 7 days groups, two-line rows, the Backlog foot link                                     |
| `S01-happy-390-light-viewport.png`         | 8.2  | 390px  | light      | Agenda happy path, the plain 390x844 viewport (not full-length): the design's own framing, to count whole rows on the first screen                            |
| `S01-happy-390-dark-viewport.png`          | 8.2  | 390px  | dark       | Agenda happy path, the plain 390x844 viewport (not full-length): the design's own framing, to count whole rows on the first screen                            |
| `S01-happy-390-sepia.png`                  | 8.2  | 390px  | sepia      | Agenda happy path in Sepia and the Modus generated theme (390 only)                                                                                           |
| `S01-happy-390-modus-dark.png`             | 8.2  | 390px  | modus-dark | Agenda happy path in Sepia and the Modus generated theme (390 only)                                                                                           |
| `S02-pinned-scrolled-390-light.png`        | 8.2  | 390px  | light      | Agenda long list: Overdue over the 5-row cap, its header pinned under the eyebrow/desktop header while scrolled                                               |
| `S02-pinned-scrolled-390-dark.png`         | 8.2  | 390px  | dark       | Agenda long list: Overdue over the 5-row cap, its header pinned under the eyebrow/desktop header while scrolled                                               |
| `S02-pinned-scrolled-1280-light.png`       | 8.2  | 1280px | light      | Agenda long list: Overdue over the 5-row cap, its header pinned under the eyebrow/desktop header while scrolled                                               |
| `S02-pinned-scrolled-1280-dark.png`        | 8.2  | 1280px | dark       | Agenda long list: Overdue over the 5-row cap, its header pinned under the eyebrow/desktop header while scrolled                                               |
| `S03-backlog-note-expanded-390-light.png`  | 8.2  | 390px  | light      | Backlog, "Polytunnel maintenance notes" expanded: its nested task shows the heading path "Structure › Doors" as line 2, not the note name                     |
| `S03-backlog-note-expanded-390-dark.png`   | 8.2  | 390px  | dark       | Backlog, "Polytunnel maintenance notes" expanded: its nested task shows the heading path "Structure › Doors" as line 2, not the note name                     |
| `S03-backlog-note-expanded-1280-light.png` | 8.2  | 1280px | light      | Backlog, "Polytunnel maintenance notes" expanded: its nested task shows the heading path "Structure › Doors" as line 2, not the note name                     |
| `S03-backlog-note-expanded-1280-dark.png`  | 8.2  | 1280px | dark       | Backlog, "Polytunnel maintenance notes" expanded: its nested task shows the heading path "Structure › Doors" as line 2, not the note name                     |
| `S06-offline-390-light.png`                | 8.2  | 390px  | light      | Offline: "Offline. From cache, updated …", checkboxes disabled                                                                                                |
| `S06-offline-390-dark.png`                 | 8.2  | 390px  | dark       | Offline: "Offline. From cache, updated …", checkboxes disabled                                                                                                |
| `S07-read-only-390-light.png`              | 8.2  | 390px  | light      | Read-only (blocked checkout): the checkbox disabled with the server's own "Saving is paused…" sentence                                                        |
| `S07-read-only-390-dark.png`               | 8.2  | 390px  | dark       | Read-only (blocked checkout): the checkbox disabled with the server's own "Saving is paused…" sentence                                                        |
| `S08-repeating-390-light.png`              | 8.2  | 390px  | light      | A real repeater ("Turn the compost tumbler"): disabled checkbox, "repeats +1w", "Repeating task. Complete it in Emacs." on tap                                |
| `S08-repeating-390-dark.png`               | 8.2  | 390px  | dark       | A real repeater ("Turn the compost tumbler"): disabled checkbox, "repeats +1w", "Repeating task. Complete it in Emacs." on tap                                |
| `S10-sync-conflict-390-light.png`          | 8.2  | 390px  | light      | A completion the server refused with a conflict, as the FIRST row in Overdue: "Not completed: this note changed on another device." with Review and Try again |
| `S10-sync-conflict-390-dark.png`           | 8.2  | 390px  | dark       | A completion the server refused with a conflict, as the FIRST row in Overdue: "Not completed: this note changed on another device." with Review and Try again |
| `S11-tag-sheet-390-light.png`              | 8.2  | 390px  | light      | The tag sheet open: every tag present in the current view with its count                                                                                      |
| `S11-tag-sheet-390-dark.png`               | 8.2  | 390px  | dark       | The tag sheet open: every tag present in the current view with its count                                                                                      |
| `S12-no-matches-390-light.png`             | 8.2  | 390px  | light      | No tasks match these filters (LOOP keyword + "mulch" tag, which only a TODO carries): "No tasks match these filters", "Clear filters"                         |
| `S12-no-matches-390-dark.png`              | 8.2  | 390px  | dark       | No tasks match these filters (LOOP keyword + "mulch" tag, which only a TODO carries): "No tasks match these filters", "Clear filters"                         |
| `S14-backlog-collapsed-390-light.png`      | 8.2  | 390px  | light      | Backlog collapsed: Later (dated more than 7 days out) and Unscheduled grouped by source note, nothing expanded                                                |
| `S14-backlog-collapsed-390-dark.png`       | 8.2  | 390px  | dark       | Backlog collapsed: Later (dated more than 7 days out) and Unscheduled grouped by source note, nothing expanded                                                |
| `S14-backlog-collapsed-1280-light.png`     | 8.2  | 1280px | light      | Backlog collapsed: Later (dated more than 7 days out) and Unscheduled grouped by source note, nothing expanded                                                |
| `S14-backlog-collapsed-1280-dark.png`      | 8.2  | 1280px | dark       | Backlog collapsed: Later (dated more than 7 days out) and Unscheduled grouped by source note, nothing expanded                                                |
| `S13-find-recent-390-light.png`            | 8.2  | 390px  | light      | Find's default list: Recent, with the sidebar's own Recent list visible at 1280                                                                               |
| `S13-find-recent-390-dark.png`             | 8.2  | 390px  | dark       | Find's default list: Recent, with the sidebar's own Recent list visible at 1280                                                                               |
| `S13-find-recent-1280-light.png`           | 8.2  | 1280px | light      | Find's default list: Recent, with the sidebar's own Recent list visible at 1280                                                                               |
| `S13-find-recent-1280-dark.png`            | 8.2  | 1280px | dark       | Find's default list: Recent, with the sidebar's own Recent list visible at 1280                                                                               |
| `S09-undo-toast-390-light.png`             | 8.2  | 390px  | light      | The Undo toast right after completing a task: "Marked DONE: <title>" with Undo, the row struck through                                                        |
| `S09-undo-toast-390-dark.png`              | 8.2  | 390px  | dark       | The Undo toast right after completing a task: "Marked DONE: <title>" with Undo, the row struck through                                                        |
| `S04-zero-tasks-390-light.png`             | 8.2  | 390px  | light      | Brand-new user: no tasks anywhere, no switch and no chips, just the EmptyState                                                                                |
| `S04-zero-tasks-390-dark.png`              | 8.2  | 390px  | dark       | Brand-new user: no tasks anywhere, no switch and no chips, just the EmptyState                                                                                |
| `S04-zero-tasks-1280-light.png`            | 8.2  | 1280px | light      | Brand-new user: no tasks anywhere, no switch and no chips, just the EmptyState                                                                                |
| `S04-zero-tasks-1280-dark.png`             | 8.2  | 1280px | dark       | Brand-new user: no tasks anywhere, no switch and no chips, just the EmptyState                                                                                |
| `S05-agenda-empty-390-light.png`           | 8.2  | 390px  | light      | Agenda empty, Backlog holds all 8: "Nothing due" with the Backlog count and "Open Backlog"                                                                    |
| `S05-agenda-empty-390-dark.png`            | 8.2  | 390px  | dark       | Agenda empty, Backlog holds all 8: "Nothing due" with the Backlog count and "Open Backlog"                                                                    |
| `S05-agenda-empty-1280-light.png`          | 8.2  | 1280px | light      | Agenda empty, Backlog holds all 8: "Nothing due" with the Backlog count and "Open Backlog"                                                                    |
| `S05-agenda-empty-1280-dark.png`           | 8.2  | 1280px | dark       | Agenda empty, Backlog holds all 8: "Nothing due" with the Backlog count and "Open Backlog"                                                                    |
