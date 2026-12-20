# Inline edit

Edit one section of a note without leaving the page. It works on Today and on
every note (plain notes and maps).

## What you see

- Every heading has two controls: the **pencil** (Edit “heading”) and
  **add under** (Add under “heading”). On a note they are the two halves of one
  pill (`IconButtonGroup`). On Today (redesign, 2026-12-20) they are ghost
  icons pinned in a fixed right-hand column of the row (`RowActions`: about 55%
  opacity, no pill, each 44 by 44 px with a 4 px gap), and add under is an
  indent arrow, not a plus. See `docs/today-redesign.md`.
- The pencil opens a field holding that section's raw text, heading line
  included, with the cursor at the end of the heading line. Save writes the section back; every other byte of the note stays.
- The plus opens a field for a new subtopic. The first line is its heading and
  further lines are its text. It goes after the last line under the heading,
  after any nested subheadings. On a map, the `* Notes` heading takes the new
  subtopic and its pill sits beside the title and count.
- The field has the shared toolbar: **Insert link**, **List item**, **Toggle
  TODO**, **Add tag**. Heading promote, demote and new-sibling actions are left
  out so a section edit cannot change the outline. On a phone the toolbar is docked inside the field's card, directly under
  the text, in equal-width columns (offline the link button is left out and the
  other three share the row); on iPad and desktop (no on-screen keyboard) it is
  the inline toolbar above the field. Ctrl/Cmd-K opens the link picker.
- **Save and Cancel** are on their own row below the toolbar, right-aligned,
  with Save furthest right and Cancel just left of it (the same order in the
  tab order: text, toolbar, Cancel, Save).

## On a phone with the keyboard up

While the on-screen keyboard is up, the card is fixed over a slot of its old
height (so the page does not jump) and its height is the visual viewport's, so
the text, the toolbar, Cancel and Save are all in view above the keyboard.
Safari's own form bar (up/down/done and autofill) is outside the visual
viewport as well, so the same layout holds with it (a Safari tab) and without
it (an installed app); there is no browser-specific code. A long text scrolls
inside the field while the toolbar and the buttons stay put. With the keyboard
down the card is back in the page and the toolbar stays docked under the text.
Held wide but short (landscape) the toolbar is on the left and Cancel and Save
on the right of one footer row. The full-note editor keeps its accessory bar
fixed on the keyboard.

## When a control waits

On a note, both halves of the pill disable and dim while the app is offline
(v1 has no offline queue for notes; Today still queues), while another field is
open or saving, while the note shows a cached copy, while a kept section draft
is waiting (for example after a save that is not synced), or while a draft the
note's own editor keeps waits on this device (that draft outranks the section
controls: open the note editor to resolve it). Offline, the note view says a connection is needed and that
nothing typed is queued.

## Keyboard and screen reader

- The field is named “Edit “heading”” or “Add under heading”.
- Add-under reasons (empty heading, a line the file format cannot hold) are in
  a `role="status"` line and are announced.
- After Save or Cancel, focus returns to the button that opened the field (pencil or plus). The e2e covers the pencil path; the plus path is covered in the unit tests.
- With a hardware keyboard, Tab reaches the toolbar after the text, then Cancel, then Save; Escape in the toolbar returns to the text, and Escape also cancels the link picker.

## Tests

| What                                                                                                         | Where                                  |
| ------------------------------------------------------------------------------------------------------------ | -------------------------------------- |
| Splice and append round-trip, 6 injected regressions caught                                                  | `packages/org` round-trip harness (T5) |
| Today field with toolbar, tag prompt does not save the field                                                 | `apps/web/e2e/section-toolbar.spec.ts` |
| Note pill per heading, Add under, map Notes                                                                  | `apps/web/e2e/note-sections.spec.ts`   |
| The whole feature: toolbar, axe and layout with the field open on 3 devices x 3 themes, cancel, save         | `apps/web/e2e/inline-edit.spec.ts`     |
| Docked toolbar: card above the keyboard with and without the form bar, landscape, Save rightmost, Tab/Escape | `apps/web/e2e/section-toolbar.spec.ts` |

Run one: `npm run e2e -w @org-roam-pocket/web -- e2e/inline-edit.spec.ts`.

## Screenshots

`docs/screenshots/t0-icon-button` (pill), `t2-note-sections` (note view),
`t4-section-toolbar` (Today field: phone with the keyboard up, with the form bar, landscape),
`t7-inline-edit` (field open with toolbar, phone/iPad/desktop x light/sepia/dark, and the
phone with the keyboard up, with and without the form bar). Regenerate with
`T4_SHOTS=1 npx playwright test e2e/section-toolbar.spec.ts` and
`T7_SHOTS=1 npx playwright test e2e/inline-edit.spec.ts` from `apps/web`.
The keyboard and the form bar in them are grey blocks, not a capture of iOS.

## Not verified on a real device

Real phone taps, the real iOS keyboard, rotation and `visualViewport.offsetTop`
jitter: the keyboard and the form bar are emulated through `visualViewport` in the
tests. Check on a phone: a Safari tab with the form bar, the installed app,
rotate to landscape, open the link picker and the tag prompt and close them,
and type a long text.
