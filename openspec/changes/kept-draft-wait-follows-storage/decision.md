# kept-draft-wait-follows-storage (t_7d3f807d)

Base: `4d3373fe` (PR #150, on PR #146). Archive those two changes first.

## Reproduced on the base

`NoteScreen.draftGaps.test.tsx` on `4d3373fe`: the notice stayed after the draft was removed
(heading delete, section save), and a change kept on a heading node's view left "Delete note" and
"Move to…" enabled on the file's view, and the other way round.

## Decisions

- Storage says when drafts change (`onDraftsChanged`); screens read it again. No polling.
- When the wait ends the note is read again: a section save that was not pushed never updated
  the screen's copy, so it would show the old text.
- Another view's draft is found by its `file`, not by note ID. It holds back the note's actions
  only. Heading edits there merge on save as before.
- It needs its own notice, or the actions would be disabled with no way to find the draft. It
  reuses the existing notice line. "Open it" is left out when only the push is owed.

## Flaky "Open in Edit" (found in CI)

`NoteScreen.keptDraft.test.tsx` "saved from the note editor" failed once in CI, and also on the
base under load: the section field's "save is out" hold was cleared only by its unmount effect,
so a click just after the notice appeared was refused. The hold is now released in the update
that closes the field. Under load: 24 of 256 clicks refused before, 0 of 244 after.

## Known limit

A never-saved draft of a heading view whose heading was since removed elsewhere keeps the
file's actions waiting, and "Open it" cannot load it.

## Acceptance criteria

- AC1: The notice and the wait end when the draft is removed, without reopening the note.
- AC2: A draft another view of the file keeps makes the note's actions wait, both directions.
- AC3: A draft of another file, or one with nothing to lose, does not, and is not deleted.
- AC4: An open Move sheet closes when the wait begins.

## Test plan

| Criterion | Verification |
|---|---|
| AC1 | `NoteScreen.draftGaps.test.tsx` "the wait ends when the draft is removed from storage" |
| AC2 | `NoteScreen.draftGaps.test.tsx` "a draft another view of the file keeps" |
| AC3 | `NoteScreen.draftGaps.test.tsx` "a draft of another file, or one that changes nothing" |
| AC4 | `NoteScreen.draftGaps.test.tsx` "an open Move sheet closes when a draft is kept" |
