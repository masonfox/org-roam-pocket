# note-actions-wait-for-section-field (t_25ee1d34)

Base: `bfdc902d` (main).

## Reproduced before the fix

Built app, real API, temporary git remote, 1280px and 390px. A section field was open with
typed text, not saved. Every "…" item was enabled.

- Delete note: the note was deleted, the field closed, the typed text was not in the remote
  and its draft stayed on the device. After Undo, reopening the note offered the draft in
  Edit. Without Undo nothing shows it.
- Move to…, Choose a different MOC, Add a note to this map: the write went through; the
  field and draft stayed, and Save afterwards still worked. Nothing was lost in these runs.

## Decision

All of them wait, as Move already does for other unsynced text, whether or not anything was
typed yet. Each action keeps its own sentence, as offline does.

The Move sheet and MOC picker load on first use, so a field can be opened between the menu
tap and the sheet. Opening a field drops them; nothing is sent from under an open field
(`NoteScreen.fieldWait.test.tsx` "chosen just before a field opens").

Also fixed, found by QA and present on `main` before this change: after a section field's
Save, Delete note and the MOC links answered "This note is still saving" until a reload, because
the screen never read its verified copy again. It now does when the field closes, so AC3 holds
after Save as well as Cancel.

Not changed: after a field closes with its draft kept (Not synced, conflict), Move waits but
Delete and the MOC links do not. That is a separate gap, followed up on its own card.

## Acceptance criteria

- AC1: With a section field open, Move to…, Delete note and the MOC link actions are
  disabled with a reason and open nothing.
- AC2: "Add a note to this map" is disabled with a reason.
- AC3: Once the field is closed they all work.

## Test plan

| Criterion | Verification |
|---|---|
| AC1 | `NoteScreen.fieldWait.test.tsx` "give the reason and open nothing" |
| AC2 | `NoteScreen.fieldWait.test.tsx` "Add a note to this map waits too" |
| AC3 | `NoteScreen.fieldWait.test.tsx` "they work again once the field is closed" and the map test |
