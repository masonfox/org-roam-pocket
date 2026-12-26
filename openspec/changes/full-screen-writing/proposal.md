## Why
Quick Add can grow to full screen; editing a section and "Add under" could not (Mason, 2026-12-25).

## What Changes
- Touch devices below 1024 px: section edit (Today and the note view) and "Add under" (both views) get Full screen in their bar, using Quick Add's column.
- Today's "Add under" star is level with its text line.
- Desktop, a mouse, touch devices from 1024 px and Quick Add are unchanged.

## Capabilities
### Modified Capabilities
- `journal-today`: full screen for section edit and Add under.

## Impact
`apps/web`: `journal/full-screen.tsx` (new, Quick Add's column moved into it), `QuickAdd`, `SectionEditor`, `TodayScreen`, `AccessoryBar`, `bar-anchor`, `app.css`. No API or file-format change.
