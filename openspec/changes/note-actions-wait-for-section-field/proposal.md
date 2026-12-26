## Why

With a section field open and unsaved text in it, the note view still offered Delete note,
Move to…, the MOC links and "Add a note to this map". Deleting removed the file and left the
field's draft behind on the device with nothing to show it.

## What Changes

- While a section field is open, those actions wait and say why.

## Capabilities

### Modified Capabilities

- `read-view`: the note's own writes wait for an open section field.
