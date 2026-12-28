## Context

`ComposerToolbar` already drives the editor's toolbar through a textarea adapter, and `EditorToolbar` picks the inline toolbar when no touch keyboard is in use. So desktop needs a mount point, not a new component.

## Decisions

- **Always visible, above the field**, as the note editor's. Showing it on first focus would move the field under the pointer. Cost: a desktop Today load now fetches the lazy toolbar chunk (and the editor code it shares) after first render; the entry chunk is unaffected. Touch devices still load it on first use.
- **Only `Mod-k` is bound.** `Mod-Enter` already sends and Alt-arrows move by word in a textarea. Tooltips name only the bound shortcut.
- **`[[` listens to the field's `input` events** in the lazy chunk and reuses `linkQueryAfterInput`, so paste never triggers it, as in the editor.
- **The adapter attaches in an effect, not a layout effect**, because the toolbar now precedes its field.
- **A failed chunk load renders no toolbar**, so a desktop Today load never depends on the chunk.

## Risks

- A textarea has no per-character geometry, so the picker opens as the centred dialog, not at the caret.
- Two toolbars named "Formatting" are on screen while the subtopic composer is open, each above its field.
