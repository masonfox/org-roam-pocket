# Spec Delta

## ADDED Requirements

### Requirement: Checking is not an error
The system SHALL tell apart, in the sync details on Settings and in the Not synced detail, a check that is still running from one that failed. The status vocabulary SHALL stay as it is: checking is a line in the details, not a new status.

#### Scenario: Details not loaded yet
- **WHEN** sync details are opened before the server has answered, for longer than 200 ms
- **THEN** they read "Checking sync status…", and no "could not reach the server" message or "None" for the last error is shown

#### Scenario: Check fails
- **WHEN** the check fails
- **THEN** they read "Could not check sync status." with Retry, and any details already known stay with their last synced time

#### Scenario: Background check
- **WHEN** the periodic pull runs while details are already shown
- **THEN** the details stay and no checking line, toast or announcement appears

#### Scenario: Unsaved work during a failed check
- **WHEN** the status is Conflict, Not synced or N queued and the check fails
- **THEN** that status stays and still opens its view
