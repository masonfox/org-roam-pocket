## Why

The only way to delete a heading today is to open its section field, clear it and save. That removes the heading line and its own body and leaves its subheadings behind, where they fall under the previous heading. There is also no way to reorder headings without opening the whole file in the editor. Mason approved an interaction design for both on 2026-12-22 (`mockup.html` in this folder).

## What Changes

- Each heading keeps the edit pencil. A `⋯` button replaces the add-under control and holds Add under, Move up, Move down and Delete, on Today and in the Note view.
- Delete removes a heading's whole subtree, with Undo. It asks first when the subtree holds a heading with its own `:ID:`.
- Move reorders a heading's subtree among its siblings in a move mode that writes one save.
- A byte-exact write layer in `packages/org` for both, checked against Emacs.

Delivery is in two stacked pull requests: 0.12.0 is this spec and the write layer (no visible change); 0.12.1 is the UI.

## Capabilities

### New Capabilities

None.

### Modified Capabilities

- `journal-today`: section actions menu, subtree delete and move, move mode, offline and keyboard behaviour; the add-under control moves into the menu (C09).
- `read-view`: the Note view's heading controls, which no spec covered until now, including the same actions.

## Non-goals

- Promote and demote (changing a heading's level), and moving into another parent.
- Drag and drop.
- Rewriting links that pointed at a deleted heading.

## Impact

`packages/org` (new pure functions; `findHeadingIdDrawers` also returns each drawer's ID). No API, server, storage or dependency change.
