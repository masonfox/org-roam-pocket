# quick-add-button-inset (t_f592b5ee)

Mason's iPhone screenshot, 2026-12-25: the + button on Today is cramped against the right edge
and the bottom tab bar.

Classification: `user-facing`. Base: `2df8f608` (main). No spec delta: no spec states the
button's offsets.

## Decision

- The + button moves from 16px right / 12px above the tab bar to `--space-6` (24px) on both,
  still safe-area aware. The tab bar's 1px top rule sits inside the lower space (23px visible).
- Size, the open (keyboard) column and the layouts from 1024px are unchanged.
- The shell's bottom padding (tab bar + 88px) already clears the higher button, so it stays.
- Left as is: a toast still shows over the button, as before.

## Acceptance criteria

- AC1: At 390px the button is 24px from the right edge and 24px above the tab bar (its rule
  included).
- AC2: The button keeps its size.
- AC3: The last line of the day scrolls clear of the button.
- AC4: Keyboard-open positioning and wide or mouse layouts are unchanged.

## Test plan

| Id  | Verification |
| --- | --- |
| AC1 | `apps/web/e2e/quick-add.spec.ts`, "at rest a + button sits above the tab bar…" (failed before the change: 16, not 24) |
| AC2 | Same test (44px or more, square); measured 56px before and after |
| AC3 | Same test, scrolled to the end; measured in a 480px-tall viewport that overflows |
| AC4 | Only the resting button's two offset classes change; `e2e/quick-add.spec.ts` keyboard tests and `TodayScreen.composer.test.tsx` "elsewhere" |
