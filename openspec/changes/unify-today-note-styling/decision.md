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
- AC3: `npm run test`, `lint`, `typecheck`, `build` and the contrast check pass; version bumped (0.4.3 in #93, 0.4.4 in the follow-up t_b8deb5ca).

## Test plan

| AC | Verification |
|---|---|
| AC1 | `apps/web/e2e/today-rows.spec.ts` › "parity: a day reads the same on Today as it does as a note" (390 px, headings of levels 1 to 3, light/sepia/dark); `apps/web/e2e/today-note-parity.spec.ts` (every element of one journal day with levels 1 to 4, a checkbox list, a source block and a table, Today against the note, at 390 and 1280 px in light, sepia and dark). |
| AC2 | `today-rows.spec.ts` › "rows: ghost 44px actions..." and "taps: both actions hit..."; `today-note-parity.spec.ts` also compares each row's two buttons (label, size, position) between the views. |
| AC3 | CI jobs `lint`, `typecheck`, `unit`, `e2e`, `contrast`, `hygiene` on the PR head; the version line in `package.json`. |
| AC4 | `apps/web/scripts/screenshots-today.ts` `checkHierarchy`: heading sizes equal the `--org-h1/h2/h3-size` tokens, `***` is italic 400, indent equals `--org-indent`, stars sit 10 px before the title, rows are at least 44 px. |

## Follow-up review (2026-12-21, t_b8deb5ca)

An independent review of the merged change found no drift in the day body: every element of the same journal day computes the same style on Today and as a note. Two things differ on purpose and are not styles of the text: the first section's space above (it depends on the title block or the day header above it) and the column width at 1280 px (the note view's outline rail makes its column narrower). Added: AC4, the all-elements parity spec, concrete size and star-gap checks, a level-1 spacing check that was comparing the literal `'first'` on both sides, regenerated Today screenshots, and corrected stale comments and docs. Open for Mason: whether the dashed queued-entry cards (`QueuedItem`) should look like heading rows.
