# Spec Delta

## MODIFIED Requirements

### Requirement: Add a topic
The system SHALL add a topic as a new top-level `* <heading>` at the end of the file with optional body text beneath, creating the file when it does not exist. On a touch device, the Quick Add field SHALL offer the editor's formatting toolbar (link, list item, TODO, tag) fixed above the on-screen keyboard while the field has focus, acting on the field's text with its first line as the heading.

#### Scenario: Append at the end
- **WHEN** the user adds the topic `Another topic` to an entry that has two topics
- **THEN** `* Another topic` is the last heading in the file and earlier text is unchanged

#### Scenario: Toolbar in Quick Add
- **WHEN** the Quick Add field has focus on a phone with the keyboard up
- **THEN** a toolbar named "Formatting" with Insert link, List item, Toggle TODO and Add tag sits directly above the keyboard without covering the field, and Toggle TODO on `Buy milk` makes the field `TODO Buy milk`

### Requirement: Add under an existing topic
The system SHALL let the user add a subtopic under an existing heading: a child heading one level below it (`** ` under a `* ` topic, `*** ` under a `** ` one), whose text is the first typed line, with any further lines as its body. It SHALL be inserted at the end of the heading's subtree, after its last descendant and before the next heading of the same or a higher level, so existing children keep their order and the new one comes last; every other byte of the file SHALL stay unchanged. (Changed by Mason's decision on 2026-12-16; it replaces "appended at the end of that topic's body".) On a touch device, the subtopic field SHALL offer the same formatting toolbar as Quick Add, fixed above the keyboard while the field has focus.

#### Scenario: Append to a topic
- **WHEN** the user adds `Test` under the first of two `* ` topics
- **THEN** `** Test` appears after that topic's last line (its body and any subheadings) and before the second heading

#### Scenario: Add under any heading
- **WHEN** the user taps the add control of a `** ` heading that has a `*** ` child (Mason's decision on 2026-12-16: every heading at every level has one, next to its edit control)
- **THEN** the composer opens where the new heading will land, indented one level deeper with its stars in the margin, and adding writes a `*** ` heading after that heading's last descendant

#### Scenario: Subtopic with text
- **WHEN** the user types `Frost cloth` and, on the next line, `Over everything at dusk.` under a topic that already has subheadings
- **THEN** `** Frost cloth` follows the topic's last subheading's content, with `Over everything at dusk.` on the line below it

#### Scenario: Toolbar in the subtopic field
- **WHEN** the subtopic field has focus on a phone with the keyboard up
- **THEN** the same toolbar sits above the keyboard, the field and its Add and Cancel stay reachable by scrolling, and List item on the first line starts a body line `- ` under it
