# Spec Delta

## ADDED Requirements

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
