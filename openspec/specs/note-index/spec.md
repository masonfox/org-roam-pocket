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
