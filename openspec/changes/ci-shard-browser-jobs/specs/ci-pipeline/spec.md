## ADDED Requirements

### Requirement: Sharded browser jobs behind gate checks
The system SHALL run the Playwright suite of `e2e` and the screenshot scripts of `web-shell` as parallel matrix jobs, such that every test and every script runs exactly once per run. The checks named `e2e` and `web-shell` SHALL be gate jobs that run even when a shard failed or was cancelled, and SHALL pass only when every one of their shards passed.

#### Scenario: One shard fails
- **WHEN** a test fails in one `e2e` shard
- **THEN** the other shards still run to the end and the `e2e` check fails

#### Scenario: A shard is cancelled or skipped
- **WHEN** a shard does not finish with success
- **THEN** the gate check fails rather than being skipped

#### Scenario: A new spec file
- **WHEN** a spec file is added to `apps/web/e2e`
- **THEN** a shard runs it without a change to the workflow
