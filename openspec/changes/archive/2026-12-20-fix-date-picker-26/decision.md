# Decision: fix-date-picker-26

Classification: `user-facing`

## Reproduction (2026-12-18, before the fix)

Built app (`vite build`) served by the e2e harness (`startAppHarness`, real API over a temporary remote), Playwright 1.66 with device emulation (`isMobile`, `hasTouch`), `page.touchscreen.tap()` at the centre of the "Pick a date" control on `#/today`, with an init script tracing `pointerdown`, `touchstart`, `click`, `focusin` and wrapping `HTMLInputElement.prototype.showPicker`:

| Device | Hit test at the calendar's centre | Event trace on tap | Focus after |
| --- | --- | --- | --- |
| iPhone 15, WebKit 27.2 | `svg` (the icon); input `pointer-events: none`, `opacity: 0`, `aria-hidden="true"`, `tabIndex=-1` | `pointerdown → svg`, `touchstart → svg`, `click → svg`, `showPicker()` called with user activation, **returned without throwing** | `main` (nothing) |
| Pixel 7, Chromium | `svg` (same) | same, `showPicker()` returned without throwing | the button |

Screenshots: `before-iPhone-15-WebKit.png`, `before-Pixel-7-Chromium.png` (in the report's screenshot directory): no picker, URL still `#/today`.

### Root cause

`canShowPicker()` only checks that `showPicker` exists. iOS Safari (and every iOS browser, all WebKit) has `HTMLInputElement.prototype.showPicker`, but it is not implemented for date inputs on iOS: it returns without opening anything and **without throwing** (WebKit bug 261703 "showPicker() method of input doesn't work on iOS", bug 268114 "date showPicker does nothing on iOS"; the native iOS pickers open from the input's focus). So:

1. The scripted branch is taken; the tap hits the `<button>`'s icon, never the input (`pointer-events-none`).
2. `showPicker()` is a silent no-op, so the `catch { el.focus() }` fallback never runs (and `focus()` on an `aria-hidden`, `tabIndex=-1` input would not be a reliable picker trigger anyway).
3. Nothing opens. The older-iOS branch (transparent input over the icon) only runs when `showPicker` is missing, i.e. iOS < 16, so current iPhones never get it.

The trace above shows (1) and (2) in both engines. Headless emulation cannot draw a native picker, so "opens" cannot be observed directly; the observable cause is that the tap never reaches a date input and the only path to the picker is a call that does nothing on iOS. This predates conformance B1–B3 (DayNav's calendar was added in batch 9, Mason 2026-12-16).

Playwright's Windows WebKit build has no date input (`type=date` reports `text`); the hit-test and event assertions do not depend on the input type. On Android Chrome `showPicker()` is implemented, so phones there may already work; the fix does not rely on it either way.

## Decision

Make the native date input the tap target in every browser: transparent, over the calendar icon, inside a `<label>`, named "Pick a date", in the tab order. A tap on a date input opens the platform picker on iOS and Android without script. `showPicker()` remains as enhancement only for a mouse click (desktop Chrome opens a date field's picker only from its indicator, not its text) and Enter/Space from the keyboard, in `try/catch`; touch taps never call it (avoids a second picker on Android). The focus ring is drawn on the label (`has-[:focus-visible]`), as `SegmentedControl` does for its radios.

Keyboard edits of the field are a draft (review a11y-1, WCAG 3.2.2): a keyed change (arrows, typed segments) only changes the field's value; Enter or leaving the field commits a whole date that differs from the day, Escape drops it, and an empty or part-typed draft (including a year with fewer than four digits, which Chromium pads to `0002`; review correctness-1) is never committed. Touch taps, the native mobile pickers, mouse picks and `showPicker()` selections still navigate at once, and replace any keyboard draft (review correctness-2).

Rejected: keeping the button and calling `focus()` after `showPicker()` (cannot detect the iOS no-op; focusing an `aria-hidden` input from script is not a reliable picker trigger and leaves VoiceOver users on a dead button); a custom in-app calendar (large, new UI, against "keep the diff minimal").

## Acceptance criteria

- AC1: Tapping the "Pick a date" control on mobile WebKit (iPhone 15) and mobile Chromium (Pixel 7) emulation with touch lands on the native date input (hit test, the `click` event's target, and focus are the input), so the platform picker opens; the control does not depend on `showPicker()` (it is not called for a touch tap).
- AC2: Choosing a date navigates to `#/today/<date>` and shows that day. Per existing app behaviour (unchanged): a day with a file shows its entry; a day without one shows the empty state "Nothing written on this day yet" and creates no file; `journal/YYYY-MM-DD.org` is created when the first text is added on that day.
- AC3: No regression to the stepper: Previous, Next and Today still step and highlight as before; the Today axe, layout and keyboard focus-ring checks stay green.
- AC4: Root version 0.1.5 → 0.1.6 in `package.json` and the root entries of `package-lock.json`.

## Test plan

| AC | Test |
| --- | --- |
| AC1 | **Regression (fails before, passes after):** `apps/web/e2e/date-picker.spec.ts` › "a tap on Pick a date lands on the native date input (iPhone 15 WebKit / Pixel 7 Chromium)". Unit: `apps/web/test/today.test.tsx` › "spec: Date picker on touch devices › the control is the date input itself, even where showPicker exists (#26)" and "… a touch tap leaves the picker to the browser; a mouse click or Enter calls showPicker". |
| AC2 | `date-picker.spec.ts` › "picking a day without a file shows it, and its first text creates journal/<date>.org" (both devices); unit: "spec: Pick a past date", "a date without a file shows the empty state", "the control is the date input itself…" (picking navigates). |
| AC3 | `date-picker.spec.ts` › "the stepper still steps after the change" (both devices); unit: "the day stepper and Today: previous, next, back to today"; `e2e/a11y.spec.ts` (Today axe, layout at 390/820/1280, focus ring by keyboard). |
| AC4 | `node -p "require('./package.json').version"` → `0.1.6`; `npm ci` leaves the lockfile unchanged. |

## Assumptions (decided, not asked)

- "Creates that day's journal file" follows the existing behaviour (file on first text), not on pick: an empty file per browsed day would be noise in the notes repo, and the spec's Empty-day scenario says "no file until text is added".
- A real-device check (iPhone) is not possible here; the emulation proves the tap reaches the native input, which is the behaviour iOS needs.
- CI's `e2e` job installs WebKit (`--with-deps chromium webkit`) so the iPhone case runs there too.

## Implementation evidence (2026-12-18)

- Final checks at 692a7c3 plus this doc: `npm run lint`, `typecheck`, `contrast`, `hygiene`, `conformance`: pass. `vitest run`: 104 files, 3735 passed, 2 skipped. `npm run e2e`: 177 passed (includes `date-picker.spec.ts` on iPhone 15 WebKit, Pixel 7 Chromium and desktop Chromium, and the a11y suite).
- After the fix, the same reproduction trace: the hit test at the calendar's centre is the date input (`pointer-events: auto`, not `aria-hidden`, `tabIndex=0`); `pointerdown`, `touchstart`, `focusin` and `click` all target it; `showPicker()` is not called; the input is focused. Screenshots `after-iPhone-15-WebKit.png`, `after-Pixel-7-Chromium.png`, `after-keyboard-focus-390.png` (ring on the label).
- Regression tests failed before the fix (recorded in commit 95aa90f): unit "expected 'BUTTON' to be 'INPUT'"; e2e tap hit the icon `<svg data-icon="today">`.
- Multi-review: round 1 (correctness, security, tests, maintainability, spec/conventions, a11y/UX): 4 findings (tests-1, tests-2, maintainability-1, a11y-1: arrow-key segment edits navigated and dropped focus to `<body>`, reproduced), all confirmed and fixed; plus a fix for a flaky iPhone tap test (box measured before layout settled). Round 2 (correctness, security, a11y/UX on the fixes): security PASS; two medium findings shared by correctness and a11y (part-typed year committed, stale draft after picking the shown day), both reproduced by the reviewers and fixed with regression tests; no critical/high, so no round 3.
