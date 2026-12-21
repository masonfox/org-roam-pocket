# offline-queue Specification

## Purpose

Defines what works without a connection: reading cached notes and queueing new, append-only journal or capture text that syncs later. Editing existing notes needs a connection.

## Requirements

### Requirement: Offline read cache
The system SHALL cache the app shell and the note index and rendered text of all notes on the device so notes can be read, followed and searched with no connection.

#### Scenario: Airplane mode read
- **WHEN** the device is offline and the user opens a cached note and follows a link to another note
- **THEN** both open from the cache with a "From cache" indication

#### Scenario: Not yet cached
- **WHEN** a link points at a note that was added after the last sync
- **THEN** a message says it is not available offline

### Requirement: Offline indication
The system SHALL show offline state as "Offline" text in the Today header, with the status indicator showing the `N queued` state from `sync-and-conflict` when items are queued, without a blocking banner.

#### Scenario: Offline with two queued items
- **WHEN** two items are queued while offline
- **THEN** the status chip reads "2 queued" and the Today header notes "Offline. Reading from cache; new journal text is queued."

### Requirement: Queue new journal text
The system SHALL accept new journal text offline as a new topic or as text under an existing topic, store it durably on the device, and show it in Today marked "queued". Each queued entry on Today SHALL be a card with a dashed 1px `--status-queued` border, and a queued topic's title SHALL use the display serif like other titles. (C16, Mason's decision on 2026-12-17; code in conformance batch B4.)

#### Scenario: Queued entry card (C16)
- **WHEN** a topic and a subtopic are queued while offline
- **THEN** each is shown on Today in its own card with a dashed 1px `--status-queued` border and the `--radius-md` corners (the radius closest to the design's 12px), with `queued` or `queued · under <topic>` in the status colour at the right of the card's top row (above the title when both do not fit on one line), and each queued title is set in the same serif, weight and size as the day's other titles of its level

#### Scenario: Queue a topic
- **WHEN** the user adds the topic "Sample topic" while offline
- **THEN** it appears in Today with a `queued` marker and the count increases by one

#### Scenario: Queue under an existing topic
- **WHEN** the user adds a line under an existing topic while offline
- **THEN** the line is shown under that topic marked `queued · under <topic>`

### Requirement: Queue new capture text
The system SHALL accept new capture text offline as an addition to today's journal only, and SHALL NOT create new notes offline.

#### Scenario: Create note offline
- **WHEN** the user opens New while offline
- **THEN** template cards are disabled with "Creating notes needs a connection" and "Add a topic to today's journal" remains enabled

### Requirement: Append-only replay
The system SHALL replay queue entries in the order captured by appending them to the target day's journal file, never overwriting existing text, creating the file with the standard header when it does not exist.

#### Scenario: Day file created by Emacs meanwhile
- **WHEN** Emacs created the day's file while the device was offline
- **THEN** the queued text is appended to that file after pulling

#### Scenario: Under-topic target is gone
- **WHEN** a queued line targets a topic that no longer exists
- **THEN** it is appended as a new topic named after the original topic

### Requirement: Replay is idempotent
The system SHALL record each queue entry's ID in the commit body so a replay after a crash or retry never adds the same text twice.

#### Scenario: Crash after push
- **WHEN** the app restarts after pushing but before clearing a queue entry
- **THEN** it finds the entry's ID in the commit history and clears the entry without appending again

### Requirement: Flush triggers
The system SHALL flush the queue when the app opens, when connectivity returns, and when the app returns to the foreground, and SHALL NOT depend on background sync support.

#### Scenario: iOS home-screen app
- **WHEN** the user reopens the installed app on a device that cannot run background sync
- **THEN** the queue flushes on open

### Requirement: Queue durability and visibility
The system SHALL persist the queue in storage that survives app restarts, show each pending item's text, and let the user delete a pending item before it syncs.

#### Scenario: Delete a queued item
- **WHEN** the user deletes a queued item
- **THEN** it is removed from the queue and the count decreases

### Requirement: Edit disabled offline
The system SHALL keep Edit disabled for existing notes while offline, showing "Editing needs a connection" and the action "Add to today's journal instead".

#### Scenario: Add instead
- **WHEN** the user taps "Add to today's journal instead"
- **THEN** the add-to-today field opens with the note's link prefilled as `[[id:<ID>][<title>]]`

### Requirement: Failed replay surfaces
The system SHALL show Conflict or Not synced if a replayed entry cannot be pushed, keeping the entry in the queue and listing it in the error detail.

#### Scenario: Push fails on flush
- **WHEN** the queue flush cannot push
- **THEN** the entries remain queued and the status shows Not synced

### Requirement: Departures from the design when offline
The system SHALL keep the shipped offline behaviour in each scenario below where it departs from the design document. Each scenario names the finding (see `conformance-decisions.md`), the design page it supersedes, the reason and the decision that records it.

#### Scenario: Offline notice without a box (C15, supersedes design p03)
- **WHEN** Today is shown offline
- **THEN** the offline notice is plain muted text with no box or icon, followed, when the day has a journal file, by "Editing needs a connection."
- **AND** the reason is that offline is shown without a banner (see "Offline indication") and that editing is disabled offline; decision `batch11-decision.md:71-74`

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
