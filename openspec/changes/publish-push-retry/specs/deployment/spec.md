## ADDED Requirements

### Requirement: Publish pushes are retried
The system SHALL attempt each image push to the registry in `publish` up to three times with a growing pause, SHALL log each attempt, SHALL fail the job only when all attempts fail, and SHALL check that the commit is still the head of `main` before every attempt to push `latest`.

#### Scenario: Push fails once
- **WHEN** a push fails and a later attempt succeeds
- **THEN** the job continues

#### Scenario: Main moves during a retry
- **WHEN** a newer commit lands on `main` between attempts to push `latest`
- **THEN** `latest` is not pushed again by the older run
