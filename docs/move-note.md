# Moving a note to another folder

Spec: `openspec/specs/sync-and-conflict` ("Note move", "Saves made before a move") and `openspec/specs/note-index` ("Moved notes keep their identity", "Folder list"). Design: `openspec/changes/archive/2026-12-22-move-note/design.md`.

## What a move is

A move renames the note's file into another folder of the notes repository as one commit, `#pocket: MOVE <file> - <time>`, pushed like every other write. Git sees a 100% rename: the bytes, the `:ID:` and every property are exactly as they were, and the file name does not change. Links point at IDs, so none of them change. Emacs sees a rename on its next pull.

## API

`POST /api/notes/:id/move` with `{ "folder": "maps", "baseRev": "<optional commit>", "device": "<optional>" }`. `folder` is relative to the notes root; `""` is the root itself.

| Answer           | Meaning                                                                                                                                               |
| ---------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------- |
| 200 `moved`      | Done and pushed. `from`, `to`, `rev`, and `type {from, to}` (see below).                                                                              |
| 200 `unchanged`  | Already in that folder; no commit.                                                                                                                    |
| 400              | Root note, a heading, a malformed `baseRev`, or a folder that is absolute, has `..`, `.`, empty or hidden segments (`.git` included), or backslashes. |
| 403              | Writes are disabled.                                                                                                                                  |
| 404              | Unknown note, or `folder-not-found`: folders are never created.                                                                                       |
| 409 `exists`     | A file of that name (any capitals) is already in the folder; nothing is overwritten.                                                                  |
| 409 `conflicted` | An unresolved sync conflict names the note; resolve it first.                                                                                         |
| 409 `changed`    | The file is no longer where the index put it (moved, renamed or deleted elsewhere).                                                                   |
| 502 / 503 / 504  | Remote unreachable / busy or blocked / unconfirmed, as for creating a note.                                                                           |

`GET /api/folders` returns `{ rev, folders }`: every directory that holds a file, parents included, sorted, hidden directories left out. The notes root is not listed. An empty directory cannot exist in git, so it is not offered.

## Type follows the top-level folder

A note's type (journal, person, moc, literature, note) comes from its file tag, else from its top-level directory (`journal`, `people`, `maps`, `literature`, `permanent`). Moving an untagged note from `permanent/` into `maps/` therefore makes it a MOC in the app. The file's bytes are untouched; the answer's `type` says what changed so the UI can warn first.

## Saves made before a move

A draft, or any save, based on a commit from before the move still lands: the server takes the merge base from the path git sees the file renamed from. Without that the moved file would look new and the save would conflict.

## Not included

Creating, renaming or deleting folders, renaming the file, moving several notes, moving the root note, and a move queued while offline.

## In the app

The note header's "…" menu has **Move to…** after the MOC actions (not for the root note). It opens a sheet (design variant B, approved on card t_41271d9f; mockups in `docs/design/move-note/`):

- a search field (it has the focus) and the folders from `GET /api/folders`, "Notes root" first; each row shows the folder name with its parent path below it. The note's own folder is listed, disabled, marked "Current";
- choosing a folder only selects it. The primary button names it ("Move to archive") and the line above it shows the file's new path;
- when the destination's top-level folder changes the note's type (for instance `permanent` to `maps` makes it a MOC) the sheet says so first. The move is still allowed and no tags are rewritten;
- after a move the sheet closes and a toast "Moved to <folder>" offers **Undo** for 4 seconds (a second move back). The open note stays open and is read again, so its path is current;
- a refusal keeps the sheet open with the server's own message: a taken name adds "Pick another folder."; a folder that is gone clears the choice and refreshes the list; conflict, busy, unreachable and unknown outcomes show their messages.

The item is disabled, with the reason under the menu, while the device is offline ("Moving needs a connection."), while it holds an unsynced draft of the note ("Sync your changes before moving this note.") and while the note is in conflict. Code: `apps/web/src/move/` (`useMoveNote` the action, `MoveSheet` the picker, `folders` the pure helpers); `NoteScreen` adds the item and the sheet.

The entry chunk carries only the menu item and its reasons; the sheet, the write and the toast are one lazy chunk (`MoveController`), requested the first time "Move to…" is chosen. `apps/web/e2e/bundle-allowances/move-note.json` has the measured allowance.
