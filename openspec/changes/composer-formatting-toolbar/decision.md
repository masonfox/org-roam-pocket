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
7. Version 0.3.9 → 0.3.10.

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
- AC11: Root version 0.3.10 in `package.json` and the root entries of `package-lock.json`; no real note data in the diff.
- AC12: On a real iPhone (Mason): bar above the keyboard in both fields, tapping buttons keeps the keyboard up, Quick Add field visible above the bar.

## Test plan

| AC | Verification |
| --- | --- |
| AC1 | e2e `today-composer.spec.ts` › "phone: Quick Add shows the formatting toolbar above the keyboard" (emulated keyboard; bar bottom edge at the keyboard top, field box above the bar); unit `ComposerToolbar.test.tsx` › "shows the bar while focused with the keyboard up" |
| AC2 | e2e › "phone: the subtopic field shows the toolbar and Add and Cancel scroll above it"; unit › same bar for the under field |
| AC3 | unit `textarea-view.test.ts` › "TODO cycles the first line and keeps the caret"; unit `ComposerToolbar.test.tsx` › "Toggle TODO in Quick Add"; e2e (Quick Add TODO tap) |
| AC4 | unit `textarea-view.test.ts` › "tag goes to the end of the first line from a body caret" ; `ComposerToolbar.test.tsx` › tag prompt flow |
| AC5 | unit `textarea-view.test.ts` › "list item on body and first line; no virtual heading leaks"; e2e › the sent request body for a list item entry |
| AC6 | unit `ComposerToolbar.test.tsx` › "link picker inserts at the caret" and "edit link when the caret is in a link" |
| AC7 | unit › "offline: no link button" |
| AC8 | unit › "no bar when unfocused / read-only / non-touch" |
| AC9 | existing `AccessoryBar.test.tsx`, `EditorScreen.test.tsx`, `SectionEditor.docked.test.tsx`, `today-composer.spec.ts`, `inline-edit.spec.ts`, `section-toolbar.spec.ts` stay green |
| AC10 | `e2e/bundle-size.spec.ts` (entry chunk) |
| AC11 | `package.json` / `package-lock.json` read 0.3.10; diff grep for real-data |
| AC12 | Manual, Mason, on iPhone: focus Quick Add, focus a subtopic field, tap each button; expected the bar sits on the keyboard, the keyboard stays up, field not covered; report what moved if not |

## Independent review

Verdict: **proceed** (subagent review of this revision; no escalation). Findings and dispositions:

- BLOCKING (fixed in the plan, task 1.3): `ACCESSORY_BAR_HEIGHT` lives in `AccessoryBar.tsx`, which imports CodeMirror; Today needs it for the dock offset. Move the constant to `keyboard.ts` (no CodeMirror) and re-export it from `AccessoryBar.tsx`.
- NON-BLOCKING: the virtual `* ` prefix is sound (uniform +2 offset; `enclosingHeading` always finds the heading, so `headingOnly` is not needed; comment in the adapter). Adopted.
- NON-BLOCKING: `coordsAtPos` has no textarea equivalent; the adapter returns null (the picker is a sheet on a phone; the anchor is optional). A unit test asserts the picker opens with a null anchor. Adopted.
- NON-BLOCKING: dropping heading moves / new sibling mirrors the section field's precedent; recorded as an assumption (item 2) and called out in the PR body. Adopted.
- NON-BLOCKING risk: a static dock lift vs the bar's visualViewport-derived position can differ on real iOS; the e2e asserts the dock's top edge sits at or above the bar's top edge in the emulation, AC12 is the final gate. Adopted.
- NON-BLOCKING: existing TodayScreen unit and e2e tests are named in AC9 and re-run. Adopted.
