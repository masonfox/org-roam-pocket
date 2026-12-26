# note-actions-wait-for-kept-draft (t_4085fa2b)

Base: `82290a0b` (PR #146, `note-actions-wait-for-section-field`), on main `2a8079b7`.
Archive that change first: this delta renames and modifies its requirement.

## Decision

Delete note and the MOC links follow `moveWaitReason`, with the same sentence as "Move to…"
(decided on the card).

- Delete would orphan a kept draft.
- For the MOC links no text loss has been shown: with a field open they went through and Save
  still worked (t_25ee1d34). A link rewrites the file, so a kept draft then has to merge with
  it on its next save. They wait for one consistent rule for note actions while a draft is
  unsettled.

Consequences:

- The one sentence replaces #146's "before deleting" / "before linking" sentences, the open-field
  case included. It names moving on the Delete item and under "Add a note to this map".
- Delete and the links now also wait while a save is out or only the device's copy is shown.
  Before, choosing them said "This note is still saving".
- A change that committed but is not pushed keeps a draft, so the actions wait for the push.
- Confirming a delete checks the wait again: a draft kept while the dialog was open stops it.

## Heading Move and Delete

Reproduced in component tests on `82290a0b`: after a heading Delete or Move "Delete note" did not
open its dialog, and after Undo it held the revision from before the Delete (`r1`, server at
`r3`). `useSectionActions` updated the query cache but not the screen's verified copy. It now
tells the screen to read the note again after a save that committed.

Not changed (follow-up): the kept-draft notice is not looked at again when a background push
removes the draft, so the controls wait until the note is reopened or opened in Edit; and a
draft kept on a heading node's own view does not make the file's view wait.

## Acceptance criteria

- AC1: With a kept section draft (conflict, not synced) and no field open, Delete note and the
  MOC links wait with the same reason as "Move to…".
- AC2: The same for a draft kept by the note editor.
- AC3: The actions work again once the draft is saved or discarded; offline and open-field waits
  still work.
- AC4: Both hooks' new wait cases are tested and fail without the change.
- AC5: The read-view spec describes it.
- AC6: The heading-action staleness is reproduced and fixed.

## Test plan

| Criterion | Verification |
|---|---|
| AC1 | `NoteScreen.keptDraft.test.tsx` "wait on a kept section draft" |
| AC2 | `NoteScreen.keptDraft.test.tsx` "a draft the note editor keeps" |
| AC3 | `NoteScreen.keptDraft.test.tsx` "work again" tests; `NoteScreen.fieldWait.test.tsx`; offline tests in `NoteScreen.delete.test.tsx` |
| AC4 | `NoteScreen.keptDraft.test.tsx` run without the source change (8 fail) |
| AC5 | `openspec validate note-actions-wait-for-kept-draft` (one length warning: the Delete note requirement was already long); trial archive after #146 |
| AC6 | `NoteScreen.sectionWrite.test.tsx` |
