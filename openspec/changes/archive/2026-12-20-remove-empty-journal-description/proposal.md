# Proposal: remove-empty-journal-description

## Why

The empty day on Today ("Nothing written today yet") has a second line, "The first line creates `journal/<date>.org` with the ID <date> and the title “…”." It over-explains: the file path, ID and title are implementation detail the user does not need before writing, and the heading plus "Start a topic" already say what to do.

## What Changes

- The empty day no longer shows the description paragraph. The icon, the heading ("Nothing written today yet" / "Nothing written on this day yet") and the actions "Start a topic" and "Open yesterday" stay.
- The `FirstLineNote` helper in `TodayScreen.tsx` is removed (it has no other use). `journalPath` is no longer imported there.
- No behaviour change: the file is still created by the first text added.

## Capabilities

### Modified Capabilities

- `journal-today`: the "Empty day" requirement (in the unarchived `org-roam-pocket-mvp` change) no longer requires the first-line note.

## Impact

- `apps/web/src/journal/TodayScreen.tsx` (the empty-day state only).
- Tests: `apps/web/test/today.test.tsx` ("spec: No entry yet"), `apps/web/e2e/list-rows.spec.ts` (C13: no muted body or mono path any more).
- No API, data, design-token or conformance changes. `EmptyState`'s optional `detail` stays (other screens may use it).
