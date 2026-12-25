## ADDED Requirements

### Requirement: Failed end-to-end runs keep their evidence
The system SHALL, when the `e2e` job fails, upload the failed tests' screenshots and `error-context.md` files as a workflow artifact with a bounded retention, holding synthetic fixture data only.

#### Scenario: A test fails
- **WHEN** an `e2e` test fails in CI
- **THEN** the run offers a downloadable artifact with that test's screenshot and `error-context.md`

#### Scenario: A re-run also fails
- **WHEN** a re-run of the job fails too
- **THEN** each attempt's artifact is kept
