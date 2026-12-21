## ADDED Requirements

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
