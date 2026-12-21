# note-index Specification

## Purpose

Defines how the app turns a checkout of org files into org-roam's nodes, aliases, tags and links, plus computed backlinks, so every other capability reads one trustworthy index.

## Requirements

### Requirement: Index matches org-roam
The system SHALL index every `.org` file in the notes checkout into nodes, aliases, tags and links with results identical to org-roam 2.3.x for nodes (id, title, file, level, aliases, tags) and for links (source, destination, type).

#### Scenario: Fixture corpus matches the oracle
- **WHEN** the indexer runs over `fixtures/edge-notes`
- **THEN** its output has zero differences from the Emacs org-roam oracle for nodes, aliases, tags and links

#### Scenario: Unsupported constructs are not guessed
- **WHEN** a file uses a construct that no fixture covers
- **THEN** the behavior is untested and the construct is added to the fixtures before it is relied on

### Requirement: File nodes and heading nodes
The system SHALL create a file node from a file-level property drawer with an `:ID:`, and a heading node for each heading that has its own `:ID:` and a non-empty title.

#### Scenario: File with ID drawer
- **WHEN** a file starts with a property drawer containing an ID and a `#+title`
- **THEN** one file node exists with that ID and title

#### Scenario: Drawer after a title line
- **WHEN** a property drawer follows a `#+title` line instead of opening the file
- **THEN** no file node is created

#### Scenario: Heading with an ID but an empty title
- **WHEN** a heading has an `:ID:` and no title text
- **THEN** it is not a node, and links under it are dropped as org-roam drops them

### Requirement: Titles follow org-roam rules
The system SHALL derive titles as org-roam does: multiple `#+title` lines are joined with a space, a file without `#+title` has an empty title, and a heading title keeps `COMMENT` but drops TODO keyword, priority and tags.

#### Scenario: Multiple title lines
- **WHEN** a file has two `#+title` lines
- **THEN** the node title is the two values joined by a single space

#### Scenario: Heading with TODO and tags
- **WHEN** a heading reads `** TODO [#A] Draft the plan :work:`
- **THEN** the node title is `Draft the plan`

### Requirement: Exclusion rules
The system SHALL skip hidden directories, honor `ROAM_EXCLUDE` on a file or heading drawer for that node only (as org-roam does), and ignore non-`.org` files.

#### Scenario: Excluded file
- **WHEN** a file carries `:ROAM_EXCLUDE: t` in its file drawer
- **THEN** the file node is not indexed, but heading nodes inside it (own `:ID:`, no `:ROAM_EXCLUDE:` of their own) ARE indexed, matching org-roam

#### Scenario: Hidden directory
- **WHEN** an `.org` file lives under a directory whose name starts with a dot
- **THEN** it is not indexed

### Requirement: Tags and inheritance
The system SHALL read `#+filetags` and heading tags, let heading nodes inherit file tags except `crypt`, and give file nodes only their file tags.

#### Scenario: Heading node inherits file tags
- **WHEN** a file tagged `:person:` has a heading node
- **THEN** the heading node's tags include `person`

### Requirement: Aliases
The system SHALL read `ROAM_ALIASES`, including quoted multi-word aliases, and make each alias findable.

#### Scenario: Quoted alias
- **WHEN** a node has `:ROAM_ALIASES: "Sample Alias" short`
- **THEN** it has the two aliases `Sample Alias` and `short`

### Requirement: Link extraction
The system SHALL extract links of type id, https, fuzzy, roam, file, mailto and custom-id from body text, property drawers and `#+parent`, and SHALL skip links inside verbatim, code, comments, fixed-width lines, source blocks and example blocks.

#### Scenario: Link inside a source block
- **WHEN** a source block contains `[[id:SOME-ID][x]]`
- **THEN** no link is recorded

#### Scenario: Link inside a quote block
- **WHEN** a quote block contains an id link
- **THEN** the link is recorded with the enclosing node as its source

#### Scenario: Link to an unknown scheme
- **WHEN** a link uses a scheme org does not know
- **THEN** it is recorded with type fuzzy

### Requirement: Backlinks
The system SHALL compute, for each node, the nodes that link to it with the source node's title, type and, for journal sources, a short snippet around the link.

#### Scenario: Backlink with snippet
- **WHEN** a journal topic links to a person note
- **THEN** the person's backlinks include the journal day with a snippet of the surrounding text

#### Scenario: Link from a file without a node
- **WHEN** a link appears in a file that has no node
- **THEN** it creates no backlink

### Requirement: Note type classification
The system SHALL classify each file node as journal, person, moc, literature or note, using file tags first, then the top-level directory, then defaulting to note.

#### Scenario: Tag beats directory
- **WHEN** a file under `permanent/` is tagged `:moc:`
- **THEN** it is classified as moc

### Requirement: Index freshness
The system SHALL rebuild the index after every pull that changed files and after every write the app makes, and a full rebuild of a corpus of about 100 notes SHALL complete in under one second on the NAS.

#### Scenario: Index after pull
- **WHEN** a pull brings in a new note from Emacs
- **THEN** the note is searchable and linkable without restarting the app

### Requirement: Index is derived data
The system SHALL treat the index and any search database as disposable caches in the data volume, never committed to the notes repo and never trusted over the files.

#### Scenario: Cache deleted
- **WHEN** the cache directory is removed
- **THEN** the app rebuilds it from the files on next start with no data loss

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

### Requirement: Moved notes keep their identity
The system SHALL treat a note moved to another folder as the same node: its ID, title, aliases, tags and links (links are by ID) unchanged, its file the new path, and it SHALL appear in the new folder and not in the old one as soon as the index is rebuilt. Its derived type SHALL follow the classification rules for the new path.

#### Scenario: Backlinks survive a move
- **WHEN** three notes link to a note by ID and it is moved to another folder
- **THEN** the three backlinks and their links still resolve to it

#### Scenario: Type follows the top-level folder
- **WHEN** an untagged note under `permanent/` is moved into `maps/`
- **THEN** its type is moc, and the move's answer reports the type changing from note to moc

### Requirement: Folder list
The system SHALL list, with the revision of the index, the folders a note can be moved into: every directory of the notes that holds a file, with its parents, sorted, leaving out hidden directories. The notes root is not listed.

#### Scenario: Nested folders
- **WHEN** the notes hold `archive/2026/q4/x.org`
- **THEN** the list has `archive`, `archive/2026` and `archive/2026/q4`
