## ADDED Requirements

### Requirement: Task write eligibility
The system SHALL give each task in the task list whether it is archived and, when a completion or a reschedule would be refused (`tasks`), the reason for each, derived from the same file text as the task.

#### Scenario: Blocked parent
- **WHEN** a task has an open subtask
- **THEN** its entry carries the subtasks reason for completion and none for reschedule

#### Scenario: Archived
- **WHEN** a task sits under a heading tagged `:ARCHIVE:`
- **THEN** its entry is marked archived

#### Scenario: Body repeater
- **WHEN** a task's only repeater is in its body
- **THEN** its entry carries the repeating reason for completion
