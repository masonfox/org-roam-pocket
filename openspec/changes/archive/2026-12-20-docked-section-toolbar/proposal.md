# Proposal: docked-section-toolbar

## Why

On an iPhone in Safari, the toolbar (Insert link, List item, Toggle TODO, Add tag) of an inline section edit is fixed to the keyboard, while the card is an in-flow block at its page position. The bar lands wherever the keyboard is and covers whatever is there: Save, with Cancel squeezed beside it. Safari's own form bar (up/down/done, autofill) sits in the same area and cannot be removed by the page.

## What Changes

- On a phone, the section field's toolbar sits inside the card, directly under the text, in equal-width columns; Save and Cancel share their own row below it. Offline, the link button is left out and the other three share the row.
- While the keyboard is up the card is fixed over an in-flow slot of its old height, and its height is the visual viewport's (top = `offsetTop` + safe area + 8px, height = visual viewport height - 16px). The browser's form bar is outside the visual viewport, so the same arithmetic holds with it (Safari tab) or without it (installed app). No browser-specific branch.
- With the keyboard down, the card is in the page and the toolbar stays docked under the text (no floating bar for section edits).
- Wide but short (landscape, at least 600px wide and at most 500px tall): one footer row, toolbar on the left, Cancel and Save on the right.
- The text field takes the leftover height (at least 72px) and scrolls inside the card; the toolbar and the actions row never move.
- Save and Cancel are right-aligned with Save, the primary action, furthest right and Cancel immediately to its left. The DOM order is the visual order (Cancel, then Save), so Tab reaches them in the order they read.
- The docked toolbar stays mounted when the text loses focus (the link picker and tag prompt open over it).
- Unchanged: the full-note editor's accessory bar fixed on the keyboard; the iPad and desktop inline toolbar above the field (no on-screen keyboard).
- Root version 0.2.1 → 0.2.2.

## Capabilities

### Modified Capabilities

- `note-editor`: "Bar follows the keyboard" is scoped to the full-note editor; a section field's toolbar sits in the card.
- `journal-today`: "Edit a heading in place" adds the Save/Cancel placement and the scenarios "Save and Cancel reachable with the keyboard open" and "Landscape". The section field is also used on a note's read view (the same component).

## Impact

- `apps/web/src/journal/SectionEditor.tsx` (card layout, fixed-while-keyboard-up with a slot, actions row), `apps/web/src/editor/{DockedToolbar.tsx,EditorToolbar.tsx,useEditorToolbar.ts,keyboard.ts,AccessoryBar.tsx,setup.ts}`.
- Tests: unit tests for the hook and the docked toolbar, `e2e/section-toolbar.spec.ts`, `e2e/inline-edit.spec.ts`, a shared `e2e/keyboard-emulation.ts`.
- `docs/inline-edit.md`, regenerated screenshots (`T4_SHOTS=1`, `T7_SHOTS=1`).
- No API, data or design-token changes. Not verifiable here: the real iOS keyboard, rotation and `offsetTop` jitter (device pass).
