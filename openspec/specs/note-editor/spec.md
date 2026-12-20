# note-editor Specification

## Purpose

Defines the raw org text editing surface, its keyboard accessory bar, the protected ID, the save flow, the offline edit state and the desktop and iPad layout.

## Requirements

### Requirement: Raw org text
The system SHALL edit the note as raw org text in a monospace surface with highlighting for headings, TODO keywords, tags, links, drawers, timestamps and `#+` keywords, and SHALL NOT reformat text the user did not change.

#### Scenario: Untouched text is byte-identical
- **WHEN** the user changes one line and saves
- **THEN** the resulting file differs from the original only on that line, including line endings and trailing newline

#### Scenario: Tags in edit mode
- **WHEN** a heading has tags
- **THEN** edit mode shows the raw `:tag1:tag2:` text, not chips

### Requirement: ID is locked
The system SHALL show the file-level `:ID:` property, and every heading-level `:ID:` property, as read-only and SHALL reject any edit that would change or delete it, with the same rules for both: an `:ID:` with a value is locked, an edit that would leave its property drawer invalid (or, for a heading, no longer directly under its heading line or planning line) is rejected, and server text folded into the editor bypasses the lock. A single change that removes a heading line together with its whole property drawer SHALL be allowed: the heading and its node are removed, as when the section is deleted in Emacs, and links to that ID are left as they are (dangling, as in Emacs, with no warning).

#### Scenario: Attempt to edit the ID
- **WHEN** the user tries to type inside the ID value
- **THEN** the text does not change and the line is labeled "ID locked"

#### Scenario: Select all and delete
- **WHEN** the user selects the whole document and deletes
- **THEN** the drawer and ID line remain

#### Scenario: Attempt to edit a heading ID
- **WHEN** the user tries to type inside the `:ID:` value in a heading's property drawer, or to remove that heading's stars while the drawer stays
- **THEN** the text does not change and the ID line is labeled "ID locked"

#### Scenario: Delete a heading with its ID
- **WHEN** the user selects a heading line together with its whole property drawer and deletes
- **THEN** the heading and its drawer are removed, and links elsewhere to its ID are left unchanged

#### Scenario: Select all and paste
- **WHEN** the user selects the whole document and pastes text
- **THEN** the file-level drawer and ID line remain and the pasted text is placed below the drawer

### Requirement: Keyboard accessory bar
The system SHALL show, above the on-screen keyboard, a bar with 44px targets for: insert link, heading level down (H−), heading level up (H+), new sibling heading (`*`), list item (`-`), TODO toggle, and tag (`:#:`).

#### Scenario: Heading level up
- **WHEN** the cursor is on `** Topic` and the user taps H+
- **THEN** the line becomes `* Topic` and the cursor stays in place

#### Scenario: New sibling heading
- **WHEN** the cursor is on a level-2 heading and the user taps `*`
- **THEN** a new level-2 heading line is inserted below the current heading's body and the cursor is placed after the stars

#### Scenario: TODO toggle cycles
- **WHEN** the user taps TODO on `* Task`, then again, then again
- **THEN** the line becomes `* TODO Task`, then `* DONE Task`, then `* Task`

#### Scenario: Tag helper
- **WHEN** the user taps `:#:` on a heading
- **THEN** a tag prompt opens with existing tags suggested and the choice is written in org tag syntax at the end of the heading

### Requirement: Bar follows the keyboard
In the full-note editor the system SHALL keep the accessory bar attached above the iOS keyboard and the cursor line visible when the keyboard opens. In a section field (a heading edited in place) the system SHALL NOT fix the toolbar to the keyboard: on a phone the toolbar SHALL sit inside the field's card, directly under the text, and the card SHALL end above the on-screen keyboard and the browser's form bar, so Save and Cancel stay visible with the keyboard up.

#### Scenario: Keyboard opens at the bottom of a long note
- **WHEN** the cursor is on the last line and the keyboard opens
- **THEN** the line is visible above the accessory bar

#### Scenario: Section field with the keyboard up
- **WHEN** a section field is open on a phone and the keyboard is up, with or without the browser's form bar above it
- **THEN** the toolbar is directly under the text inside the card, the card ends above the keyboard and the form bar, and Save and Cancel are fully visible

#### Scenario: Section field with the keyboard down
- **WHEN** a section field is open on a phone and the keyboard is down
- **THEN** the card is in the page with the toolbar still directly under the text, and no bar floats over the page

#### Scenario: Picker or tag prompt over a section field
- **WHEN** the link picker or the tag prompt opens from a section field's toolbar and then closes
- **THEN** the toolbar stays in place under the text throughout

### Requirement: Link insertion triggers
The system SHALL open the link picker from the accessory bar's insert-link control and when the user types `[[`.

#### Scenario: Typing double brackets
- **WHEN** the user types `[[`
- **THEN** the link picker opens and the typed text after `[[` is its initial query

### Requirement: Save flow
The system SHALL keep a local draft on every change, and SHALL commit and push on Done, on leaving the note, and after 5 seconds without typing, showing Saving then Saved.

#### Scenario: Idle save
- **WHEN** the user stops typing for 5 seconds
- **THEN** one commit with a `#pocket:` message is made and the status shows Saving then Saved

#### Scenario: App backgrounded mid-edit
- **WHEN** the app is closed with unsaved changes
- **THEN** the draft is restored on next open and offered for saving

### Requirement: Editing requires a connection
The system SHALL, when the device is offline, disable the Edit control for existing notes and show "Editing needs a connection" with an action "Add to today's journal instead".

#### Scenario: Tap Edit offline
- **WHEN** the device is offline and the user taps Edit on a note
- **THEN** Edit stays disabled, the message "Editing needs a connection" is shown, and the action opens the journal add flow from `offline-queue`

#### Scenario: Connection drops mid-edit
- **WHEN** the connection is lost while editing
- **THEN** the draft is kept locally, the status shows Not synced, and the text is saved when the connection returns

### Requirement: Desktop and iPad editing layout
The system SHALL, at widths of 1024px and above, show the editor in the main column with the note outline and backlinks beside it, an inline toolbar with the same actions as the accessory bar, and keyboard shortcuts for insert link, heading level and TODO.

#### Scenario: Insert link by shortcut
- **WHEN** the user presses the insert-link shortcut on a hardware keyboard
- **THEN** the link picker opens as a popover anchored to the cursor

#### Scenario: iPad with the on-screen keyboard
- **WHEN** an iPad shows the on-screen keyboard
- **THEN** the accessory bar is used instead of the inline toolbar

### Requirement: Stale base
The system SHALL record the revision a draft was started from and, if the note changed upstream meanwhile, hand the save to the conflict flow in `sync-and-conflict` instead of overwriting.

#### Scenario: Note changed in Emacs while editing
- **WHEN** the same note was committed upstream after the user opened it
- **THEN** non-overlapping changes merge silently and overlapping changes open the conflict view

### Requirement: Edit shows the editor without the read header
The system SHALL, in Edit, hide the read view's note header (the type and parent line, the title, the meta line and the tag chips), while the controls that leave Edit (Done and the Read/Edit toggle) stay available. (C32, Mason's decision on 2026-12-17; code in conformance batch B5.)

#### Scenario: Toggle to Edit (C32)
- **WHEN** the user toggles a note from Read to Edit
- **THEN** the editor follows the note's controls directly, the read header's title, meta line and tag chips are not shown, and Done and the toggle remain reachable
- **AND** the note's header row (Back, the sync status, the Read/Edit toggle and Done) is followed by the note title as a muted reading-serif sub-header, the text sits on the raised surface (edge to edge on phones), and the tags stay as the raw `#+filetags:` text in the editor

### Requirement: Folded drawer and short IDs are phase 2
The system SHALL NOT include drawer folding or ID abbreviation in the MVP, where the editor shows the file-level `:PROPERTIES:` drawer and every `id:` link target in full. It is planned as phase 2 (task 15.4, C32): the file-level drawer folded to one line that keeps the "ID locked" label, and `id:` link targets shown as their first 4 characters plus "…", both display-only CodeMirror decorations.

#### Scenario: Folding leaves the text unchanged (phase 2, not yet implemented)
- **WHEN** a note is open in the editor with its drawer folded and its `id:` targets abbreviated, and the user edits a line elsewhere and saves
- **THEN** the document text, copied text and the saved file hold the full drawer and the full IDs, and the file differs from the original only on the edited line

#### Scenario: ID lock rules unaffected by folding (phase 2, not yet implemented)
- **WHEN** the drawer is folded and the user selects the whole document and deletes, or pastes over it
- **THEN** the rules of "ID is locked" apply exactly as with the drawer unfolded: the drawer and ID line remain and the fold still shows "ID locked"

### Requirement: Source blocks are highlighted in the editor
The system SHALL color the body of a `#+begin_src <lang>` block in the editor with the `--syn-*` tokens under the same allow-list, size cap and plain fallback as "Source blocks are highlighted" in the read view (the editor cannot see where a block ends, so it colors a block's first 200 lines or 20 KB and leaves the rest plain), without changing the text, the cursor, selection or undo history, and without noticeable typing lag in a block at the size cap. Org syntax outside source blocks keeps its existing org colors.

#### Scenario: Editing inside a source block
- **WHEN** the user types in an `emacs-lisp` block
- **THEN** the new text is colored as they type and the caret never jumps

#### Scenario: Source block after a heading
- **WHEN** a note has a heading, a TODO line and a `src` block
- **THEN** the heading and TODO keep their org colors and only the block body uses `--syn-*`

#### Scenario: Unknown language in the editor
- **WHEN** a block's language is not on the allow-list
- **THEN** its body is drawn as one plain code color as before

#### Scenario: Colors follow the theme
- **WHEN** the theme changes while a note is open in the editor
- **THEN** the block's colors change with no reload and no cursor loss
