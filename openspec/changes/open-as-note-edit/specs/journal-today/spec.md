## ADDED Requirements

### Requirement: Open as note opens the day in Edit
Following "Open as note" on a journal day SHALL open that day's note in Edit with the cursor at the end of the file, once. A draft of the note kept on the device is offered as on any other opening. The note SHALL open in Read when the device is offline, when only the device's cached copy is available, or while a save of the note is in flight (the screen then says the note is still saving). No other way to a note is changed.

#### Scenario: Open as note
- **WHEN** the user follows "Open as note" with a connection
- **THEN** the day's note opens in Edit, from the server's text, with the cursor at the end

#### Scenario: Offline or cached copy
- **WHEN** the user follows "Open as note" offline, or the server cannot be reached
- **THEN** the note opens in Read and does not switch to Edit when the connection returns

#### Scenario: Later visits
- **WHEN** the user switches to Read, leaves the note and opens it again by any route
- **THEN** it opens in Read
