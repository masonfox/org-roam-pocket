# kept-draft-notice-focus: decision

Follow-ups from the Multi Review of PR #150: three surviving mutants and one
focus loss. Base: `main` at `ddefb872`.

## Decision

- The wait rules do not change. N1-N3 add the tests that pin them.
- When a wait notice, or its button, is removed while it has the focus, focus
  moves to the notice that took its place, else to the note's title.
- When nothing of the note waits any more, a polite live region says
  "The change kept on this device is no longer waiting."
- Focus that was not inside the notice is never moved.
- Today's draft notice has no button, so it cannot hold focus: unchanged.

## Acceptance criteria

AC1: another view's conflict outranks this view's unsynced change.
AC2: a draft with text typed after its commit does not count as awaiting only its push.
AC3: the note is not read again because a wait ended while a save of it is out.
AC4: focus inside a removed notice or button goes to the replacing notice, else the title.
AC5: focus elsewhere, or nowhere, is left alone and nothing is announced.
AC6: the end of the wait is announced only when nothing waits, and is cleared when a wait begins again.

## Test plan

| AC | Verification |
|----|--------------|
| AC1 | `NoteScreen.draftGaps.test.tsx` "a conflict there outranks this view's unsynced change"; fails when the precedence is removed |
| AC2 | `drafts.test.ts` "is false when text was typed after the commit"; fails without `text === baseText` |
| AC3 | `NoteScreen.draftGaps.test.tsx` "does not read the file again while a save of this note is out"; fails without `!noteSaving` |
| AC4 | `NoteScreen.draftGaps.test.tsx` "from ...", "moves it to the notice ..."; browser check across two tabs |
| AC5 | `NoteScreen.draftGaps.test.tsx` "leaves focus that is elsewhere ...", "does not take focus that was nowhere" |
| AC6 | `NoteScreen.draftGaps.test.tsx` "does not say the wait is over ...", "takes the announcement back ..." |

Classification: user-facing (focus and screen-reader behaviour; no visual change).
