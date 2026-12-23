## ADDED Requirements

### Requirement: Heading controls in the read view
In Read mode every heading of a note, at any depth, including a map's `Notes` heading, SHALL have the edit pencil and the `⋯` button, and `⋯` SHALL offer Add under, Move up, Move down and Delete with the behaviour `journal-today` gives them on Today (section actions menu, delete with Undo, the confirm for note headings, move mode, offline and keyboard). The controls SHALL NOT change the preamble or the file's `:ID:` drawer. In the read view, Add under, like editing, needs a connection.

#### Scenario: Same actions in a note
- **WHEN** the user opens `⋯` on a heading in the Note view
- **THEN** it offers Add under, Move up, Move down and Delete, and they act on that note's file as they do on Today

#### Scenario: Offline
- **WHEN** the device is offline and a note is shown in Read mode
- **THEN** editing, adding under, moving and deleting are unavailable, Move and Delete with the reason "Offline"
