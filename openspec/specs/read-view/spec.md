# read-view Specification

## Purpose

Defines the rendered, read-only view of a note: header, body, tags, outline, parent MOC, backlinks and missing-link handling, so reading feels like a good writing app.

## Requirements

### Requirement: Note header
The system SHALL show, above the title, the note type label and, when the note has a parent MOC, "in" plus the parent's title, and below the title the aliases ("aka"), the created date and the backlink count, never the ID. "Link to MOC" and "Choose a different MOC" SHALL sit in a "…" overflow menu in the note header rather than inline. (C28, Mason's decision on 2026-12-17; code in conformance batch B3.) The parent SHALL be a link in the label's own type (UI caps, the same size), in the accent colour and not underlined. (C26; code in conformance batch B3.)

#### Scenario: MOC actions in the overflow menu (C28)
- **WHEN** a note is open in Read mode
- **THEN** "Link to MOC" and, when the note has a parent, "Choose a different MOC" are in the header's "…" menu, and no MOC action button sits between the header and the body

#### Scenario: The "…" menu by keyboard (C28)
- **WHEN** a keyboard user tabs to "…" and presses Enter or Space
- **THEN** a menu opens with focus on its first item, the arrow keys move between the items, Escape closes it and returns focus to "…", and a disabled item is announced as disabled with the reason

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

#### Scenario: Tag chip (C08)
- **WHEN** a heading carries tags (in Read or on Today) or the file carries tags (in Read)
- **THEN** each tag is a chip showing the bare word without the org colons (`quotes`, not `:quotes:`), in the UI face at 12px in the tag colour, with a 1px `--border` outline on no fill, the `--radius-sm` corners and about 18px tall, while Edit keeps showing the raw `:quotes:` text

#### Scenario: Unrenderable construct
- **WHEN** the body contains a construct the renderer does not support
- **THEN** it is shown as literal text, never dropped

#### Scenario: Comment lines
- **WHEN** the note contains `# …` comment lines
- **THEN** they are not shown in the read view (as org export hides them) and are still shown in edit mode

### Requirement: Links in the body
The system SHALL show resolved id links as links, `roam:` links to missing notes as a distinct "missing" style, external links as links that open in a new tab, and `tel:` links as links that open the phone dialer (in the same tab, as `mailto:` links do).

#### Scenario: Follow a resolved link
- **WHEN** the user taps a resolved id link
- **THEN** the linked note opens and Back returns to the previous note

#### Scenario: Id link with no matching node
- **WHEN** an id link points at an ID that is not in the index
- **THEN** it is styled as missing and tapping explains the note could not be found

#### Scenario: Tel link
- **WHEN** a note contains `[[tel:+15555550100][Call the farm]]`
- **THEN** the read view shows "Call the farm" as a link to `tel:+15555550100`, and other link types render as before

### Requirement: Missing roam link
The system SHALL, when a missing `roam:` link is tapped, open a sheet naming the missing title with the actions "Create as Note (permanent)", "Choose a template…" and "Cancel". The sheet SHALL show the eyebrow "Link to a missing note", the title in the display serif at about 24px, one sentence saying the `roam:` link becomes an `id:` link once the note exists (both as code), and the actions as full-width pill buttons about 48px tall. (C31; code in conformance batch B3.)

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
The system SHALL render a MOC's `* Notes` entries as a counted list of rows with type labels and an "Add a note to this map" action. A note listed more than once SHALL be shown once, at its first place; the file is not changed. The list SHALL be headed by "Notes" as a section title with the count right-aligned. "Add a note to this map" SHALL stay inline with the list as a quiet accent action with a plus icon, not in the "…" menu. (C28 and C30, Mason's decision on 2026-12-17; C30 code in conformance batch B2, the C28 menu in B3.)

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

#### Scenario: Side column order (C37)
- **WHEN** a note with a parent MOC (`#+parent`) is opened at 1024px or wider
- **THEN** the side column starts with a "PARENT" section linking the parent MOC, then "OUTLINE", then "LINKED FROM · N"; a note without a parent has no PARENT section, and below 1024px the parent stays only in the header's "in <parent>"

### Requirement: Read and Edit toggle
The system SHALL provide a Read/Edit toggle in the note header, with Read as the default for existing notes. The header SHALL start with one row: below 1024px a quiet "‹ <previous screen>" back link in muted UI text and the sync status, then the toggle as a compact pill (a sunken track about 36px tall with a raised thumb, 14px labels, each option still a 44px target), then the "…" menu; in Edit, Done sits beside the toggle. The type label, the title and the meta line follow the row. (C25, C39; code in conformance batch B3.)

#### Scenario: Open a note
- **WHEN** the user opens any existing note
- **THEN** it opens in Read mode

#### Scenario: One header row (C25)
- **WHEN** a note opened from Find is shown on a phone
- **THEN** its first row reads "‹ Find", the status, the Read/Edit pill and "…", and Back returns to Find

### Requirement: Departures from the design in the read view
The system SHALL keep the shipped read view behaviour in each scenario below where it departs from the design document. Each scenario names the finding (see `conformance-decisions.md`), the design page it supersedes, the reason and the decision that records it.

#### Scenario: Backlink count in the meta line (C27, supersedes design p07)
- **WHEN** a note with backlinks is opened
- **THEN** the meta line under the title ends with the backlink count (`linked from N`), which the design does not show
- **AND** the reason is that the count was chosen in batch 4 and kept in review; decisions `decision.md:117` and `review-decisions-4-7.md:21-22`

#### Scenario: Body indented for margin stars (C29, supersedes design p07 and p08)
- **WHEN** a note is read on a phone
- **THEN** the body sits 20px to the right of the title (`.org-body` padding), where the design sets the body flush with the title
- **AND** the reason is that level-1 heading stars sit in the margin and must not be clipped; those pages predate the heading hierarchy; decision `batch9-decision.md:227-229`

### Requirement: Source blocks are highlighted
The system SHALL color the body of a `#+begin_src <lang>` block in the read view with the `--syn-*` tokens when `<lang>` is on the highlighting allow-list, and otherwise render it as plain ink as before. Example, export and unlabelled blocks stay plain. Highlighting SHALL NOT change the text (copy, search and selection see the same characters) and SHALL NOT run for a block over 200 lines or 20 KB.

#### Scenario: Allow-list
- **WHEN** the allow-list is read
- **THEN** it covers the Lisp family (`emacs-lisp`, `elisp`, `lisp`, `scheme`, `clojure`), shell (`sh`, `bash`, `zsh`, `shell`), `python`, `javascript`, `typescript`, `json`, `yaml`, `css`, `html`, `xml` and `sql`, or fewer where a language does not fit the size budget in the design

#### Scenario: Emacs Lisp block
- **WHEN** a note has a `#+begin_src emacs-lisp` block with a comment, a `defun`, a string and a number
- **THEN** each is drawn in `--syn-comment`, `--syn-keyword`, `--syn-string` and `--syn-number`, and the rest in ink on the sunken background

#### Scenario: Unknown language
- **WHEN** a block's language is `brainfuck` or the block is `#+begin_example`
- **THEN** the body renders in ink exactly as before

#### Scenario: Text is unchanged
- **WHEN** a block is highlighted
- **THEN** its text content equals the unhighlighted text, character for character

#### Scenario: Large block
- **WHEN** a block is over 200 lines
- **THEN** it renders plain without error

#### Scenario: Highlighting cannot load
- **WHEN** the language chunk fails to load
- **THEN** the block stays plain ink with no visible error

#### Scenario: Offline
- **WHEN** the app is offline after install
- **THEN** allow-listed blocks are still highlighted, because language support is lazy-loaded but precached

### Requirement: Delete note
The system SHALL offer "Delete note" as the last item of the note header's "…" menu, styled as destructive, for every note except the root note. Choosing it SHALL open a confirmation titled "Delete <title>?" that states how many notes link to it, with Cancel (focused) and Delete. Confirming SHALL delete the note's file, return to the previous screen and show the toast "Deleted <title>" with Undo for 4 seconds. Undo SHALL restore the file with the text shown. While the device is offline the item SHALL be disabled with the reason "Deleting needs a connection." Links to the deleted note SHALL be left as written and show as missing.

#### Scenario: Delete from the menu
- **WHEN** the user opens "…", chooses "Delete note" and confirms
- **THEN** the note is removed, the previous screen shows, and the toast "Deleted <title>" with Undo appears

#### Scenario: Confirmation names the damage
- **WHEN** three notes link to the note and the user chooses "Delete note"
- **THEN** the dialog reads "Delete <title>?" and says "3 notes link here and will show a missing link."

#### Scenario: One or no linking note
- **WHEN** one note links to the note, or none does, and the user chooses "Delete note"
- **THEN** the dialog says "1 note links here and will show a missing link." or "No other notes link here."

#### Scenario: Cancel
- **WHEN** the user presses Cancel or Escape in the dialog
- **THEN** nothing is deleted and focus returns to "…"

#### Scenario: Undo
- **WHEN** the user taps Undo within 4 seconds
- **THEN** the note is back at its path with the text it had, and the toast closes

#### Scenario: Offline
- **WHEN** the device is offline
- **THEN** "Delete note" is announced as disabled with "Deleting needs a connection."

#### Scenario: Changed since opened
- **WHEN** the note was changed on the server after the screen loaded and the user confirms
- **THEN** nothing is deleted, the screen says the note changed and reloads it

#### Scenario: Root note
- **WHEN** the user opens the root note's "…" menu
- **THEN** there is no "Delete note" item

### Requirement: Move a note to another folder
The system SHALL offer "Move to…" in the note header's "…" menu, after the MOC actions, for a file note that is not the root note, and SHALL open a sheet with the folders the server lists (the notes root first, as "Notes root"), a search field that has the focus, and for each folder its name with its parent path below it. Choosing a folder SHALL only select it; the primary button SHALL name the destination ("Move to <folder>", "Choose a folder" until one is chosen, "Moving…" while sent) and the destination file path SHALL be shown. The note's current folder SHALL be shown, disabled and marked "Current". When the destination's top-level folder gives the note another type than it has, the sheet SHALL say so before the button; the move is still allowed and no tags are rewritten. A move SHALL close the sheet and show a toast "Moved to <folder>" with Undo for 4 seconds, which moves the note back; the open note stays open and is read again so its path is current. A refusal SHALL keep the sheet open and show the server's message (a name collision adds "Pick another folder."; a folder that is gone clears the selection and refreshes the list). The item SHALL be disabled, focusable and announced with the reason, offline ("Moving needs a connection."), while this device holds unsynced text of the note ("Sync your changes before moving this note.") and while the note is in conflict.

#### Scenario: Menu entry
- **WHEN** a file note is open in Read mode and the "…" menu is opened
- **THEN** it lists "Link to MOC" and then "Move to…"; for the root note there is no "Move to…"

#### Scenario: Move with Undo
- **WHEN** the user chooses `archive`, presses "Move to archive" and the server moves the note
- **THEN** the sheet closes, the toast reads "Moved to archive" with Undo for 4 seconds, the note is read again, and Undo moves it back to its previous folder ("Moved back to <folder>")

#### Scenario: Type changes
- **WHEN** the user chooses `maps` for an untagged note under `permanent/`
- **THEN** the sheet says moving into maps makes it a MOC in Pocket and that the file itself does not change, and the move is still allowed

#### Scenario: Name taken
- **WHEN** the server answers that the destination already holds a note file of that name
- **THEN** the sheet stays open with the server's message and "Pick another folder.", the choice kept, and nothing is moved

#### Scenario: Folder gone
- **WHEN** the server answers that the chosen folder no longer exists
- **THEN** the sheet shows the message and that the list was refreshed, clears the choice and reloads the folders

#### Scenario: Unavailable
- **WHEN** the device is offline, holds an unsynced draft of the note, or the note is in conflict
- **THEN** "Move to…" is disabled with the reason under the menu items and nothing opens

#### Scenario: Long and deep names
- **WHEN** a folder has a long or deeply nested path
- **THEN** its name wraps instead of being cut off, its parent path truncates from the left so the nearest parent shows, and the whole path is available as the row's title

### Requirement: Heading controls in the read view
In Read mode every heading of a note, at any depth, including a map's `Notes` heading, SHALL have the edit pencil and the `⋯` button, and `⋯` SHALL offer Add under, Move and Delete with the behaviour `journal-today` gives them on Today (section actions menu, delete with Undo, the confirm for note headings, move mode, offline and keyboard). The controls SHALL NOT change the preamble or the file's `:ID:` drawer. In the read view, Add under, like editing, needs a connection.

#### Scenario: Same actions in a note
- **WHEN** the user opens `⋯` on a heading in the Note view
- **THEN** it offers Add under, Move and Delete, and they act on that note's file as they do on Today

#### Scenario: Offline
- **WHEN** the device is offline and a note is shown in Read mode
- **THEN** editing, adding under, moving and deleting are unavailable (the pencil and `⋯` are disabled), and the view says they need a connection
