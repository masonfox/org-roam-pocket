## ADDED Requirements

### Requirement: The wait ends with the kept draft
When a kept draft the note view waits on is removed from this device's storage while the screen is open (a confirmed push, or a discard in another tab), the system SHALL drop the notice and the wait and SHALL read the note again, without the user reopening it. A draft the device's storage could not keep SHALL go on holding the wait.

#### Scenario: The push is confirmed
- **WHEN** a heading delete or a section save committed but was not pushed, and the push is later confirmed
- **THEN** the notice goes, the screen shows the saved text, and the pencils and the note's actions work

### Requirement: A draft kept by another view of the file
A heading node's view and its file's view change the same file. While another view of the file keeps a draft that is a conflict, has a save owed or holds other text, the system SHALL disable "Move to…", "Delete note" and the MOC link actions with the reason of "Note actions wait for unsettled text", and SHALL show a notice naming another view, with "Open it" unless only the push is owed. Looking at that draft SHALL NOT delete or change it. Heading pencils and menus SHALL NOT wait on it.

#### Scenario: A heading view keeps a change
- **WHEN** a change made on a heading node's view is kept and the user opens the file's view
- **THEN** the move, delete and link actions are disabled with the reason

#### Scenario: The file view keeps a change
- **WHEN** the file's view keeps a draft and the user opens a heading node's view of it
- **THEN** the same actions are disabled with the reason

### Requirement: The Move sheet closes when the wait begins
An open "Move to…" sheet SHALL close as soon as the note's actions start to wait.

#### Scenario: A draft is kept under the open sheet
- **WHEN** the sheet is open and a draft of the file is stored
- **THEN** the sheet closes and nothing is sent
