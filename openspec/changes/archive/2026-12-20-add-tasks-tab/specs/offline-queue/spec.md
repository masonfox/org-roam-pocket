# Spec Delta

## ADDED Requirements

### Requirement: Tasks are readable offline
The system SHALL cache the task list on the device with the note index, so the Tasks area lists, groups and filters tasks and opens their notes with no connection, under a muted line in the style of Find's "From cache · updated <relative time>" line (`search`, "Search works offline"), reading `Offline. From cache, updated <relative time>. Completing needs a connection.`, without a banner or box.

#### Scenario: Airplane mode Tasks
- **WHEN** the device is offline and the user opens Tasks
- **THEN** Agenda and Backlog list the tasks of the last cached index, the line "Offline. From cache, updated 3 minutes ago. Completing needs a connection." is shown, and tapping a row opens its cached note

#### Scenario: Never cached
- **WHEN** the device is offline and no task list was ever cached
- **THEN** the screen says the tasks are not available offline, as other uncached reads do

### Requirement: Completing a task needs a connection
The system SHALL NOT complete a task while the device is offline, SHALL NOT queue the completion, and SHALL show "Completing needs a connection." when its checkbox is tapped. A completion is an edit of an existing note, which "Edit disabled offline" already keeps connection-only.

#### Scenario: Tap offline
- **WHEN** the device is offline and the user taps a task's checkbox
- **THEN** nothing is written or queued, the queue count does not change, and "Completing needs a connection." is shown

#### Scenario: Back online
- **WHEN** the connection returns
- **THEN** the checkboxes are enabled again without leaving the screen
