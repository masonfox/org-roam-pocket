# Proposal: fix-date-picker-26

## Why

Issue #26: on a phone (notes.foxnas.net, Today), tapping the calendar ("Pick a date") button does nothing; no date picker opens, so a phone cannot jump to another day except one step at a time.

`DayNav` decides with `canShowPicker()` (does `HTMLInputElement.prototype.showPicker` exist?) to draw a button that calls `showPicker()` on a hidden date input (`pointer-events-none`, `opacity-0`, `aria-hidden`, `tabIndex=-1`). iOS Safari (every iOS browser is WebKit) has `showPicker`, but for date inputs it does nothing and throws nothing (WebKit bugs 261703, 268114). So the `catch → focus()` fallback never runs, the tap lands on the button's icon, never on the input, and no picker opens.

## What Changes

- The calendar's tap target is the native date input itself, transparent over the calendar icon, named "Pick a date", in the tab order. A tap opens the platform's own picker on iOS and Android with no script.
- `showPicker()` stays only as progressive enhancement for a mouse click or Enter/Space on desktop (where a click on a date field's text does not open its picker); a failure is ignored.
- The focus ring is drawn on the wrapper around the icon (the input is transparent).
- No change to what a picked date does: it shows `#/today/<date>`; a day with no file shows the empty state, and `journal/<date>.org` is created by the first text added (existing behaviour, unchanged).
- Root version 0.1.5 → 0.1.6 (patch: a fix).

## Capabilities

### Modified Capabilities

- `journal-today`: the "Pick a date" control opens the picker on touch devices. Added as a requirement in this change's delta; the existing "Date picker and day stepping" requirement (in the unarchived `org-roam-pocket-mvp` change) is unchanged.

## Impact

- `apps/web/src/journal/DayNav.tsx` (the calendar control only).
- Tests: `apps/web/test/today.test.tsx`, a new `apps/web/e2e/date-picker.spec.ts` (iPhone WebKit and Pixel Chromium emulation), the date-input focus-ring rule in `apps/web/e2e/a11y.spec.ts`, the `past-date` screenshot comment.
- CI's `e2e` job also installs Playwright WebKit.
- `package.json` / `package-lock.json`: version.
- No API, data, design-token or conformance changes.
