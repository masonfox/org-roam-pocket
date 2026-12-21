# Spec Delta

## ADDED Requirements

### Requirement: Task extraction
The system SHALL derive, from the same files and commit as the index, a task list: one entry for every heading with a TODO keyword that `tasks` lists or counts (open and closed), each carrying its keyword, priority cookie, title (as the read view shows it), own tags and inherited tags (file-level `#+filetags` and ancestor headings' tags, `crypt` excluded, as for heading nodes), its SCHEDULED, DEADLINE and CLOSED dates with any repeater and warning period, the note it belongs to (the file node's ID and title, and whether it is a journal note), its heading path, and a heading reference (the 0-based ordinal among the file's headings, as `?h=` and search's `headingIx` number them, and the heading line exactly as written). Headings SHALL be found as the read view finds them, so a task's ordinal opens the same heading in the read view. The list SHALL be rebuilt with the index after every pull that changed files and after every write the app makes, SHALL be served with the revision it was built from, and, like the index, SHALL be treated as disposable derived data. The task list is not part of the org-roam comparison of nodes and links; it is compared with the Emacs oracle by its own check (`ci-pipeline`).

#### Scenario: Heading with every part
- **WHEN** a file has `** TODO [#A] Draft the plan :work:` followed by `DEADLINE: <2026-12-24 Thu>`
- **THEN** its task has keyword TODO, priority A, title `Draft the plan`, tag `work`, a deadline of 2026-12-24, the heading line as written and its ordinal among the file's headings

#### Scenario: Inherited tags
- **WHEN** a file tagged `:garden:` has `* Beds :errand:` with `** TODO Order seed potatoes` below it
- **THEN** the task's tags include `garden` and `errand`

#### Scenario: Excluded from inheritance
- **WHEN** an ancestor heading is tagged `:crypt:`
- **THEN** the task does not inherit `crypt`

#### Scenario: Same ordinal as the read view
- **WHEN** a file has a source block containing an indented `  * TODO` line before a real task heading
- **THEN** the task's ordinal is the one the read view gives that heading, and `#/note/<id>?h=<ordinal>` scrolls to it

#### Scenario: Repeaters and ranges are read
- **WHEN** a planning line holds `SCHEDULED: <2026-12-20 Sun +1w>` or `DEADLINE: <2026-12-24 Thu .+1d -2d>`
- **THEN** the task records the date, the repeater (`+1w`, `.+1d`) and the warning period separately

#### Scenario: Fresh after a pull
- **WHEN** a pull brings in a note with a new TODO heading
- **THEN** the task is listed without restarting the app

#### Scenario: Rebuild time
- **WHEN** a corpus of about 100 notes is indexed with the task list
- **THEN** the full rebuild still completes in under one second on the NAS
