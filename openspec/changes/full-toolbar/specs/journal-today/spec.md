## MODIFIED Requirements

### Requirement: Add a topic
The system SHALL add a topic as a new top-level `* <heading>` at the end of the file with optional body text beneath, creating the file when it does not exist. On a touch device, the Quick Add field SHALL offer the editor's formatting toolbar (every action of note-editor's "Keyboard accessory bar") fixed above the on-screen keyboard while the field has focus, acting on the field's text with its first line as the heading.

#### Scenario: Append at the end
- **WHEN** the user adds the topic `Another topic` to an entry that has two topics
- **THEN** `* Another topic` is the last heading in the file and earlier text is unchanged

#### Scenario: Toolbar in Quick Add
- **WHEN** the Quick Add field has focus on a phone with the keyboard up
- **THEN** a toolbar named "Formatting" with every formatting action sits directly above the keyboard without covering the field, and Toggle TODO on `Buy milk` makes the field `TODO Buy milk`

## ADDED Requirements

### Requirement: Quote blocks and headings in new entries
The text of a new topic or subtopic (first line its heading) SHALL accept a complete `#+begin_quote` / `#+end_quote` block with no heading line inside, and heading lines at the new heading's level or deeper. The app and the server SHALL refuse a shallower heading line, any other `#+` line, an `:ID:` line under a heading line, and a first line that is only stars. In a composer or Add under field, H− and H+ on the first line SHALL change nothing and SHALL say that its level is set when added.

#### Scenario: A quote in a subtopic
- **WHEN** the user adds a subtopic whose body is a quote block
- **THEN** the block is written under the new heading and every other byte of the file is unchanged

#### Scenario: A shallower heading
- **WHEN** a subtopic under a `* ` topic holds a body line `* Other`
- **THEN** Add is disabled with the reason, and the server refuses it
