## Why

In Today's section fields, Add under and Quick Add, choosing "Create note “q”" in the link picker answers "Create the note first, then link it here". The note editor already creates the note and links it; `link-picker` "No match offers creation" makes no exception for these fields.

Design: draft PR #134, `docs/design/picker-create-capture/`, **variant 1** (reuse the New note sheet; no body, no API change), approved by Mason.

## What Changes

- The three fields open the existing New note sheet from the picker and insert the link at the cursor.
- The note editor, section field and composer toolbar share one hook, `useCreateFromPicker`.
- From a field, the file being written is refused as the new note's Parent MOC.
- The New note sheet sits on the phone keyboard, as the link picker does.
- A dropped connection no longer closes the picker while the sheet is over it.

## Non-goals

No body field, no API change, no version bump. The full note editor's create flow keeps its behaviour, apart from the sheet sitting on the keyboard.
