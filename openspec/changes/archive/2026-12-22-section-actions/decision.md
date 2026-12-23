# Decision: section-actions

Classification: `user-facing` (the write layer alone, 0.12.0, is `internal`). Cards t_9c7feeb7 (write layer) and its stacked UI card.

## Approval

Mason approved the interaction design on 2026-12-22 ("This is perfect"). The approved mockup is `mockup.html` in this folder (interactive, invented data). Where the mockup and the spec deltas differ, the spec deltas state the rule.

## Verdicts

- **dev (author)**: `proceed`.
- **Independent review**: Multi Review lenses on the built diff (marker on the pull request).

## Assumptions (not settled by the approved design)

1. The confirm dialog also appears when nothing links to the node, and says "No other notes link here."
2. Done after a net move of zero places writes nothing.
3. Move and Delete are unavailable whenever the edit pencil is (another field open, a save out, a kept draft, the device's copy), not only offline.
4. The Undo toast lasts as long as the app's other Undo toasts.

## Acceptance criteria

Write layer (0.12.0):

- AC1: Delete removes exactly the subtree and every other byte is unchanged.
- AC2: Move reorders only among siblings, as Emacs does, and every other byte is unchanged.
- AC3: Blank lines travel with their subtree; a file without a final line break stays well formed.
- AC4: Preamble, file keywords and property drawers are handled; uneven levels find siblings by parent.
- AC5: Undo restores the exact bytes and refuses when the file changed.
- AC6: The node IDs inside a subtree are listed.

UI (0.12.1):

- AC7: Each heading has the pencil and `⋯`; the menu is a sheet on phones and a menu on desktop, on Today and in the Note view.
- AC8: Delete has Undo, and asks first for a subtree holding node IDs.
- AC9: Move mode saves once on Done and nothing on Cancel or leaving.
- AC10: Offline reasons and keyboard shortcuts work as specified.

## Test plan

| AC   | Verification                                                                               |
| ---- | ------------------------------------------------------------------------------------------ |
| AC1  | `packages/org/test/subtree.test.ts` delete tests; `subtree-golden.test.ts`                 |
| AC2  | `packages/org/test/subtree.test.ts` move tests; `subtree-golden.test.ts`                   |
| AC3  | `packages/org/test/subtree.test.ts` "blank lines" and "no final line break"                |
| AC4  | `packages/org/test/subtree.test.ts` preamble, drawer and uneven-level tests; golden cases  |
| AC5  | `packages/org/test/subtree.test.ts` undo tests                                             |
| AC6  | `packages/org/test/subtree.test.ts` node ID tests                                          |
| AC7  | `apps/web/src/journal/TodayScreen.keyboard.test.tsx`, `apps/web/src/read/NoteScreen.keyboard.test.tsx`, `apps/web/src/read/NoteScreen.sections.test.tsx` (component); `apps/web/e2e/section-actions.spec.ts` (i), `apps/web/e2e/note-sections.spec.ts` (axe/layout) |
| AC8  | `apps/web/src/journal/useSectionActions.test.tsx` (toast, refusal, dialog); `apps/web/e2e/section-actions.spec.ts` (e), (f), (g) |
| AC9  | `apps/web/src/journal/useSectionActions.test.tsx`, `apps/web/src/journal/TodayScreen.keyboard.test.tsx`, `apps/web/src/read/NoteScreen.keyboard.test.tsx` (save-call counts); `apps/web/e2e/section-actions.spec.ts` (b), (c) |
| AC10 | `apps/web/src/journal/TodayScreen.keyboard.test.tsx`, `apps/web/src/read/NoteScreen.keyboard.test.tsx` (offline and key handling); `apps/web/e2e/section-actions.spec.ts` (h), (i); manual, Mason, on an iPhone (sheet) |
