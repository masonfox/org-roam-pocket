# Proposal

## Why

A note's folder is the only way to file it, and the app can create a note but never re-file one: fixing a note that landed in the wrong folder means leaving for Emacs or git. Moving belongs in the app, and it must be safe: the note keeps its `:ID:` (links by ID keep working), its bytes and its history of edits.

## What Changes

- New endpoint `POST /api/notes/:id/move` (body `folder`, optional `baseRev`, `device`). It renames the note's file into `folder` ('' is the notes root) as one pushed commit `#pocket: MOVE <file> - <time>`, through the create path's machinery (`NotesRepo.moveNote`), so sync, push, retries and the Not synced flow behave as for other writes. The blob is renamed, never decoded: content, `:ID:`, properties and line endings are byte for byte unchanged.
- Refusals write nothing and say why: unknown note 404; a heading node or the root note 400; a folder that is not a plain directory of the notes (absolute, `..`, `.git`, any hidden directory, backslashes) 400; a folder that is not in the notes 404 (folders are never created); a file with the same name (any capitals) already in the folder 409 (never overwritten); the note has an open sync conflict 409; the file is no longer where the index put it 409; writes disabled 403; checkout blocked 503; remote unreachable 502.
- A move into the folder the note is already in answers 200 `unchanged` with no commit and no network.
- New endpoint `GET /api/folders`: the folders of the notes at the index's commit that a note can be moved into (every directory that holds a file, parents included, hidden ones left out).
- A save made before a move (a draft or a queued save whose `baseRev` predates the move) still merges into the moved file: the server finds the file's old path from git's rename between `baseRev` and HEAD for the three-way base.
- UI (after the design gate): the note header's "…" menu gains **Move to…**, opening a sheet with a folder picker, a success toast, and the collision and error states. See `design.md` (UI section) and the approved mockup in `decision.md`.

## Capabilities

### Modified Capabilities
- `sync-and-conflict`: a note move is a one-file rename commit; refusals; a conflicted note is not moved; a save from before a move merges into the moved file.
- `note-index`: moving keeps the node's ID and links; the file and, when no tag decides it, the derived type follow the new path; the folder list.
- `read-view`: the "…" menu holds Move to… (UI build, after the design gate).

## Impact

- `apps/api/src/server.ts`, `apps/api/src/git/repo.ts` (`moveNote`, `foldersAt`, rename-aware save base, `CommitFile.renameFrom`), `apps/api/src/git/message.ts` (`MOVE` verb), tests, `openspec/specs/{sync-and-conflict,note-index,read-view}`, docs. Web files in the UI build.
- Stacked on `delete-note` (#92): both extend `createCommit`'s file list and the note routes.
- Non-goals: creating folders, renaming or deleting folders, renaming the file (the file name is kept), moving several notes at once, moving headings, rewriting links or `#+parent` (they are by ID and do not change), a queued offline move, moving the root note.
