# Decision: full-screen-writing

Classification: `user-facing`. Card t_dd075146.

## Verdicts

- **dev (author)**: `proceed`.
- **Independent review**: Multi Review lenses on the built diff (marker on the PR).

## Decisions

1. Today's "Add under" is its own textarea composer in `TodayScreen`, not `SectionEditor` (the card assumed otherwise). All three fields get full screen.
2. One column, Quick Add's, moved to `journal/full-screen.tsx`. Full screen changes class names on a frame already there, so no field remounts.
3. In full screen the header says what is being written (the field's name); Quick Add's says the day.
4. With Full screen in the bar, Cancel and Save/Add have less side padding in place, so the four formatting chips stay whole at 375 px and wider.
5. Found, not changed here (both also on main): the note view gives its section field no index, so its link picker never lists notes; and a conflicted note-view field is replaced shortly after by one with the older text.

## Acceptance criteria

- AC1: Edit and Add under, on Today and the note view, offer Full screen on a phone; the same field, text, caret and focus before and after.
- AC2: The column covers the visual viewport; no rail there, rail in place; nothing moves and the page does not scroll while it is open, near the top and the bottom of a long day.
- AC3: Tag prompt, link picker and conflict message work in full screen.
- AC4: Today's Add under star is level with its line.
- AC5: With a mouse and from 1024 px nothing changes.
- AC6: It behaves on a real iOS keyboard.

## Test plan

| AC | Verification |
| --- | --- |
| AC1 | `e2e/full-screen.spec.ts` "full screen and back keeps the field" (8 cases) |
| AC2 | the same cases: column box, `::before`, hit test, 20-frame position and scroll watch, keyboard down and up |
| AC3 | `e2e/full-screen.spec.ts` "tag prompt and the link picker" (note view: the picker opens only, decision 5) and "a conflict keeps its banner" |
| AC4 | `e2e/full-screen.spec.ts` "Add under star is level" |
| AC5 | `e2e/full-screen.spec.ts` "a mouse, and a touch device from 1024px" |
| AC6 | manual, Mason, on an iPhone before merge: edit and Add under, Full screen, type, back, Save, near the top and bottom of a long day |
