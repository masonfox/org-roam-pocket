# Decision: stable-subtopic-composer

Classification: `user-facing`. Card t_b0e5ff1b. Design language approved by Mason on 2026-12-22 for PR #104; this applies it to the last composer.

## Verdicts

- **dev (author)**: `proceed`.
- **Independent review**: Multi Review lenses on the built diff (marker on the PR).

## Decisions

1. Reuse the section field's `.section-edit` chrome, `ComposerToolbar` and `AccessoryBar`'s end slot. The field stays a textarea: the offline queue and the journal write path need it.
2. One to six lines (was two to six), then the field scrolls inside itself.
3. The text keeps one reading face on every line; a textarea cannot style the first line as a heading.
4. The Quick Add dock is hidden on a phone while the composer is open: with the keyboard down the bar takes its place.
5. The New tab's journal shortcut closes an empty subtopic composer; one holding text gets the focus.
6. The stranded-subtopic card is unchanged.
7. Focus shows as the section field shows it: the left rule thickens, no ring.
8. Cancel then Add everywhere, desktop included, matching the section field (desktop was Add then Cancel).
9. A coarse pointer at 1024px and wider gets the bar too, as the section field does.

## Acceptance criteria

- AC1: Focusing the subtopic field changes no size or indent.
- AC2: Its height follows its text only.
- AC3: One container, stars in the margin, indented only to the level it adds under.
- AC4: On touch, Cancel and Add are in the keyboard bar and stay visible with long text.
- AC5: Offline queue, stranded form, Return / Cmd-Enter, the "Adds to <day>" line, errors and the tag prompt outside the submit form are unchanged.

## Test plan

| AC | Verification |
| --- | --- |
| AC1 | `e2e/composer-toolbar.spec.ts` AC2 boxes resting vs focused; `test/today.test.tsx` C12 |
| AC2 | `e2e/composer-toolbar.spec.ts` AC2 long text capped; `test/today.test.tsx` C12 |
| AC3 | `test/today.test.tsx` C12 (`.section-edit`, no box); screenshots |
| AC4 | `e2e/composer-toolbar.spec.ts` AC2 and "Add in the bar writes the subtopic" |
| AC5 | existing unit and e2e suites; manual, Mason, on an iPhone |
