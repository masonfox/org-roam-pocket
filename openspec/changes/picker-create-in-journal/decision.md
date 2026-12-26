# Decision: picker-create-in-journal (t_8bef6df0)

Change: user-facing. Variant 1 approved by Mason (design card t_21404d31, PR #134). Disposition: proceed.

## Decisions

- **The open file is refused as Parent MOC**, not proven safe. Creating with a parent writes a line into the parent in the same commit; if that is the file a field is editing, its later Save meets a change it did not make and may end in conflict. Compared by file, so a heading or another view of it counts. All three fields pass it, Quick Add included (the day). The full note editor is unchanged.
- **Other notes with a kept draft on this device are still accepted as parents**, as on the New tab; the server's three-way merge decides when that draft is sent.
- **Dismissing the sheet while the create is in flight** creates the note without inserting a link, as in the note editor today.
- **Leaving the field while the create is in flight** (browser Back, or a tablet rotating across 1024 px in Quick Add) takes the sheet with it: the note is created and no link is inserted, as in the note editor. The modal blocks every in-app control and an open field pins its day, so only those two reach it. Accepted (review, non-blocking).
- **iOS keyboard after Create:** the create is a network round trip and iOS raises the keyboard only inside a tap, so the caret is restored but the keyboard may need one tap. Not verified on a device.

## Acceptance criteria

- AC1: "Create note" works in the section field, Add under and Quick Add, in place and full screen; the link lands at the cursor and typing continues after it.
- AC2: A duplicate title offers "Link to" and links the existing note.
- AC3: Cancel and Escape close only the sheet; nothing is inserted.
- AC4: Offline shows "Creating notes needs a connection"; the one-create-at-a-time claim is respected.
- AC5: The field's unsaved text and device draft are untouched.
- AC6: The file being written is refused as parent with a message.
- AC7: On a phone the sheet is above the keyboard and over the full-screen editor.

## Test plan

| AC | Verification |
|----|--------------|
| AC1 | `journal/create-from-picker.test.tsx` (each surface); `e2e/picker-create.spec.ts` |
| AC2 | unit "a duplicate title links the existing note"; e2e desktop |
| AC3 | unit Cancel and Escape; e2e desktop (real Escape) and phone Add under (Close) |
| AC4 | unit offline and claim tests; e2e phone Add under (offline) |
| AC5 | unit "the field keeps its text and draft"; e2e: the day file is unchanged until Save |
| AC6 | unit "refuses the open day as the parent" |
| AC7 | e2e WebKit iPhone full-screen flows (sheet bottom above the keyboard, Create and Close hit-tested) |
