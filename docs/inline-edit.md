# Inline edit

Edit one section of a note without leaving the page. It works on Today and on
every note (plain notes and maps).

## What you see

- Every heading has one pill with two halves: the **pencil** (Edit “heading”)
  and the **plus** (Add under “heading”). Today and the note view share the
  same pill component (`IconButtonGroup`).
- The pencil opens a field holding that section's raw text, heading line
  included, with the cursor at the end of the heading line. Save writes the section back; every other byte of the note stays.
- The plus opens a field for a new subtopic. The first line is its heading and
  further lines are its text. It goes after the last line under the heading,
  after any nested subheadings. On a map, the `* Notes` heading takes the new
  subtopic and its pill sits beside the title and count.
- The field has the shared toolbar: **Insert link**, **List item**, **Toggle
  TODO**, **Add tag**. Heading promote, demote and new-sibling actions are left
  out so a section edit cannot change the outline. On a phone it is the accessory bar fixed on the keyboard; on iPad
  and desktop it is the inline toolbar above the field. Ctrl/Cmd-K opens the
  link picker.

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
- With a hardware keyboard, Tab reaches the toolbar and Escape returns to the text; Escape also cancels the link picker.

## Tests

| What                                                                                                 | Where                                  |
| ---------------------------------------------------------------------------------------------------- | -------------------------------------- |
| Splice and append round-trip, 6 injected regressions caught                                          | `packages/org` round-trip harness (T5) |
| Today field with toolbar, tag prompt does not save the field                                         | `apps/web/e2e/section-toolbar.spec.ts` |
| Note pill per heading, Add under, map Notes                                                          | `apps/web/e2e/note-sections.spec.ts`   |
| The whole feature: toolbar, axe and layout with the field open on 3 devices x 3 themes, cancel, save | `apps/web/e2e/inline-edit.spec.ts`     |

Run one: `npm run e2e -w @org-roam-pocket/web -- e2e/inline-edit.spec.ts`.

## Screenshots

`docs/screenshots/t0-icon-button` (pill), `t2-note-sections` (note view),
`t4-section-toolbar` (Today field), `t7-inline-edit` (field open with toolbar,
phone/iPad/desktop x light/sepia/dark). Regenerate the last with
`T7_SHOTS=1 npx playwright test e2e/inline-edit.spec.ts` from `apps/web`.

## Not verified on a real device

Real phone taps and the real iOS keyboard: the keyboard is emulated through
`visualViewport` in the tests.
