## ADDED Requirements

### Requirement: Tasks on Today
The system SHALL show on Today, only when the shown day is today, the open, unarchived tasks that are overdue or due today, with the rows, completion, refusal and offline rules of `tasks`, at most 5 rows and a link to Tasks. It SHALL be absent when there is none and SHALL NOT write into the journal file. A mockup round settles its placement and look before build.

#### Scenario: Overdue and today
- **WHEN** one task is overdue, one due today and one due tomorrow
- **THEN** the block lists the first two

#### Scenario: Another day
- **WHEN** the user steps to yesterday
- **THEN** no task block is shown

#### Scenario: Nothing due
- **WHEN** no task is overdue or due today
- **THEN** Today looks as it does without this feature

#### Scenario: Block leaves the file alone
- **WHEN** the block is shown
- **THEN** the day's file is unchanged and no file is created
