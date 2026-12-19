# note-creation Specification

## Purpose

Defines how the app creates new notes from the four templates so the files are byte-identical to what the maintainer's Emacs capture templates produce. The Emacs configuration wins wherever the visual design disagrees.

## Requirements

### Requirement: Four templates
The system SHALL offer exactly four templates on the New tab: Note (permanent), Person, MOC and Literature, plus a shortcut to add a topic to today's journal.

#### Scenario: Choose a template
- **WHEN** the user opens New
- **THEN** four template cards are listed with their folder, and "Or add a topic to today's journal" appears below them

#### Scenario: Template cards (C34)
- **WHEN** the user opens New
- **THEN** the display title "Choose a template" follows the `NEW NOTE` eyebrow, and each template is a raised, bordered card that is one button named by the template, showing the template's name in the display serif, what it adds, and its folder followed by the file tag it writes (`maps/ · :moc:`; the folder alone for a template that writes no file tag), with the names, order and detail text of the template table

### Requirement: Node ID and drawer
The system SHALL start every new file with a property drawer holding a freshly generated lowercase UUID v4 in the form `:PROPERTIES:`, `:ID:       <uuid>`, `:END:`, with the key padded to ten characters as org-roam writes it.

#### Scenario: Drawer text
- **WHEN** any note is created
- **THEN** its first three lines are `:PROPERTIES:`, `:ID:       ` followed by the lowercase UUID, and `:END:`

### Requirement: Note (permanent) template
The system SHALL create a Note at `permanent/<slug>.org` with the headers `#+title: <title>` and `#+created: <timestamp>` and NO `#+filetags` line, followed by a blank line.

#### Scenario: Create a note
- **WHEN** the user creates a Note titled `Sample Idea` at 2026-12-13 10:00
- **THEN** the file `permanent/sample_idea.org` contains the drawer, `#+title: Sample Idea`, `#+created: [2026-12-13 Sun 10:00]` and a blank line, and no filetags line

### Requirement: Literature template
The system SHALL create a Literature note at `literature/<slug>.org` with `#+title`, `#+created`, `#+filetags: :literature:` and an empty `#+source:` line, followed by a blank line, and SHALL NOT append "(Book)" to the title.

#### Scenario: Literature title is as typed
- **WHEN** the user creates a Literature note titled `Sample Novel`
- **THEN** the file has `#+title: Sample Novel`, `#+filetags: :literature:` and `#+source:`, and the file name is `literature/sample_novel.org`

#### Scenario: User adds the book habit
- **WHEN** the user types `Sample Novel (Book)` as the title
- **THEN** the title is stored as typed and the slug is derived from the typed title

### Requirement: MOC template
The system SHALL create a MOC at `maps/<slug>.org` whose title is the typed title plus ` (MOC)`, with `#+created`, `#+filetags: :moc:` and a body consisting of a `* Notes` heading.

#### Scenario: MOC title suffix
- **WHEN** the user creates a MOC from the typed title `Sample Topic`
- **THEN** the file is `maps/sample_topic.org`, the title is `Sample Topic (MOC)`, the file carries `:moc:` and the body is `* Notes`

#### Scenario: Slug excludes the suffix
- **WHEN** the user types `Sample Topic` for a MOC
- **THEN** the file name slug comes from `Sample Topic` and not from the suffixed title, matching the Emacs template, which slugs the typed title

#### Scenario: Suffix typed by the user is not doubled
- **WHEN** the user types `Sample Topic (MOC)` for a MOC
- **THEN** the app treats the typed title as `Sample Topic`, so the stored title ends in a single ` (MOC)` (a deliberate guard; Emacs would double it)

### Requirement: Person template
The system SHALL create a Person note at `people/<slug>.org` with `#+title`, `#+created` as an inactive date WITHOUT a time, and `#+filetags: :person:`.

#### Scenario: Person created date
- **WHEN** a Person note is created on 2026-12-13
- **THEN** the file contains `#+created: [2026-12-13 Sun]`

### Requirement: Timestamp formats
The system SHALL write `#+created` as an inactive timestamp with date, weekday abbreviation and 24-hour time (`[2026-12-13 Sun 10:00]`) for Note, Literature and MOC, and date and weekday only for Person.

#### Scenario: Weekday abbreviation is English
- **WHEN** a timestamp is written
- **THEN** the weekday abbreviation is the English three-letter form regardless of device language

### Requirement: Slug rule
The system SHALL build file names from the title with org-roam's slug rule: decompose accents and drop combining marks, replace each run of non-alphanumeric characters with one underscore, trim leading and trailing underscores, lowercase.

#### Scenario: Accents and punctuation
- **WHEN** the title is `Café: Notes & Ideas`
- **THEN** the slug is `cafe_notes_ideas`

### Requirement: No overwrite
The system SHALL refuse to create a note when the target file already exists, and SHALL tell the user which existing note has that file name.

#### Scenario: Duplicate title
- **WHEN** a note with the same slug already exists in the same folder
- **THEN** nothing is written and the user is offered to open the existing note

### Requirement: Title entry and preview
The system SHALL show, after template choice, a title field and a preview of the file path and header lines that will be written, and SHALL disable Create until the title is non-empty.

#### Scenario: Title step before a title (C35)
- **WHEN** the user chooses the Person template and has typed nothing
- **THEN** the step shows a muted "‹ Templates" back link, the display title "New person" (each template names its step), the field labelled "Name" in sentence case with a placeholder (other templates: "Title"), a raised "Parent MOC" row reading "None" that opens the parent picker, and a "Will write" block with the path and the header lines the file gets, the name shown as `‹name›` and the ID as `(new ID on create)`; the full-width "Create note" button is disabled until a title is typed

#### Scenario: Preview matches output
- **WHEN** the user taps Create note
- **THEN** the written file is identical to the preview apart from the generated ID

### Requirement: Creation is committed
The system SHALL write the file and commit it with a `#pocket:` message in the same save flow as edits, and open the new note in Edit mode with the cursor in the body.

#### Scenario: Open after create
- **WHEN** creation succeeds
- **THEN** the new note opens in Edit mode and the sync status shows Saving then Saved

### Requirement: Optional parent on create
The system SHALL offer an optional parent MOC when creating a note, applying the two-sided link of `moc-linking` in the same commit.

#### Scenario: Create a person under a MOC
- **WHEN** the user picks a parent MOC while creating a Person note
- **THEN** the new file has a `#+parent` line and the MOC lists the person under `* Notes`, in one commit
