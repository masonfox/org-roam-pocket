## MODIFIED Requirements

### Requirement: Add under an existing topic
The system SHALL let the user add a subtopic under an existing heading: a child heading one level below it (`** ` under a `* ` topic, `*** ` under a `** ` one), whose text is the first typed line, with any further lines as its body. It SHALL be inserted at the end of the heading's subtree, after its last descendant and before the next heading of the same or a higher level, so existing children keep their order and the new one comes last; every other byte of the file SHALL stay unchanged. (Changed by Mason's decision on 2026-12-16; it replaces "appended at the end of that topic's body".) The composer SHALL be one block with no box of its own: the field's bare text where the new heading will land, the new heading's stars in the margin and a rule at its left, as a section edited in place. Focus SHALL change no size or indent; the field's height SHALL follow its text, up to six lines. On a touch device, Cancel and Add SHALL sit at the end of the same bar as the formatting toolbar (as a section field's Cancel and Save), shown for as long as the composer is open: on the keyboard when it is up, on the tab bar when it is not; on a phone the Quick Add composer SHALL be hidden meanwhile. Elsewhere Cancel and Add SHALL follow the field.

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
- **WHEN** the subtopic composer is open on a phone with the keyboard up, however long its text
- **THEN** the toolbar, Cancel and Add are in one bar directly above the keyboard, the field ends above the bar, and List item on the first line starts a body line `- ` under it

#### Scenario: Same box resting and focused
- **WHEN** the subtopic field takes or loses the focus
- **THEN** its size and position do not change
