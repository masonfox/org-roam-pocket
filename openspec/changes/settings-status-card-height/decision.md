# Keep the phone Settings rows still while sync details load (t_d4dac5a7)

Bug fix with no spec change (tier T1/T2 by repo). Disposition: proceed.

## Cause

`e2e/settings-reorg.spec.ts` "a title still being typed is saved on leaving the sub-screen (webkit)"
failed in run 51791020666: the Settings root was still up after the "Sidebar title" row was clicked.

The status card's "Last synced —" becomes a full time when `GET /api/sync` answers. On a phone the
longer line pushes "Sync now" onto its own line, so the card grows (83px to 139px at 390px) and every
row moves down 56px. A click whose pointer down and up straddle that moment activates no link and
leaves the Appearance row under the pointer. Forced by holding `GET /api/sync` and releasing it on
`pointerdown`, in Chromium and WebKit at 320, 390 and 430px: same screen and highlight as the CI
screenshot. Real taps are affected the same way.

## Fix

The line reserves the width of a full time from the first paint, with an invisible sizer stacked
under the text (generated content, so it is not text to a screen reader or a query). The loaded
layout is unchanged; only the loading state now has "Sync now" where it ends up. No test wait,
timeout or retry changed.

Not covered: status reason lines (writes disabled, not synced) still add height when they appear.
Those are fault states.

## Acceptance criteria

- AC1: The rows of the phone Settings root do not move when the sync details load.
- AC2: The loaded phone root still fits 390x844 with "Sync now" in view.

## Test plan

| Criterion | Verification |
| --- | --- |
| AC1 | `e2e/settings-reorg.spec.ts` "the rows stay put while the sync details load" (chromium, webkit; 320, 390, 430px). Failed before the fix (253 to 309/330px), passes after. |
| AC2 | `e2e/settings-reorg.spec.ts` "phone root fits 390x844 with Sync now in view" (chromium, webkit). |
