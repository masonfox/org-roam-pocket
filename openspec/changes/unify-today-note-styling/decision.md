# Decision: unify-today-note-styling

Classification: `user-facing` (styling; Mason's request, 2026-12-21)

## Context

Today and the note view render the same org blocks through `OrgBlocks`, but app.css restyled Today's headings with a `[data-today]` override block (56px rows, a 34px star gutter, a flat heading size, +6px indent, tan heading text), so the same text looked different in each view.

## Decisions

1. Notes styling is the base. The `[data-today]` heading, indent and body-margin overrides are deleted; Today keeps only its controls (44px ghost actions) and composers.
2. The orange stars Today used become `--org-star` in the pocket themes (light and sepia `#B4501C`, dark `#D9743A`). `--today-marker` and `--today-text` are removed; Today's heading text is `ink`.
3. Today's day body gets the note body's `max-w-[75ch]`.
4. No data, API or markup change.

## Acceptance criteria

- AC1: For the same journal day, Today and the note view compute the same heading font, size, weight, colour, star styling, section spacing, indent and body offset, in light, sepia and dark (`e2e/today-rows.spec.ts`, parity test).
- AC2: Today's row actions stay 44 by 44px, right-aligned and clear of the title.
- AC3: `npm run test`, `lint`, `typecheck`, `build` and the contrast check pass; version bumped to 0.4.3.
