## Why

On a phone the Today composer and the section editor change size when tapped: the composer jumps from one row to three while its toolbar mounts, and the section editor is a further-indented card of three nested boxes.

## What Changes

- Quick Add is one pill with send inside; its height follows its text (1 to 6 rows), never the focus.
- A section is edited in its own place, indent and type; a rule at its left is the only chrome.
- On a phone one accessory bar, with chip actions, serves the composers and the section field; the field's Cancel and Save are at its end.
- The subtopic composer's height now follows its content (2 to 6 rows). Its layout is unchanged (follow-up).

## Capabilities

### Modified Capabilities

- `journal-today`: composer look and section editing.
- `note-editor`: where the bar sits for a section field.
- `theming-and-tokens`: composer radius.

## Impact

`apps/web` only. No API, data or save-flow change. `DockedToolbar` and the fixed-card mode are removed.
