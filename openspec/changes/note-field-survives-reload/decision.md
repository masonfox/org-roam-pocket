# note-field-survives-reload (t_e4f43faf)

Found while building full screen (t_dd075146). Base: `2df8f608` (main).

## Cause

The open field is rendered inside the note's body, at a place derived from the latest note
text: each section is keyed by its heading's offset, and a heading whose line changed is not
found, so the field moves to a fallback slot. Either one makes React mount a new field, with
the text it first opened with and a new save flow. Any reload of the note does it: the one
that follows a conflicting Save, a pull, or the offline queue's replay. Today's view did
not show it because it does not re-read the day on a pull; a queue replay does.

## What could be lost before the fix

- Right after the reset the typed text is still in the device draft.
- A second Save without typing only closes the field. Nothing is sent; Emacs's change stays.
- Typing in the reset field replaced the draft with the old text plus the new typing. After a
  conflicting Save the server's conflict record still holds the first text. After a pull
  there is no record: the text was gone.
- Cancel in the reset field deleted the draft (same split: record after a conflict, gone
  after a pull).
- A second Save after typing made a second conflict; Emacs's change was never overwritten in
  the cases tried.

## Decision

Keep rendering the note the field opened on until it closes. The full editor already leaves
pulls alone, and the save flow merges server changes on Save. Rejected: moving the field out
of the body so the rest can refresh around it (much larger, and the heading may be gone).

## Acceptance criteria

- AC1: After a conflicting Save in the Note view the typed text stays, with Close and Open
  the conflict, after the note has been read again.
- AC2: A pull under an open field keeps the typed text and its draft.
- AC3: The same holds on Today when the day is read again.
- AC4: Closing the field shows what was read meanwhile.

## Test plan

| Id  | Verification                                                             |
| --- | ------------------------------------------------------------------------ |
| AC1 | `apps/web/e2e/note-field-reload.spec.ts`, "a conflicting Save keeps…"    |
| AC2 | `apps/web/e2e/note-field-reload.spec.ts`, "a pull under an open field…"  |
| AC3 | `apps/web/src/journal/TodayScreen.reload.test.tsx`                       |
| AC1 | `apps/web/src/read/NoteScreen.reload.test.tsx`                           |
| AC4 | Both files: the last steps after Close or Cancel                         |

## Classification

User-facing bug fix, no visual change.
