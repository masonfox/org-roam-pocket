# Spec Delta

## Purpose

Defines the rendered, read-only view of a note: header, body, tags, outline, parent MOC, backlinks and missing-link handling, so reading feels like a good writing app.

## ADDED Requirements

### Requirement: Note header
The system SHALL show, above the title, the note type label and, when the note has a parent MOC, "in" plus the parent's title, and below the title the aliases ("aka"), the created date and the backlink count, never the ID.

#### Scenario: Person note with a parent
- **WHEN** a person note with `#+parent` pointing at a MOC is opened
- **THEN** the header reads `Person · in <MOC title>`, the title, then `aka <alias> · created <date>`

#### Scenario: ID is hidden
- **WHEN** any note is rendered
- **THEN** the `:ID:` value does not appear in the read view

### Requirement: Rendered org body
The system SHALL render headings, paragraphs, lists, checkboxes, TODO and DONE keywords, timestamps, tables, quotes and inline emphasis, and SHALL show file tags as chips.

#### Scenario: TODO heading with a tag
- **WHEN** a heading reads `** TODO Pull quotes :quotes:` with a timestamp
- **THEN** the TODO keyword is styled, the tag is a chip and the timestamp is styled as a date

#### Scenario: Unrenderable construct
- **WHEN** the body contains a construct the renderer does not support
- **THEN** it is shown as literal text, never dropped

#### Scenario: Comment lines
- **WHEN** the note contains `# …` comment lines
- **THEN** they are not shown in the read view (as org export hides them) and are still shown in edit mode

### Requirement: Links in the body
The system SHALL show resolved id links as links, `roam:` links to missing notes as a distinct "missing" style, and external links as links that open in a new tab.

#### Scenario: Follow a resolved link
- **WHEN** the user taps a resolved id link
- **THEN** the linked note opens and Back returns to the previous note

#### Scenario: Id link with no matching node
- **WHEN** an id link points at an ID that is not in the index
- **THEN** it is styled as missing and tapping explains the note could not be found

### Requirement: Missing roam link
The system SHALL, when a missing `roam:` link is tapped, open a sheet naming the missing title with the actions "Create as Note (permanent)", "Choose a template…" and "Cancel".

#### Scenario: Create from a missing link
- **WHEN** the user taps "Create as Note (permanent)"
- **THEN** a note with that title is created from the Note template and the tapped `roam:` link is rewritten as an id link in the source note

#### Scenario: Offline
- **WHEN** the device is offline
- **THEN** the create actions are disabled with the text "Creating notes needs a connection"

### Requirement: Backlinks section
The system SHALL show a "Linked from · N" section listing each source note as a row with a type label and title, plus a snippet for journal sources.

#### Scenario: No backlinks
- **WHEN** a note has no backlinks
- **THEN** the section is hidden rather than shown empty

### Requirement: MOC read view
The system SHALL render a MOC's `* Notes` entries as a counted list of rows with type labels and an "Add a note to this map" action. A note listed more than once SHALL be shown once, at its first place; the file is not changed.

#### Scenario: MOC with five notes
- **WHEN** a MOC has five entries under `* Notes`
- **THEN** the list header shows `Notes` with the count 5 and five tappable rows

#### Scenario: A note listed twice
- **WHEN** a MOC's `* Notes` list links the same note twice
- **THEN** one row is shown for it, at its first place, and the count includes it once

#### Scenario: Add a note to a map
- **WHEN** the user taps "Add a note to this map"
- **THEN** the link picker opens and the chosen note is linked to this MOC on both sides as in `moc-linking`

### Requirement: Outline and wide layout
The system SHALL show an outline of the note's headings in a side column when the viewport is at least 1024px wide, and a single column below that.

#### Scenario: Desktop read view
- **WHEN** a note is opened at 1280px width
- **THEN** the body, an outline column and the backlinks are visible without opening a sheet

### Requirement: Read and Edit toggle
The system SHALL provide a Read/Edit toggle in the note header, with Read as the default for existing notes.

#### Scenario: Open a note
- **WHEN** the user opens any existing note
- **THEN** it opens in Read mode
