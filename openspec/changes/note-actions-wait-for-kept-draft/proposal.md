## Why

A section field or the note's editor can close keeping its draft (not synced, conflict).
"Move to…" waited then, but Delete note and the MOC links did not, so deleting removed the
file and left the draft orphaned on the device.

## What Changes

- Delete note and the MOC link actions wait for the same states as "Move to…", with its reason.
- After a heading is moved, deleted or restored by Undo, the note view reads the server's copy
  again.

## Capabilities

### Modified Capabilities

- `read-view`: one wait, and one reason, for the note's own writes.
