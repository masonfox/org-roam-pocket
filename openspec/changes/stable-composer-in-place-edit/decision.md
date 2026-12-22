# Decision: stable-composer-in-place-edit

Classification: `user-facing`. Card t_e4ff3067. Design approved by Mason on 2026-12-22 (option A for both).

## Verdicts

- **dev (author)**: `proceed`.
- **Independent review**: Multi Review lenses on the built diff (marker on the PR).

## Decisions

1. Six rows for Quick Add (card), not the ~4 one mockup caption reading suggests.
2. Spike: `field-sizing` is in Safari / iOS Safari 26.2 and later; `useAutoGrow` writes `scrollHeight` where `CSS.supports` says no.
3. The section field stays CodeMirror (highlighting, link trigger, ID lock). It shows raw org text, so links read `[[id:…][title]]` and drawers are visible, unlike the mockup's `[[Chloe]]`.
4. The field grows with its text and the page scrolls; no inner scroller, no fixed card.
5. With the keyboard down the bar rests on the tab bar rather than disappearing, so Save and Cancel are always reachable.
6. The composer dock is hidden on a phone while a section is open: it was disabled there, and the bar has that place.
7. Cancel and Save keep `keepFocus`: a blur before the click would drop the keyboard and move the bar.

## Acceptance criteria

- AC1: Focusing Quick Add or a section field changes no size or indent.
- AC2: Quick Add's height follows its text, one to six rows.
- AC3: A section (heading and body) is one block in place, heading stars in the margin.
- AC4: Cancel and Save are in the keyboard bar and stay visible with long text.
- AC5: Offline queue, drafts, stranded subtopic, Return / Cmd-Enter, tag prompt outside the submit form: unchanged.
- AC6: It behaves on a real iOS keyboard.

## Test plan

| AC | Verification |
| --- | --- |
| AC1 | `test/today.test.tsx` C12; `SectionEditor.docked.test.tsx` "nothing about the field changes"; `e2e/today-composer.spec.ts` C12 boxes resting vs focused |
| AC2 | `e2e/today-composer.spec.ts` growth and cap; `auto-grow.test.ts` |
| AC3 | `e2e/section-toolbar.spec.ts` "edited in place" (heading x, stars x); screenshots |
| AC4 | `e2e/section-toolbar.spec.ts` long text; `SectionEditor.docked.test.tsx` |
| AC5 | existing unit and e2e suites |
| AC6 | manual, Mason, on an iPhone: tap the composer, edit a long section, Save with the keyboard up |
