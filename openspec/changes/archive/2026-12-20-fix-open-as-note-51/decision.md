# Decision: fix-open-as-note-51

Bug fix for issue #51 (small, no proposal artifacts beyond this record). Classification: user-facing.

## Diagnosis
The calendar's native date input is `absolute inset-0 opacity-0`, so it is a positioned element and paints over the later, unpositioned "Open as note" link. Any intrinsic-width spill of the input (iOS date inputs) takes the link's taps and opens the picker.

## Fix
`DayNav.tsx`: calendar label `overflow-hidden`; input `min-w-0 max-w-full appearance-none`; note link `relative` (later in DOM, so it wins overlaps).

## Verdicts
- dev bot (author): proceed. Cause explained by stacking order; fix is local and reversible.
- independent reviewer (claude-review-1, run deleg_166499ff): clean, no blocking findings; one test nit fixed.
- Disposition: proceed. No scope change. Assumption: Playwright WebKit does not spill at 393px, so the spill is simulated in the test; a real-device tap is recommended after release.

## Acceptance criteria
- AC1: At phone widths the "Open as note" link and the calendar control have disjoint hit boxes.
- AC2: A tap at the centre of the link lands on the link, and at the centre of the calendar lands on its date input.
- AC3: A date input forced wider than its box cannot take the link's taps (regression; fails before the fix).
- AC4: Tapping "Open as note" navigates to the note, not the picker.
- AC5: Calendar picker behaviour from #26 is unchanged.

## Test plan
| AC1 | apps/web/e2e/day-nav-hit-areas.spec.ts "do not share a hit area" (iPhone 15 WebKit, Pixel 7, iPhone SE) |
| AC2 | apps/web/e2e/day-nav-hit-areas.spec.ts "do not share a hit area", hit-test of both centres |
| AC3 | apps/web/e2e/day-nav-hit-areas.spec.ts "a date input wider than its box cannot take the link's taps" (red before fix, 3/3) |
| AC4 | apps/web/e2e/day-nav-hit-areas.spec.ts "tapping Open as note opens the note, not the picker" |
| AC5 | apps/web/e2e/date-picker.spec.ts (existing, 7/7 green) |
