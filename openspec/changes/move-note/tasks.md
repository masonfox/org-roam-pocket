# Tasks

## 1. API (build 1/2, this PR)

- [x] 1.1 `commitMessage` verb `MOVE`; `CommitFile.renameFrom` in `createCommit` (same blob, new path, bytes never decoded)
- [x] 1.2 `NotesRepo.moveNote(path, folder, {baseRev?, device})` and `moveDestination` (folder syntax); refusals `changed`, `conflicted`, `no-folder`, `exists`, `ignored`, `unchanged`; tests
- [x] 1.3 `POST /api/notes/:id/move`: 403 writes disabled, 503 blocked, 404 unknown, 400 heading/root/bad folder, 404 folder missing, 409 exists/conflicted/changed, 200 unchanged, 200 moved with `type {from,to}`; index refreshed after; api tests
- [x] 1.4 `GET /api/folders` (`NotesRepo.foldersAt`); test
- [x] 1.5 `baseTextAt`: a save from before a move merges into the moved file; tests (merge, and conflict at the new path)
- [x] 1.6 Docs (`docs/`, README API list if any), fold the delta specs into `openspec/specs/{sync-and-conflict,note-index}`, version bump, conformance, hygiene, lint, typecheck, unit

## 2. Design gate (blocks 3)

- [x] 2.1 Mockup: 2-3 variants + recommendation, with long names, deep nesting, unavailable and offline states; card parked blocked until `DECISION:`

## 3. Web (build 2/2, after the gate)

- [x] 3.1 `OverflowMenu`: Move to… item (disabled offline and with an unsynced draft, with the reason); test
- [x] 3.2 `api/client.ts` `moveNote` and `listFolders`; move sheet with folder picker (current folder disabled, type-change warning, error states); tests
- [x] 3.3 `NoteScreen`: flow, toast with Undo, refresh of the open note's path; drafts keyed by id keep working; tests
- [x] 3.4 `read-view` delta spec folded into `openspec/specs/read-view`; docs; version stays 0.6.0 (one feature, one minor). No new screenshot suite: the approved mockups are in `docs/design/move-note/` and the states are tested and QA-walked
