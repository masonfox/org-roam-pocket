# "Open as note" opens in Edit (t_a6a4055d)

User-facing.

## Acceptance criteria

- AC1: "Open as note" opens the day's note in Edit, on the server's text, with
  the cursor at the end.
- AC2: Every other route to a note opens it in Read.
- AC3: Offline, or with only the cached copy, it opens in Read and stays there.
- AC4: After Read, leaving and returning does not force Edit again.
- AC5: A save in flight opens Read with "still saving"; a kept draft is offered.

## Test plan

| AC | Verification |
| --- | --- |
| AC1 | `journal/open-as-note.test.tsx` (Edit, cursor, server text); `e2e/open-as-note.spec.ts` (long day, end of file on screen, WebKit and Chromium). |
| AC2 | `journal/open-as-note.test.tsx` (route to the note; modified click). |
| AC3 | `journal/open-as-note.test.tsx` (offline; unreachable server). |
| AC4 | `journal/open-as-note.test.tsx` (used once). |
| AC5 | `journal/open-as-note.test.tsx` (save in flight; draft). |

Manual, on an iPhone (Mason): tap "Open as note" on a long day. The end of the
file is shown in Edit; note whether the keyboard comes up on its own.

## Decisions

- Cursor at the end: it is where the next line of a day goes, and it stayed on
  screen on a long day. Cost: Done and Read/Edit are at the top of the page.
- A separate one-shot request rather than the new-note flag, which also changes
  the load-error wording and would open Edit offline or over a save.
- The note screen reads the note again before entering Edit, so it does not
  edit the copy the day screen loaded. The day screen's copy is left alone.
- If that read fails with a server error, the usual "Could not load this note"
  screen shows, never the older copy; Retry then opens in Edit
  (`journal/open-as-note.test.tsx`).
- The editor takes focus, as for a new note.
- A later tap on Edit on the same screen starts at the top, as for any note.
- No version bump: the README makes releases separate, version-only pull
  requests. The card asked for a bump.
