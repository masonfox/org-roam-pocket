# Decision: hybrid-quick-add

Classification: `user-facing`. Card t_daf29fbf. Design approved by Mason on 2026-12-25 (round 3 of the prototype, t_dc30c39e, tried on his iPhone), with three fixes.

## Verdicts

- **dev (author)**: `proceed`.
- **Independent review**: Multi Review lenses on the built diff (marker on the PR).

## Decisions

1. The + button is for touch devices below 1024 px. The prototype showed it on every touch device; a touch device from 1024 px keeps today's field so wide layouts do not change.
2. Add is the app's shared primary `Button`. Disabled, it keeps the theme's accent at the shared 50% opacity instead of the prototype's grey. The + button is the same component.
3. Cancel and Escape keep the text as a draft (not decided by Mason). It lives as long as the other composer drafts do.
4. While composing, the day above the field is readable and scrollable but takes no input (`inert`), so no editor, menu or move mode can open under the column. Mason has not decided this.
5. A touch Return stays a new line; Add sends.
6. The star is nudged in the composer only, with its own offset for the smaller placeholder; the day view's stars are unchanged.
7. Mason on the PR build, 2026-12-25: no shadow on the + button; no rule at the field's left in full screen (it stays in place); no help paragraph in "Add under" (the field keeps its "Add under …" name; nothing referenced the paragraph).

## Acceptance criteria

- AC1: The star's ink is within 1 px of the middle of the first line, in place and full screen, placeholder and typed.
- AC9: The + button has no shadow; full screen has no rule at the field's left, in place keeps it; "Add under" has no help paragraph.
- AC2: The star has the theme's heading star colour in both views.
- AC3: The + button and Add wear the accent in every theme family, light and dark, Add dimmed while disabled.
- AC4: One column over the visual viewport; the page behind does not scroll; the same field in both views.
- AC5: Cancel keeps the draft; Add returns to the day with the entry in view.
- AC6: Offline adds, another day, a day with no file and the New tab shortcut work.
- AC7: From 1024 px and with a mouse Quick Add is unchanged; "Add under" changes only by losing its help paragraph.
- AC8: It behaves on a real iOS keyboard.

## Test plan

| AC | Verification |
| --- | --- |
| AC1 | `e2e/quick-add.spec.ts` star ink against the middle of x-height and capitals (1 px); pixel measurements in the iOS Simulator and WebKit |
| AC9 | `e2e/quick-add.spec.ts` shadow ("at rest") and rule ("full screen keeps …"); the paragraph is deleted from `SectionEditor.tsx`, checked by reading the diff |
| AC2 | `e2e/quick-add.spec.ts` "full screen keeps the text, the caret and the star" |
| AC3 | `e2e/quick-add.spec.ts` "+ and Add wear the accent in every theme" |
| AC4 | `e2e/quick-add.spec.ts` "+ writes in place"; `TodayScreen.composer.test.tsx` |
| AC5 | `e2e/quick-add.spec.ts` draft and "Add writes the topic"; unit draft and Escape |
| AC6 | `e2e/quick-add.spec.ts` offline, no file, New tab; `test/today.test.tsx` another day |
| AC7 | `TodayScreen.composer.test.tsx` "elsewhere"; `e2e/composer-toolbar.spec.ts` AC8 and subtopic tests |
| AC8 | manual, Mason, on an iPhone before merge: + , type, Full screen, back, Cancel, +, Add |
