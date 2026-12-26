## ADDED Requirements

### Requirement: Task extraction conformance
The system SHALL, in `conformance`, run the pinned oracle over a synthetic task corpus (`fixtures/tasks/notes`) and compare per heading the TypeScript extraction with Org: keyword, priority, title, own and inherited tags, SCHEDULED, DEADLINE, CLOSED, repeater and warning period. Any difference SHALL fail.

#### Scenario: Zero mismatches
- **WHEN** the extraction and the oracle agree on every heading of the corpus
- **THEN** the job passes and prints a summary of 0 mismatches with counts per category (headings, tags, dates, completions)

### Requirement: Task write conformance
The system SHALL compare the bytes of every write case (complete, repeat, reschedule, add) with the oracle running `org-todo`, `org-schedule` or `org-deadline`, and fail on any difference but tag re-alignment. A blocked case passes only when Emacs leaves the file unchanged and the app refuses. A final line break a normal Emacs save would restore is restored before comparing.

#### Scenario: A completion differs
- **WHEN** the app's bytes for a completion case differ from Emacs's (other than tag padding)
- **THEN** `conformance` fails and names the case

#### Scenario: Planning-line cases are covered
- **WHEN** the corpus is read
- **THEN** it holds, at least, a heading with no planning line and with a property drawer, SCHEDULED only, DEADLINE only, both in each order, an indented planning line, a stale CLOSED, a blank line before a SCHEDULED line, a tagged heading, a priority cookie, a repeater, a warning period and a range

#### Scenario: Write cases are covered
- **WHEN** the corpus is read
- **THEN** it holds every case named in this change's `tasks.md` for reschedule, repeat, add and blocked

### Requirement: Task oracle settings
The task oracle SHALL run with Doom's keyword sequences, `org-log-done` and `org-log-repeat` `'time`, `org-log-into-drawer` and `org-adapt-indentation` nil, and `org-enforce-todo-dependencies` t. It SHALL fix the process clock for every time source and run the hook that writes Org's log lines.

#### Scenario: Log line is not lost
- **WHEN** a repeat case runs
- **THEN** the oracle output holds both `LAST_REPEAT` and the `State "DONE"` line

#### Scenario: Restart repeaters are reproducible
- **WHEN** a `.+` case runs on any date
- **THEN** the oracle's result is the same as at the fixed instant

## REMOVED Requirements

### Requirement: Task conformance versus the Emacs oracle
**Reason**: Split into extraction, write and oracle-settings requirements, extended to the new writes.
**Migration**: Every scenario is carried into them.
