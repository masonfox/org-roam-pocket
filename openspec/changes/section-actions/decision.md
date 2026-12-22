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
| AC7  | UI card: component tests for Today and the Note view; e2e at phone and desktop widths      |
| AC8  | UI card: component tests for toast, refusal and dialog; e2e delete and undo                |
| AC9  | UI card: component tests counting save calls; e2e                                          |
| AC10 | UI card: component tests for offline and key handling; manual, Mason, on an iPhone (sheet) |
