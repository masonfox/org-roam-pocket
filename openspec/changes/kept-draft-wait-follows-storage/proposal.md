## Why

Two gaps in the wait on a kept draft. The notice and the wait stayed after the draft was removed
from storage (a confirmed push). And a draft kept by another view of the same file (a heading
node's own view, or the file's) did not make the note's actions wait, so "Delete note" could
orphan it.

## What Changes

- The wait ends when the draft leaves storage, and the note is read again.
- "Move to…", "Delete note" and the MOC links also wait on a draft another view of the file
  keeps. A notice says so and offers "Open it".
- An open "Move to…" sheet closes on any wait reason, not only an open section field.

## Capabilities

### Modified Capabilities

- `read-view`: two requirements added beside "Note actions wait for unsettled text".

## Impact

`apps/web` only. No API, note format or storage format change.
