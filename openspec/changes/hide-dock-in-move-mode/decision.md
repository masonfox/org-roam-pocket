# Decision: hide-dock-in-move-mode

Classification: `user-facing` (bug fix). Card t_ce0b376a.

## Verdicts

- **dev (author)**: `proceed`.
- **Independent review**: card review on the PR.

## Decisions

1. On a touch device the composer dock is hidden while the move bar is on
   the shown day, by the same `max-lg:invisible` used for an open section
   (stable-composer-in-place-edit, decision 6).
2. `barOpen` is not widened: it also hides the "finish editing first" line,
   which move mode has no reason to change.
3. The gate is touch, as for the section bar. A narrow window with a fine
   pointer is unchanged.

## Acceptance criteria

- AC1: While Move is active on a phone the dock is not visible and cannot be focused.
- AC2: After Done and after Cancel the dock returns and works, with unsent text kept.
- AC3: Dock behaviour during editing and on non-touch devices is unchanged.

## Test plan

| AC | Verification |
| --- | --- |
| AC1 | `e2e/section-move.spec.ts` "Quick Add is hidden while a heading moves" (iPhone WebKit, Pixel Chromium) |
| AC2 | same test: Cancel, then Done; value, visibility and focus after each |
| AC3 | `test/today.test.tsx` "on touch, an open section puts the composer out of sight"; `e2e/today-composer.spec.ts`; `touch` gate by inspection |
