# remove-composer-hint (t_e9b62d77)

Mason, 2026-12-22: "Can we remove this line, 'Enter adds. Shift+Enter starts its text on a
new line.'? It's unnecessary and causes a UI shift."

Base: `b50943b` (main, 0.9.0). No spec delta: no spec requires the hint, and keyboard
behaviour is unchanged.

## Decision

- Both composer hints (keyboard and touch) are removed, from "Add to today…" and from the
  subtopic composer.
- The lines that carry information stay: "Adds to <day>.", problem, offline and error messages.
- The subtopic field has `aria-describedby` only while "Adds to <day>." is shown.
- Left as is: on touch, focusing the composer moves it 11px down onto the formatting bar,
  which replaces the tab bar. That is the keyboard-bar layout, not the hint.

## Acceptance criteria

- AC1: Neither hint string renders in either composer, focused or not.
- AC2: Typing does not move the composer or the day under it, at phone and desktop widths.
- AC3: Enter, Shift+Enter, Return on touch and Escape behave as before.

## Test plan

| Id  | Verification                                                                                 |
| --- | -------------------------------------------------------------------------------------------- |
| AC1 | `apps/web/test/today.test.tsx` (hint absent, no dangling description) and the e2e test below |
| AC2 | `apps/web/e2e/today-composer.spec.ts`, "no composer hint: typing moves neither…"             |
| AC3 | Existing keyboard tests in `today.test.tsx` and `today-composer.spec.ts` C12                 |
