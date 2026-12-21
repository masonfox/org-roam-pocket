# Moving a note to another folder

Spec: `openspec/specs/sync-and-conflict` ("Note move", "Saves made before a move") and `openspec/specs/note-index` ("Moved notes keep their identity", "Folder list"). Design: `openspec/changes/move-note/design.md`.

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
