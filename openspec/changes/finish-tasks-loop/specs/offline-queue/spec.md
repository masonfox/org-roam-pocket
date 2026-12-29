## ADDED Requirements

### Requirement: Task date changes need a connection
The system SHALL NOT reschedule a task or complete a repeating task while offline, and SHALL NOT queue either.

#### Scenario: Reschedule offline
- **WHEN** the device is offline and the user uses the reschedule control
- **THEN** nothing is written or queued and the row says a connection is needed

### Requirement: A task added offline is queued
The system SHALL queue a task added offline as new journal text for the day it was added, with its planning line, and replay it once. Until it has synced, Tasks SHALL show it as queued, with no checkbox and no reschedule control.

#### Scenario: Add offline
- **WHEN** the user adds a scheduled task offline and reconnects
- **THEN** the journal file gains the heading and planning line exactly once

#### Scenario: Before sync
- **WHEN** the device is still offline
- **THEN** the task is shown marked queued and cannot be completed
