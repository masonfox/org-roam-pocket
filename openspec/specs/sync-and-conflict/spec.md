# sync-and-conflict Specification

## Purpose

Defines how the app keeps the notes repo in step with Emacs: pull, commit, fast-forward-only push, the one status vocabulary, and the conflict view and error state that appear when the two sides disagree or the push fails.

## Requirements

### Requirement: Fast-forward-only writes
The system SHALL write by fetching the remote, applying the change on top of the latest remote commit, committing, and pushing as a fast-forward, and SHALL NEVER force-push, reset the remote branch or rewrite published history.

#### Scenario: Remote moved since the last pull
- **WHEN** Emacs pushed a commit after the app's last pull and the app saves an edit to a different file
- **THEN** the app rebases onto the new remote commit, pushes as a fast-forward, and both commits remain in history

#### Scenario: Push is rejected
- **WHEN** the remote advances between rebase and push
- **THEN** the app repeats fetch and rebase up to three times before reporting Not synced

### Requirement: Commit identity and message
The system SHALL commit as a configured app identity (not the maintainer's account) with a message starting `#pocket: ` followed by `<VERB> <file name[, file name]> - <YYYY-MM-DD HH:MM AM/PM>`, mirroring the Emacs auto-commit format. The verb is `CREATE` when the commit creates a file (a file absent in its parent commit), also when it edits other files too, and `UPDATE` when it only edits.

#### Scenario: Message format
- **WHEN** a note named `sample_note.org` is saved at 9:41 AM on 2026-12-13
- **THEN** the commit message is `#pocket: UPDATE sample_note.org - 2026-12-13 09:41 AM`

#### Scenario: Message format for a created file
- **WHEN** a commit creates `sample_new.org` (a new note, a new journal day, a note created from a missing link or under a parent MOC, or Restore mine of a deleted note) at 9:41 AM on 2026-12-13, whatever other files it edits
- **THEN** the commit message starts `#pocket: CREATE sample_new.org` and ends ` - 2026-12-13 09:41 AM`, naming every file it writes as an `UPDATE` would

#### Scenario: Multi-file commit
- **WHEN** a link-to-MOC changes two files
- **THEN** both are in one commit whose message names both files

### Requirement: Pull on open and on a schedule
The system SHALL pull on app open, when the app returns to the foreground, and every 60 seconds while visible, then refresh the index and any open note.

#### Scenario: Emacs edit appears
- **WHEN** a note changed upstream and the app is open in Read mode on it
- **THEN** the view updates without user action within one pull cycle

### Requirement: One status vocabulary
The system SHALL show sync state as exactly one of Saved (a 6px muted-green dot and nothing more), Saving (during the commit and push), N queued (offline writes waiting, with count), Conflict (opens the conflict view) and Not synced (opens the error detail), the same everywhere it appears, except that in the desktop sidebar footer Saved also reads "All changes saved" (C37; code in conformance batch B6). Each state SHALL have its own glyph shape in its status colour, so no state is told apart by colour alone: Saved a filled dot, Saving an open ring, N queued a hollow ring, Conflict a diamond, Not synced a square. (C17; code in conformance batch B3.)

#### Scenario: Saved is quiet
- **WHEN** everything is synced
- **THEN** only a 6px dot in the muted-green `--status-saved` colour is shown (not gray, which reads as idle) and no text or banner, except in the desktop sidebar footer, which reads "● All changes saved" (C37)

#### Scenario: Glyph shape per state (C17)
- **WHEN** the status is Saving, N queued, Conflict or Not synced
- **THEN** its glyph is an open ring, a hollow ring, a diamond or a square respectively, beside its label, and Saved's is a filled dot

#### Scenario: Plain saves do not toast
- **WHEN** a save completes normally
- **THEN** no toast is shown

### Requirement: Merge before conflict
The system SHALL save an edit made against an older revision by applying it as a three-way merge against the latest remote text, and SHALL open the conflict view only when the merge cannot complete without choosing between overlapping changes.

#### Scenario: Disjoint changes merge
- **WHEN** the user edits one section and Emacs edited another section of the same file
- **THEN** both changes are kept in one merged file and no conflict is shown

#### Scenario: Overlapping changes
- **WHEN** both sides changed the same lines
- **THEN** nothing is pushed and the conflict view opens

### Requirement: Conflict view
The system SHALL show a full-screen conflict view headed "This note changed in <other side> while you were editing" and naming the note in the line under the headline, offering "Changed section" and "Whole file" views and the actions "Merge by hand", "Keep mine" and "Keep <other side>". "Keep mine" SHALL be the primary action. (C36, Mason's decision on 2026-12-17: a recorded exception to the design, which makes "Merge by hand" primary.)

#### Scenario: Keep mine is the primary action (C36)
- **WHEN** the conflict view is open
- **THEN** "Keep mine" is styled as the primary action and "Merge by hand" and "Keep <other side>" as secondary actions
- **AND** the actions sit in a bottom dock: "Keep mine" first as a full-width primary pill, then "Merge by hand" and "Keep <other side>" as secondary pills, half width each when both fit on one row and one per row otherwise (the design has "Merge by hand" in the primary place; this layout keeps the decision above)

#### Scenario: Conflict view layout (C36)
- **WHEN** the conflict view is open
- **THEN** the headline is in the display serif with a muted serif line under it naming the note, each side is a card whose header row has the side label ("Your edit · Browser", "Emacs · desktop") at the left and its time ("saved 9:39", "pushed 9:41", 24-hour) at the right, and each line that differs from the other side has "+" in a gutter on an accent tint, so the change is not shown by colour alone

#### Scenario: Both versions kept
- **WHEN** the conflict view is open
- **THEN** both full versions are kept on disk in the data volume until the user chooses, and are not committed

#### Scenario: Keep mine
- **WHEN** the user taps "Keep mine"
- **THEN** their version is committed on top of the latest remote and pushed, and the remote side's text is retained only in history

#### Scenario: Keep the other side
- **WHEN** the user taps "Keep <other side>"
- **THEN** the draft is discarded after a 4-second Undo toast and the note shows the remote text

#### Scenario: Merge by hand
- **WHEN** the user taps "Merge by hand"
- **THEN** the editor opens with both versions marked, and Done is disabled until no conflict marker lines remain

### Requirement: Side labels come from the commit
The system SHALL label the sides from data: the user's side as "Your edit · <device>" with the device name taken from the browser (iPhone, iPad or Browser), and the other side from the remote commit's message tag, so `#desktop:` is shown as "Emacs · desktop", and SHALL NEVER hardcode a machine name.

#### Scenario: Emacs commit
- **WHEN** the conflicting commit message starts `#desktop:`
- **THEN** the other side is labeled "Emacs · desktop" with the commit time as "pushed 9:41"

#### Scenario: Unknown tag
- **WHEN** the commit message has a tag the app does not know, such as `#laptop:`
- **THEN** the label is "Emacs · laptop"

#### Scenario: No tag
- **WHEN** the commit message has no tag
- **THEN** the label is "Elsewhere"

### Requirement: Push failure state
The system SHALL show Not synced on a failed push, keep the committed work locally, retry on the next connection or on "Retry", and show the cause (rejected, authentication, network, repository unavailable) in the error detail.

#### Scenario: Error toast with retry
- **WHEN** a push fails
- **THEN** the toast "Couldn't push to the repo." with Retry appears above the tab bar for 4 seconds and the status changes to Not synced

#### Scenario: Error state on a screen
- **WHEN** the user opens Not synced
- **THEN** a detail screen explains in one plain sentence what failed, lists the files not yet pushed, and offers Retry now, and the status stays until a push succeeds

#### Scenario: Creates, links and resolutions are all or nothing
- **WHEN** a create, a link to a MOC or a conflict resolution ("Keep mine", "Merge by hand", "Restore mine") cannot be pushed
- **THEN** nothing is written and nothing is left unpushed, every file stays as it was, the refusal says nothing was created, linked or saved, and the user can try again; only an edit's save is kept locally as Not synced

### Requirement: Local state is never lost
The system SHALL keep unsynced commits and drafts until they are pushed or the user discards them, even across restarts of the app or the container.

#### Scenario: Container restart with an unpushed commit
- **WHEN** the container restarts while a commit is not pushed
- **THEN** the commit is pushed on the next start and the status returns to Saved

### Requirement: Concurrent writes
The system SHALL serialize its own writes through one queue so two requests never run git operations at once.

#### Scenario: Two quick saves
- **WHEN** two saves arrive within 100 ms
- **THEN** they are applied one after the other and both appear in history

### Requirement: Credentials stay out of sight
The system SHALL read the deploy key only from the mounted secret file, never log it or return it from any endpoint, and refuse to start writing if the file's mode is not 600.

#### Scenario: Key file too open
- **WHEN** the key file is group-readable
- **THEN** the app starts in read-only mode and the Settings tab shows "Writes disabled: key file permissions"

### Requirement: A task completion is a note save
The system SHALL make a task completion, and its Undo, through the same save as any note edit: the whole file text with the one heading's edit spliced into the text the task was read from, sent with that text's revision as its base. The commit SHALL use the standard message (`#pocket: UPDATE <file name> - <time>`) and device trailer, the fast-forward-only push, the three-way merge before conflict and the status vocabulary; an edit against an older revision SHALL be merged when the changes do not overlap and SHALL open a conflict when they do, with nothing committed and no draft written for the completion. Saving SHALL NOT need a new write route.

#### Scenario: Disjoint change elsewhere
- **WHEN** Emacs changed another section of the same file after the app loaded it, and the user completes a task
- **THEN** both changes are kept in one merged file and the completion succeeds without a conflict

#### Scenario: Overlapping change
- **WHEN** Emacs changed the same heading's lines after the app loaded it
- **THEN** nothing is committed for the completion, the conflict is recorded, the status shows Conflict, and the row shows the "Not completed" state of `tasks`

#### Scenario: Not synced
- **WHEN** the commit is made but the push fails
- **THEN** the status shows Not synced as for any save, and the row shows the task as completed

#### Scenario: Commit message
- **WHEN** a task in `sample_note.org` is completed at 9:41 AM on 2026-12-13
- **THEN** the commit message is `#pocket: UPDATE sample_note.org - 2026-12-13 09:41 AM`

### Requirement: Note deletion
The system SHALL delete a note only on request, as a single commit that removes its file, through the same write path and push as other writes. The request SHALL carry the revision the user saw, and the server SHALL refuse with 409 when the file differs between that revision and HEAD. The root note SHALL NOT be deletable. A delete SHALL NOT be queued while offline.

#### Scenario: Delete commit
- **WHEN** the user deletes "Kale" while online
- **THEN** one commit `#pocket: DELETE kale.org - <time>` removes only that file, and it syncs like any commit

#### Scenario: Refused when changed
- **WHEN** the file changed between the user's revision and HEAD
- **THEN** the server answers 409, the file stays, and the client reloads the note

#### Scenario: Root note refused
- **WHEN** a request names the root note
- **THEN** the server answers 400 and nothing changes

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
