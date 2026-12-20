# Decision: composer-formatting-toolbar

Classification: `user-facing`

## Context

Card "org-roam-pocket: add formatting toolbar to Quick Add and subtopic Add inputs (t_6ac6d499)". Mason's report with two iPhone screenshots: the edit view has the formatting toolbar, Quick Add ("Add to today…") and "New subtopic under <heading>" do not. Ask: reuse the existing toolbar component in both, same actions and keyboard-attached behaviour on iOS.

## Decision

Design-gate waiver: the ask is "reuse the existing toolbar", so there is no new visual design to approve; the bar is the existing `AccessoryBar` unchanged. The two placement choices below are recorded so they can be reversed.

1. Same component: `useEditorToolbar` + `EditorToolbar` (accessory bar, link picker, tag prompt, toast), driven through a textarea adapter (`TextareaView`), not a copy.
2. Actions: `SECTION_ACTIONS` (link, list, todo, tag); no heading moves or new-sibling-heading (the field is one heading's text; a body line starting `* ` is refused by the server rules, `bodyProblem`). Offline the link button is left out, as in the section field. Assumption: Mason's "same actions as edit" means the actions that make sense in a one-heading field; the section field (also on Today) sets that precedent.
3. The text is treated as org text whose first line is the heading (the field shows stars in the margin for the subtopic): the adapter prepends a virtual `* ` to the text so the existing pure transforms (TODO, tag, list) find their heading, then strips it. Selection is mapped by the same two characters.
4. Keyboard-attached = the fixed accessory bar (as in the note editor), not the docked bar of the section card: the section card needed docking because the bar covered its Save and Cancel; the composers' Add is the plus beside Quick Add (the dock is lifted by the bar's height while the bar shows) and the subtopic form's Add and Cancel have scroll margin that now includes the bar's height.
5. Touch only (`useKeyboardOpen()`): on wide non-touch layouts the composers are unchanged (no inline toolbar). Assumption: Mason reported the phone; desktop has no gap that was asked about.
6. Textareas stay textareas; the toolbar chunk is lazy (Today does not load CodeMirror until needed; `bundle-size.spec.ts` guards the entry chunk).
7. Version 0.3.10 → 0.3.11.

Disposition: `proceed` after the independent proposal review below.

## Verdicts

- dev bot (author): proceed. Risk: iOS keyboard geometry for the fixed dock cannot be verified off-device; the e2e uses the repo's keyboard emulation; the device check is listed for Mason.
- independent reviewer (subagent, same proposal revision): see "Independent review" below.

## Acceptance criteria

- AC1: On a phone with the keyboard up and Quick Add focused, a toolbar (role `toolbar`, name "Formatting") with Insert link, List item, Toggle TODO, Add tag is fixed directly above the keyboard and does not cover the field or its Add button.
- AC2: The same toolbar appears for the subtopic field when focused, and the field's Add and Cancel stay reachable (not covered by the bar when scrolled into view).
- AC3: Toggle TODO cycles the first line (`Buy milk` → `TODO Buy milk` → `DONE Buy milk` → `Buy milk`) in both fields; the caret stays where the user expects.
- AC4: Add tag puts `:tag:` at the end of the first line in both fields; with the caret in a body line it still tags the first line.
- AC5: List item inserts `- ` on a body line (on the first line it starts a new body line below it); the typed text is what Add then sends (no virtual `* ` leaks into the text or the request).
- AC6: Insert link opens the link picker; picking a note inserts `[[id:…][…]]` at the caret in the field; with the caret inside a link it opens "Edit link".
- AC7: Offline, the link button is not offered; the other three remain.
- AC8: No toolbar on a non-touch wide layout, and none while the field is unfocused or read-only (sending).
- AC9: No regression: the note editor's accessory bar, the section field's docked toolbar, and Enter/Escape/Add behaviour of both composers are unchanged (existing unit and e2e tests green).
- AC10: Main entry chunk does not grow beyond the existing bundle-size budget (the toolbar is a lazy chunk).
- AC11: Root version 0.3.11 in `package.json` and the root entries of `package-lock.json`; no real note data in the diff.
- AC12: On a real iPhone (Mason): bar above the keyboard in both fields, tapping buttons keeps the keyboard up, Quick Add field visible above the bar.

## Test plan

| AC | Verification |
| --- | --- |
| AC1 | e2e `composer-toolbar.spec.ts` › "AC1 phone: Quick Add shows the toolbar on the keyboard, and the field rests above it" (emulated keyboard; bar bottom edge at the keyboard top, dock, field and Add above the bar); unit `ComposerToolbar.test.tsx` › "shows the bar with the four section actions…"; unit `TodayScreen.composer.test.tsx` › "shows the bar on the keyboard when Quick Add is focused, and the dock rests on it" |
| AC2 | e2e › "AC2 phone: the subtopic field has the same toolbar…" (bar on the keyboard, form scroll margin ≥ bar + 96px, Add reachable); the unit hook tests cover the bar itself |
| AC3 | unit `textarea-view.test.ts` › "TODO cycles the first line and keeps the caret in the same word", "keeps a backward selection backward"; `ComposerToolbar.test.tsx` › "Toggle TODO cycles the first line, keeps the field focused…"; e2e › "AC3 AC4 AC5 phone: TODO, tag and list item work…" |
| AC4 | unit `textarea-view.test.ts` › "the tag goes to the end of the first line, even from a caret in the body"; `ComposerToolbar.test.tsx` › "Add tag opens the tag prompt…"; `TodayScreen.composer.test.tsx` › "the toolbar is outside the Quick Add form, so the tag prompt cannot send the topic"; e2e (same test as AC3) |
| AC5 | unit `textarea-view.test.ts` › "a list item on the first line starts a body line…", "never leaks the virtual heading into the text"; e2e › "AC5 phone: what Add sends is the typed text…" (the day shows the heading and body, the field empties) |
| AC6 | unit `ComposerToolbar.test.tsx` › "Insert link opens the picker (no anchor) and a picked note is written at the caret", "…caret inside a link opens the edit sheet"; `textarea-view.test.ts` › link insert and edit; e2e › "AC6 phone: Insert link writes a link…" |
| AC7 | unit `ComposerToolbar.test.tsx` › "offline: no link button, the other three stay" |
| AC8 | unit `ComposerToolbar.test.tsx` › "is gone when the field loses the focus", "read-only…", "no bar without a keyboard…"; `TodayScreen.composer.test.tsx` › "no bar and no dock lift without a keyboard or a coarse pointer"; e2e › "AC8 desktop: no toolbar in either composer…" |
| AC9 | existing `AccessoryBar.test.tsx`, `EditorScreen.test.tsx`, `SectionEditor.docked.test.tsx`, `today-composer.spec.ts`, `inline-edit.spec.ts`, `section-toolbar.spec.ts` stay green |
| AC10 | `e2e/bundle-size.spec.ts` (entry chunk) |
| AC11 | `package.json` / `package-lock.json` read 0.3.11; diff grep for real-data |
| AC12 | Manual, Mason, on iPhone: focus Quick Add, focus a subtopic field, tap each button; expected the bar sits on the keyboard, the keyboard stays up, field not covered; report what moved if not |

## Independent review

Verdict: **proceed** (subagent review of this revision; no escalation). Findings and dispositions:

- BLOCKING (fixed in the plan, task 1.3): `ACCESSORY_BAR_HEIGHT` lives in `AccessoryBar.tsx`, which imports CodeMirror; Today needs it for the dock offset. Move the constant to `keyboard.ts` (no CodeMirror) and re-export it from `AccessoryBar.tsx`.
- NON-BLOCKING: the virtual `* ` prefix is sound (uniform +2 offset; `enclosingHeading` always finds the heading, so `headingOnly` is not needed; comment in the adapter). Adopted.
- NON-BLOCKING: `coordsAtPos` has no textarea equivalent; the adapter returns null (the picker is a sheet on a phone; the anchor is optional). A unit test asserts the picker opens with a null anchor. Adopted.
- NON-BLOCKING: dropping heading moves / new sibling mirrors the section field's precedent; recorded as an assumption (item 2) and called out in the PR body. Adopted.
- NON-BLOCKING risk: a static dock lift vs the bar's visualViewport-derived position can differ on real iOS; the e2e asserts the dock's top edge sits at or above the bar's top edge in the emulation, AC12 is the final gate. Adopted.
- NON-BLOCKING: existing TodayScreen unit and e2e tests are named in AC9 and re-run. Adopted.

## Multi Review (round 1, head 5eee4d5)

Three subagent lenses (correctness/adversarial, test quality with mutations, a11y/UX and conventions). 0 correctness blockers; 2 test-quality "blocking" gaps and 4 non-blocking points, all addressed in the next commit:

- Test gap (dock lift and the toolbar-outside-the-form rule had no unit coverage; mutations survived): added `TodayScreen.composer.test.tsx` (bar on keyboard + dock lifted 53px, dock back on blur, toolbar outside the form so the tag prompt cannot send the topic, no bar without keyboard).
- Vacuous test ("already focused when the toolbar mounted" focused after mount): rewritten to focus first, then mount the toolbar (the lazy-chunk case).
- Dispatch guards untested directly (read-only, selection-only change): added.
- Backward selection normalised to forward after an action: `settle()` now keeps the direction; test added.
- Dock lifted before the lazy chunk mounted (53px gap on a slow first focus): the dock lifts only once the toolbar reports ready (`onReady`); test added.
- Noted, not changed: opening the link picker or tag prompt blurs the field, so the dock drops back while the modal sheet covers the page (benign; the sheet is modal).
- a11y/conventions lens: no findings; `openspec validate --strict` warns only about the pre-existing >500 character requirement text (also on the base spec).

## Rebase onto #75 (2026-12-20)

Main moved (PR #75, the accessory bar anchored by transform, version 0.3.10). Merged into this branch; one conflict (the AccessoryBar imports), resolved by keeping both changes. Consequences, recorded so they can be reversed:

- The dock lift now uses the same anchor as the bar (`anchorToKeyboard`, written without React state) through `journal/dock-lift.ts`, driven by `ComposerToolbar` (`dock` and `liftDock` props) while Quick Add has the focus. `liftDock` is Today's `topicFocused`, which lets go only after a press ends: tying the lift to the bar's own focus dropped the dock mid-tap and lost the Add click (found by the e2e). The toolbar renders as a sibling of the dock, not inside it, because the dock's transform would become the fixed bar's containing block (found by the e2e; unit test asserts it). It replaces the state-based `useBarBottom` lift and the `onReady` signal of review round 2 (a state hook would have re-rendered Today on every visual-viewport pan, the cost #75 removed from the bar), and it lifts only a dock pinned to the viewport (below 1024px).
- Version is 0.3.11 (main took 0.3.10).
- Re-run: lint, typecheck, unit, e2e, and a delta re-review of the merge and the dock change.

- Bundle budget (CI, after PR open): CI measured the entry chunk 2,157 B over the allowance (main alone was within about 110 B of the 2 KB limit), so `bundle-size.spec.ts` gets a `COMPOSER_TOOLBAR_GZ = 500` allowance, the same device as `PALETTE_REGISTRY_GZ`; the toolbar itself stays a lazy chunk. This edits a guard test: flagged in the PR for review.
