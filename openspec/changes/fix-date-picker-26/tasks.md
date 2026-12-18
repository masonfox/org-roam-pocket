# Tasks

## 1. Regression tests first

- [ ] 1.1 Unit (`apps/web/test/today.test.tsx`): with `showPicker` present on the prototype (as on iOS, where it is a silent no-op), the control named "Pick a date" is the date input itself (not `aria-hidden`, not `pointer-events-none`, focusable); a touch tap does not call `showPicker`, a mouse click does; picking navigates. Verify it fails on the current code.
- [ ] 1.2 E2E (`apps/web/e2e/date-picker.spec.ts`): on iPhone 15 (WebKit) and Pixel 7 (Chromium) emulation with touch, a tap on the calendar's centre lands on the date input (hit test, `click` target, focus); picking a date with no file navigates to `#/today/<date>` with the empty state and no file; adding a topic creates `journal/<date>.org`; the stepper still steps. Verify it fails on the current code.

## 2. Fix

- [ ] 2.1 `DayNav.tsx`: one calendar control: a `<label>` around the icon and the transparent native date input (`aria-label="Pick a date"`, pointer events on, in the tab order); `showPicker()` only for a mouse click or Enter/Space, errors ignored; the focus ring on the label. Remove the `canShowPicker` branch. Update the existing today tests, the a11y focus-ring rule (a date input's ring is drawn on its label, like a radio's) and the screenshot comment.

## 3. Release and verification

- [ ] 3.1 CI `e2e` job installs WebKit too.
- [ ] 3.2 Bump root `package.json` and the root entries of `package-lock.json` to 0.1.6.
- [ ] 3.3 Run lint, typecheck, unit tests, conformance, contrast, hygiene, e2e; capture before/after mobile screenshots.
