# Single Move action (t_c1afca0e)

One `⋯` item, Move, replaces Move up and Move down (Mason, 2026-12-23). The headings on screen reorder with each step, and Done shows that it is saving. Main specs (`journal-today`, `read-view`) are updated directly in the same pull request.

Disposition: proceed. Class: user-facing.

## Acceptance criteria

- AC1: The `⋯` sheet shows Add under, Move, Delete, with exactly one Move item.
- AC2: Move enters move mode without moving anything.
- AC3: Each arrow tap reorders the heading and its subtree on screen, on Today and in the note view; the highlight stays on it and it stays in view.
- AC4: Done saves once on one tap and shows that it is saving; Cancel and a net-zero move write nothing.
- AC5: Move is disabled with a reason when the heading has no siblings, and offline.
- AC6: Alt+Up/Down, Enter and Escape work, with focus following the moved row.
- AC7: Identical heading lines move and highlight the right one.

## Test plan

| AC | Verification |
|---|---|
| AC1 | `e2e/section-actions-sheet.spec.ts`, `SectionActionsMenu.test.tsx` |
| AC2 | `e2e/section-move.spec.ts` "each arrow tap moves the heading and its subtree on screen" |
| AC3 | `e2e/section-move.spec.ts` on-screen order after each tap, and "stays in view on a short screen" |
| AC4 | `e2e/section-move.spec.ts` "one tap of Done saves once" (held save), "a step up and a step down write nothing", Cancel case |
| AC5 | `e2e/section-move.spec.ts` "no siblings", `TodayScreen.keyboard.test.tsx` "Move with no sibling to pass", `e2e/section-actions.spec.ts` (h) |
| AC6 | `e2e/section-move.spec.ts` "by keyboard", `TodayScreen.keyboard.test.tsx`, `NoteScreen.keyboard.test.tsx` |
| AC7 | `e2e/section-move.spec.ts` "two headings with one name", `packages/org/test/subtree-order.test.ts` |

## Decisions

- Done-twice root cause: the save had no visible feedback. One tap always saved; a lost tap was not reproduced.
- Offline, the note view keeps disabling `⋯` as a whole; its line now names moving and deleting.
- A failed Move leaving an unseen draft on Today predates this change and is tracked separately (t_fd1e9616).
