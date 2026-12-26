# worm-bin-tap-flake (t_e79b90d0)

Base: `cef73373` (main). Test-only, no spec delta, no version bump.

## Root cause

Test race, not an app bug. `no-sideways-scroll.spec.ts` (WebKit) tapped the "Worm Bin"
link as soon as it showed, while the web fonts could still be loading. When a font swapped
in between the tap's `mousedown` and `mouseup`, the text reflowed, `mouseup` and `click`
landed on the surrounding section, and no dialog opened. Playwright had already counted the
click as done, so the test waited 30 s for the dialog. The app's handler was never called.

Evidence (macOS WebKit, unfixed tree):

- 300 taps in a loop: 1 failure. Its event log: `mousedown` on the link, `mouseup` and
  `click` 11 ms later on the `SECTION`, at the same point; the link had moved.
- Forced: hold the fonts, press on the link, let them in, release. The link moves from
  155,408 to 164,439 and no dialog opens. With the fonts loaded first, it opens.

## Decision

`load()` in `e2e/screens.ts` loads every declared web font before it returns, so no screen
is tapped with a swap still to come. Rejected: a longer timeout or a retried tap (hides the
race), `document.fonts.ready` alone (can resolve before the app renders), `font-display`
changes in the app (the swap is wanted behaviour for users).

## Acceptance criteria

- AC1: the screen is tapped only after the web fonts are loaded, even when they are slow.
- AC2: the spec passes repeated runs.

## Test plan

| AC | Verification |
| --- | --- |
| AC1 | Temporary spec with late fonts and a late API: the tap sees `document.fonts.status` `loading` before the change and `loaded` after. |
| AC2 | `e2e-repeat` workflow and local repeats of `e2e/no-sideways-scroll.spec.ts`; CI green. |
