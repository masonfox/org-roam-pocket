## ADDED Requirements

### Requirement: Note move
The system SHALL move a note only on request, as a single commit that renames its file into another folder of the notes, through the same write path and push as other writes (subject `#pocket: MOVE <file> - <time>`). The commit SHALL rename the file's content unchanged: its bytes, `:ID:` and properties are untouched. The file name SHALL NOT change. The server SHALL write nothing and answer with a reason when: the note is unknown (404), is a heading or the root note (400); the folder is not a plain directory of the notes, or is `.git` or a hidden directory (400); the folder is not in the notes (404, never created); a file of that name, in any capitals, is already in the folder (409, never overwritten); the note has an unresolved conflict (409); the file is no longer at the path the index named (409); writes are disabled (403); the checkout is blocked (503); the remote cannot be reached (502). A move into the folder the note is already in SHALL succeed without a commit. A move SHALL NOT be queued while offline.

#### Scenario: Move commit
- **WHEN** the user moves `permanent/kale.org` into `maps`
- **THEN** one commit `#pocket: MOVE kale.org - <time>` renames it to `maps/kale.org` with identical content, and it syncs like any commit

#### Scenario: Same folder
- **WHEN** the note is already in the chosen folder
- **THEN** the server answers 200 `unchanged` and makes no commit

#### Scenario: Name already taken
- **WHEN** the folder already has `Kale.org` and the user moves `kale.org` into it
- **THEN** the server answers 409 `exists`, and neither file changes

#### Scenario: Folder missing or unsafe
- **WHEN** the folder is not in the notes, or is `../x`, an absolute path, `.git` or a hidden directory
- **THEN** the server answers 404 or 400 and nothing is created or written

#### Scenario: Note in conflict
- **WHEN** an unresolved conflict names the note's file
- **THEN** the server answers 409 `conflicted` with the conflict ids and the file stays where it is

### Requirement: Saves made before a move
The system SHALL merge a save whose `baseRev` predates a move of its file into the moved file, taking the three-way base from the path the file was renamed from, rather than treating the moved file as new.

#### Scenario: Draft from before the move
- **WHEN** a draft based on a revision before the move is saved after it
- **THEN** the save merges into the file at its new path with no conflict, and no file appears at the old path
