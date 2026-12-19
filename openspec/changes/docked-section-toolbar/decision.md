# Decision: docked-section-toolbar

Classification: `user-facing`

## Context

On a phone (iPhone Safari, notes.foxnas.net) the toolbar of an inline section edit is fixed to the keyboard while the card sits at its page position, so the bar covers the card's bottom edge and clips Save. Design card "org-roam-pocket: design a better home for the editing toolbar in the section-edit modal (design only) (t_feaea2ee)" compared four options (A docked in the card, B one footer row, C header strip, D Save in the header) from the source and recommended A.

## Decision

Mason decided on 2026-12-19 (comment on t_feaea2ee):

1. Option A: toolbar docked in the card directly under the text, Save and Cancel on their own row below, card height = visual viewport. No Safari-specific branch.
2. Keyboard down: the toolbar stays docked under the text (no floating bar for section edits).
3. Landscape (wide but short): one footer row, toolbar left, Cancel and Save right.
4. Tokens: the `tokens.css` set (`--raised`, `--sunken`, `--ink`, `--border`, `--accent`, `--on-accent`), no hex literals.
5. Save and Cancel are right-aligned with Save, the primary action, furthest right and Cancel immediately to its left.

Disposition: `proceed` (no Orca session in this pilot; the design was the reviewed proposal and Mason's decision is the approval; the code gets Multi Review by subagents, attested on the PR).

Choices made here (not in the design, recorded so they can be reversed):

- DOM order equals visual order: Cancel, then Save (no `row-reverse`). Tab goes text, the four toolbar buttons, Cancel, Save. Before, Save came before Cancel in the DOM. No focus behaviour depended on it (focus returns to the pencil after close; Enter in the text never submits); Escape in the toolbar still returns to the text.
- A field's other status lines (add-under reason, conflict, not-synced, draft failed) now sit between the text and the toolbar, so the toolbar and the action row stay one footer.
- "Keyboard up" means the visual viewport is at least 150px shorter than the layout viewport (the app's existing threshold), whatever the pointer. A coarse pointer with the keyboard down gets the in-page card with the docked toolbar; a fine pointer with no keyboard gets the inline toolbar above the field, as before.
- Landscape means at least 600px wide and at most 500px tall (layout viewport).
- OpenSpec: both deltas are MODIFIED, as the card asks, but `openspec/specs` is empty (nothing archived), so `openspec archive` would refuse them until the MVP change is archived; `openspec validate --strict` passes.

## Acceptance criteria

- AC1: On a phone, the section field's toolbar (role `toolbar`, name "Formatting", 4 actions) sits inside the card, after the text and before Cancel and Save, with the keyboard up and down; no bar is fixed to the keyboard for a section field.
- AC2: With the keyboard up, with and without a 46px form-bar gap, the card, text, toolbar, Cancel and Save are fully inside the area above the keyboard and the form bar (card top = `offsetTop` + 8, height = visual viewport - 16).
- AC3: Save is the rightmost action and Cancel is immediately to its left on one right-aligned row; DOM order equals visual order.
- AC4: Wide but short (landscape): toolbar left and Cancel and Save right on one row, above the keyboard, text at least 72px tall.
- AC5: The toolbar stays mounted when the text loses focus (tag prompt, link picker). Tab order is text, toolbar, Cancel, Save; Escape in the toolbar returns to the text.
- AC6: Offline the link button is left out and the other three share the row in equal columns; targets are at least 44px.
- AC7: A long text scrolls inside the field; the card, toolbar and Save do not move.
- AC8: Unchanged: the full-note editor's fixed accessory bar and the iPad and desktop inline toolbar above the field.
- AC9: Theme tokens only (no hex literals); the dark theme's Save uses the shared Button's accent and on-accent pairing with a measured contrast of at least 4.5:1.
- AC10: The existing axe and layout checks on 3 devices x 3 themes stay green with the field open; docs and screenshots are updated.
- AC11: Root version 0.2.1 → 0.2.2; no real note data (headings, link titles, UUIDs) in the diff, fixtures or screenshots.
- AC12: On a real iPhone (Mason): the keyboard, rotation and `offsetTop` jitter behave (device checklist in the handoff).

## Test plan

| AC | Verification |
| --- | --- |
| AC1 | Unit `apps/web/src/journal/SectionEditor.docked.test.tsx` › "the toolbar is inside the card, after the text and before Cancel and Save, keyboard up or down"; e2e `section-toolbar.spec.ts` › "phone: the toolbar is docked under the text, the card ends above the keyboard" (3 themes) and `inline-edit.spec.ts` › "T7 phone, keyboard up with and without the form bar…" (3 themes) |
| AC2 | e2e both specs above (keyboard 336, then + 46px form bar, bounding boxes inside the area above them); unit "keyboard up: the card is fixed to the visual viewport (offsetTop + 8, height - 16)" |
| AC3 | e2e `section-toolbar.spec.ts` › "phone: Save is the rightmost action…"; unit "Cancel comes before Save in the DOM…" |
| AC4 | e2e `section-toolbar.spec.ts` › "phone landscape: toolbar left, Cancel and Save right, one row above the keyboard" |
| AC5 | e2e "the toolbar stays mounted while the tag prompt has the focus, and docks with the keyboard down", "Tab goes text, the four toolbar buttons, Cancel, Save; Escape…"; unit "stays mounted when the text loses the focus" |
| AC6 | Unit `DockedToolbar` › "four equal columns, 44px targets…" and "offline: the link button is left out and three equal columns remain" |
| AC7 | e2e "phone: long text scrolls inside the field; the toolbar and the actions never move" |
| AC8 | Existing `AccessoryBar.test.tsx`, `EditorScreen.test.tsx`; e2e "desktop: the inline toolbar sits above the field" (3 themes); unit "a desktop… keeps the inline toolbar above the field" |
| AC9 | `npm run hygiene` and `npm run lint` (no hex literals); contrast computed from `tokens.css` (dark Save 8.15:1), `npm run contrast`; the card uses `bg-raised`, `bg-sunken`, `border-border`, `bg-accent text-on-accent` through the shared Button |
| AC10 | `e2e/inline-edit.spec.ts` › "T7 a11y and layout, field open" (3 devices x 3 themes), `e2e/a11y.spec.ts`; screenshots regenerated with `T4_SHOTS=1` and `T7_SHOTS=1` |
| AC11 | `package.json` and `package-lock.json` root entries read 0.2.2; real-data grep of the added lines (card note) |
| AC12 | Manual, Mason, on a phone: Safari tab with the form bar; installed app; rotate to landscape; open the link picker and the tag prompt then close; type a long text and scroll. Expected: all of Save, Cancel and the toolbar visible above the keyboard, nothing jumps |

## Assumptions

- The browser's form bar is outside `visualViewport` (seen in Mason's screenshot: the bar sat above the autofill pill), so sizing from the visual viewport handles it. Not verifiable here.
- iOS `visualViewport.offsetTop` may jitter during keyboard animation; the card follows it on `resize` and `scroll`. Not verifiable here.
