## Why

A section field open on a note's read view was reset to the text it opened with when the
note was read again under it (after a conflicting Save, or by a pull with no Save at all).
The next keystroke then replaced the typed text in the device draft.

## What Changes

- While a section field is open, the screen keeps showing the note the field opened on
  (Note view and Today). What was read meanwhile shows when the field closes.

## Impact

`useSectionEdit`, `NoteScreen`, `TodayScreen`. No API or draft format change.
