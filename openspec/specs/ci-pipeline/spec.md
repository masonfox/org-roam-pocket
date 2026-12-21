# ci-pipeline Specification

## Purpose

Defines the continuous-integration baseline and the exact required status check names, including the conformance gate that compares the TypeScript indexer to an Emacs org-roam oracle, and a hygiene gate that keeps real notes out of this public repository.

## Requirements

### Requirement: Required checks
The system SHALL run these jobs on every pull request and push to `main`, named exactly: `lint`, `typecheck`, `unit`, `conformance`, `contrast`, `hygiene`, `docker-build` and `e2e`, and SHALL be configured as required status checks on `main`.

#### Scenario: Check names
- **WHEN** a pull request is opened
- **THEN** the check list contains `lint`, `typecheck`, `unit`, `conformance`, `contrast`, `hygiene`, `docker-build` and `e2e`

#### Scenario: Merge blocked on red
- **WHEN** any required check fails
- **THEN** the pull request cannot be merged

### Requirement: Lint and typecheck
The system SHALL fail `lint` on lint or formatting errors and fail `typecheck` on any TypeScript error across API, PWA and shared packages with strict mode on.

#### Scenario: Type error
- **WHEN** a change introduces a type error in any package
- **THEN** `typecheck` fails and names the file

### Requirement: Unit tests
The system SHALL run unit tests for the indexer, template and file writers, slug rule, MOC linking, queue replay, merge handling and the PWA's components, failing `unit` on any failure.

#### Scenario: Golden template output
- **WHEN** the unit tests render each template
- **THEN** the output equals the checked-in golden files byte for byte

### Requirement: Conformance versus the Emacs oracle
The system SHALL, in `conformance`, build the Emacs sidecar image with pinned org and org-roam versions, run it over `fixtures/edge-notes` to produce the oracle index, run the TypeScript indexer over the same files, and fail on any mismatch in nodes, node fields, aliases, tags or links.

#### Scenario: Zero mismatches
- **WHEN** the indexer and oracle agree
- **THEN** the job passes and prints a summary of 0 mismatches with counts per category

#### Scenario: Divergence
- **WHEN** the indexer drops a link the oracle has
- **THEN** the job fails and prints the missing link's source and destination

#### Scenario: Oracle never ships
- **WHEN** the production image is inspected
- **THEN** it contains no Emacs and no sidecar files

### Requirement: Pinned oracle
The system SHALL pin the org-roam, org and supporting package revisions in one file, bump them only in a dedicated pull request, and treat a new mismatch after a bump as a finding to fix in the indexer or the fixtures.

#### Scenario: Version bump
- **WHEN** a pull request changes the pinned revisions
- **THEN** `conformance` runs the whole fixture suite against the new pins

### Requirement: Fixtures are synthetic
The system SHALL keep fixtures under `fixtures/` with invented content only, covering every construct the indexer supports and every template, and SHALL add a fixture before relying on a construct.

#### Scenario: New construct
- **WHEN** support for a new org construct is added
- **THEN** the same pull request adds a fixture that exercises it

### Requirement: Contrast check
The system SHALL run the contrast script over the token file in `contrast`, failing on any pair below its minimum.

#### Scenario: Token edit
- **WHEN** a pull request edits `tokens.css`
- **THEN** `contrast` runs and reports each theme's ratios

### Requirement: Hygiene check
The system SHALL fail `hygiene` when the diff or tree contains an `.org` file outside `fixtures/`, a file named `*.db` or `.orgids`, or a UUID-shaped string (8-4-4-4-12 hexadecimal) anywhere outside `fixtures/`, or a private key header.

#### Scenario: Stray UUID
- **WHEN** a source file outside fixtures contains a UUID-shaped string
- **THEN** `hygiene` fails and names the file and line

#### Scenario: Private key header
- **WHEN** a file contains `BEGIN OPENSSH PRIVATE KEY`
- **THEN** `hygiene` fails

### Requirement: Docker build check
The system SHALL build the production image without cache pollution and run a smoke test in `docker-build` that starts the container against a fixture notes remote and requests `/healthz`.

#### Scenario: Smoke test
- **WHEN** the image is built
- **THEN** a container started against a local fixture remote returns HTTP 200 from `/healthz`

### Requirement: End-to-end smoke
The system SHALL add a browser end-to-end smoke check covering Today add-topic, search, read a link, edit and save, and offline queue, as a required check named `e2e` once the first user-facing batch lands.

#### Scenario: Required once present
- **WHEN** the `e2e` job is added
- **THEN** it is added to the required checks in the same pull request series

### Requirement: Behavior changes carry tests
The system SHALL require a pull request that changes behavior to add or change tests, or to state a reason in its body.

#### Scenario: No tests
- **WHEN** a behavior-changing pull request has no test changes
- **THEN** the pull request body states why before merge

### Requirement: Fast feedback
The system SHALL cache dependencies and the sidecar image layers so the required checks finish in under 10 minutes on a warm cache.

#### Scenario: Warm run
- **WHEN** a pull request changes only documentation
- **THEN** all required checks complete within 10 minutes

### Requirement: Task conformance versus the Emacs oracle
The system SHALL, in `conformance`, run the pinned Emacs oracle over a synthetic task corpus (`fixtures/tasks/notes`) and compare, per heading, the task list the TypeScript extraction produces with what Org itself reports (keyword, priority, title, own and inherited tags, SCHEDULED, DEADLINE, CLOSED, repeater and warning period), and SHALL compare the bytes of every completion case in the corpus (the app's completion against `org-todo` to DONE with `org-log-done 'time`, the clock fixed to the same instant) and fail on any difference apart from one documented normalisation: the whitespace between a heading's title and its tags, which Emacs re-aligns and the app does not touch. The oracle SHALL run with Doom's keyword sequence and `org-log-done` set to `'time`, and the corpus SHALL be synthetic like every fixture.

#### Scenario: Zero mismatches
- **WHEN** the extraction and the oracle agree on every heading of the corpus
- **THEN** the job passes and prints a summary of 0 mismatches with counts per category (headings, tags, dates, completions)

#### Scenario: A completion differs
- **WHEN** the app's bytes for a completion case differ from Emacs's (other than tag padding)
- **THEN** `conformance` fails and names the case

#### Scenario: Planning-line cases are covered
- **WHEN** the corpus is read
- **THEN** it holds, at least, a heading with no planning line and with a property drawer, SCHEDULED only, DEADLINE only, both in each order, an indented planning line, a stale CLOSED, a blank line before a SCHEDULED line, a tagged heading, a priority cookie, a repeater, a warning period and a range
