## ADDED Requirements

### Requirement: Repeat one e2e test on demand
The repository SHALL have a manually dispatched workflow that repeats one spec in `apps/web/e2e` a chosen number of times (1 to 500, default 50), with the CI `e2e` job's digest-pinned Playwright image and build and no retries. It SHALL report the failed and total run counts in the job summary and upload the report and failure traces. It SHALL have read-only permissions and SHALL NOT publish, push or write a cache.

#### Scenario: Reproducing a flake
- **WHEN** the workflow is dispatched with a spec, a title filter and a repeat count
- **THEN** each matching test runs that many times and the job summary reads "N failed / M runs"

#### Scenario: Bad input
- **WHEN** the repeat count is out of range, the spec path is not a test file in `apps/web/e2e`, or the ref is not on a branch or tag of the repository
- **THEN** the run fails before dependencies are installed or any test runs
