# Spec Delta

## ADDED Requirements

### Requirement: Stable Tasks header
The system SHALL show the Tasks header, with its eyebrow and the sync status, from the first frame, and SHALL keep it in place while the screen's code and list load and when they fail. Below it there SHALL be one wait, following `loading-feedback`.

#### Scenario: First visit on a slow connection
- **WHEN** the user opens Tasks for the first time and both its code and its list are slow
- **THEN** the header is there at once and does not move, one placeholder is shown below it, and at most one status text appears

#### Scenario: Return to Tasks
- **WHEN** the user returns to Tasks while the last list is still in memory
- **THEN** that list is shown at once on Agenda and replaced when the server answers, with no loading text

#### Scenario: Load fails
- **WHEN** the code or the list cannot be loaded and there is no list to show
- **THEN** the header stays and "Could not load tasks." with Retry is shown below it

#### Scenario: Refresh fails with a list shown
- **WHEN** a list is shown and its refresh fails
- **THEN** the list stays with "Could not refresh tasks." and Retry
