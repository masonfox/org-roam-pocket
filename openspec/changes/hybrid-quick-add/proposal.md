## Why
On a phone the pinned Quick Add field was lifted onto the keyboard bar by following the viewport, which moved and jittered on a real iPhone. Mason tried a hybrid prototype (round 3, 2026-12-25) and approved it.

## What Changes
- Touch devices below 1024 px: a + button, writing in place after the day, and full screen, in one column over the visual viewport.
- The lifted dock (`dock-lift`) and its tests are removed.
- Desktop, narrow windows with a mouse, touch devices from 1024 px and "Add under" are unchanged.

## Capabilities
### Modified Capabilities
- `journal-today`: the Quick Add composer and its toolbar.
- `app-shell`: what sits above the tab bar on Today.

## Impact
`apps/web`: `journal/QuickAdd.tsx` (new), `TodayScreen`, `ComposerToolbar`, `AccessoryBar`. No API or file-format change. Entry chunk about +1 KB gz.
