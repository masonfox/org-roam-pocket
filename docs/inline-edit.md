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
- The field has the shared toolbar, the same actions as everywhere: **Insert
  link**, **H−**, **H+**, **New sibling heading**, **List item**, **Toggle
  TODO**, **Add tag**, **Bold**, **Italic**, **Block quote**. It is one row that
  scrolls sideways and fades where there is more; Cancel, Save (or Add) and Full
  screen do not scroll. On a phone it is a row of chips in a bar at the bottom
  of the screen (offline the link chip is left out); on iPad and desktop (no
  on-screen keyboard) it is the inline toolbar above the field. Ctrl/Cmd-K opens
  the link picker.
- Saving writes exactly what the field shows, so the heading actions change the
  outline. **New sibling heading** goes after the heading's own text: children,
  which the field does not show, then belong to the new sibling.
- Under **Add under** (and in Today's composers) the first line is the new
  heading. Its level is set when it is added, so H− and H+ on that line only say
  so; on later lines they work. A later line may be a heading at that level or
  deeper, or part of a whole `#+begin_quote` block; anything else that would
  change the outline is refused with its reason.
- **Bold** and **Italic** wrap the selection (`*text*`, `/text/`), or insert the
  pair with the cursor inside; pressed again they unwrap. **Block quote** puts
  `#+begin_quote` and `#+end_quote` around the selected lines, or removes them.
- The field sits in the section's own place, at its indent and in its type,
  with the stars in the margin and a rule at its left.
- **Cancel and Save** are at the end of the phone's bar, Save furthest right;
  on a wide screen they follow the text. The tab order is text, toolbar,
  Cancel, Save.

## On a phone with the keyboard up

The field grows with its text and the page scrolls; the bar is fixed on the
keyboard, so the toolbar, Cancel and Save stay in view and the cursor line stays
above them. With the keyboard down the bar rests on the tab bar. Focus never
changes the field's size. The full-note editor keeps its own accessory bar.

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

| What                                                                                                 | Where                                  |
| ---------------------------------------------------------------------------------------------------- | -------------------------------------- |
| Splice and append round-trip, 6 injected regressions caught                                          | `packages/org` round-trip harness (T5) |
| Today field with toolbar, tag prompt does not save the field                                         | `apps/web/e2e/section-toolbar.spec.ts` |
| Note pill per heading, Add under, map Notes                                                          | `apps/web/e2e/note-sections.spec.ts`   |
| The whole feature: toolbar, axe and layout with the field open on 3 devices x 3 themes, cancel, save | `apps/web/e2e/inline-edit.spec.ts`     |
| Edited in place, the bar with the keyboard up and down, landscape, Save rightmost, Tab/Escape        | `apps/web/e2e/section-toolbar.spec.ts` |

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
