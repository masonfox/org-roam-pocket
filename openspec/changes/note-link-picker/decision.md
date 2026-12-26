# Decision: note-link-picker

Classification: `user-facing` (bug fix). Card t_fe1ed8a7.

## Verdicts

- **dev (author)**: `proceed`.
- **Independent review**: Multi Review lenses on the built diff (marker on the PR).

## Decisions

1. Cause: `NoteScreen` called `useSectionEdit()` without `toolbar`, so its section and Add under fields had no index and the link picker stayed on "Loading notes…". It now passes the same four values Today does. The tag prompt in those fields gets the existing tags as a result.
2. Stacked on `t_dd075146/writing-full-screen` (PR #139): the e2e spec that skipped the pick exists only there.
3. No delta spec: the picker already is specified to list notes; this makes the note view match.

## Acceptance criteria

- AC1: The link picker opened from a note-view section field or Add under lists notes.
- AC2: Picking a note inserts the link into that field.
- AC3: A failed index shows the failure with Retry, not "Loading notes…".
- AC4: Today's link picker still works.

## Test plan

| AC | Verification |
| --- | --- |
| AC1 | `e2e/full-screen.spec.ts` "note edit/under: the tag prompt and the link picker work in full screen"; `NoteScreen.sections.test.tsx` "lists notes, and a pick inserts the link into the field" |
| AC2 | the same tests |
| AC3 | `NoteScreen.sections.test.tsx` "a failed index says so, and Retry asks for it again" |
| AC4 | the Today cases of the same e2e test; `test/today.test.tsx` "link insert is a byte-preserving splice" |

All new or re-enabled note-view tests failed before the fix and pass after it.
