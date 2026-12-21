# Proposal

## Why

A note can be created, edited and linked from the app but never deleted; removing one means leaving for Emacs or git. Deleting belongs in the app, behind a deliberate step, since it is the one action that removes a user's file.

## What Changes

- The note header's "…" menu gains **Delete note**, last in the list and styled as destructive. It is shown for every note except the root note.
- Choosing it opens a confirmation naming the note ("Delete <title>?"), saying how many notes link to it, and offering Delete and Cancel (Cancel has focus).
- Delete commits the file's removal through the same git path as every other write (`#pocket: DELETE <file> - <time>`), then returns to the previous screen with the toast "Deleted <title>" and Undo for 4 seconds, as link creation does. Undo restores the file's text at its path.
- New endpoint `POST /api/notes/:id/delete` (body `baseRev`, `device`). It refuses with 409 when the note changed after `baseRev`, so a note is never deleted over edits the user has not seen.
- Online only: while offline the menu item is disabled with the reason in the menu's note. No delete is queued.
- Links to a deleted note are not rewritten; they render in the existing "missing" style. The confirmation's link count warns of this.

## Capabilities

### Modified Capabilities
- `read-view`: the "…" menu holds Delete note; the confirmation and the post-delete toast.
- `sync-and-conflict`: a note delete is a one-file commit; it is refused when the note changed since the revision the user saw.

## Impact

- `apps/api/src/server.ts`, `apps/api/src/git/repo.ts` (delete commit), `apps/web/src/api/client.ts`, `apps/web/src/read/NoteScreen.tsx`, a new confirm dialog, tests, `openspec/specs/{read-view,sync-and-conflict}`.
- Non-goals: bulk delete, a trash/archive folder (git history is the recovery path), rewriting or removing links to the deleted note, queued offline deletes, deleting from Find or MOC lists, deleting headings (only whole notes).
