## Why

"Open as note" on a journal day is used to write in the day's file, but the note opens in Read, so every use needs a second tap on Edit.

## What Changes

- "Open as note" opens the day's note in Edit with the cursor at the end.
- Every other way to a note still opens it in Read.
- It opens in Read when there is nothing safe to edit: offline, the device's cached copy, or a save of that note still in flight.

## Capabilities

### Modified Capabilities

- `journal-today`: adds how "Open as note" opens the day's note.

## Impact

`apps/web`: DayNav, TodayScreen, AppFrame, NoteScreen. No API, data or deployment change.
