# Spec Delta

## MODIFIED Requirements

### Requirement: Edit a heading in place
The system SHALL show an edit control on every heading of the day shown on Today, at any depth, that turns that heading's section into an editable field on Today. A section SHALL be the heading line and its own body, up to its first child heading or the next heading of the same or a higher level; children SHALL keep their own edit controls. The field SHALL show the section's raw org text. Saving SHALL be the note save of the whole file, with the edited section spliced into the text loaded at its revision, sent with that revision as its base: every byte outside the section SHALL stay unchanged, and the save SHALL behave as the editor's does (drafts kept on the device, Not synced, a conflict keeping the draft and committing nothing, overlapping edits never joined). Cancel SHALL discard the field's changes. The section field and the note editor SHALL share one draft per note: a draft from either SHALL open in the other and SHALL never be silently overwritten. Only one section SHALL be open at a time, and adding to that day SHALL wait until it closes. Save and Cancel SHALL share one row below the toolbar, right-aligned with Save, the primary action, furthest right and Cancel immediately to its left, and SHALL stay fully visible and tappable with the on-screen keyboard open. (Added by Mason's decision on 2026-12-16; placement by his decision on 2026-12-19.)

#### Scenario: Edit one section
- **WHEN** the user edits the section of `* Market` on Today and saves
- **THEN** one commit changes only that section's bytes, and Today shows the saved text

#### Scenario: Section with children
- **WHEN** the user opens the edit control of a topic that has subheadings
- **THEN** the field holds the topic's heading line and its own text only, and each subheading keeps its own edit control

#### Scenario: Same section changed elsewhere
- **WHEN** the section was changed elsewhere after Today loaded it and the user saves overlapping changes
- **THEN** the conflict is shown, the draft is kept and nothing is committed

#### Scenario: Unsaved section after a reload
- **WHEN** a section's changes could not be sent and the app is reloaded
- **THEN** Today opens that section's field again with the unsaved changes, and the note editor shows the same draft

#### Scenario: Save and Cancel reachable with the keyboard open
- **WHEN** a section field is open on a phone with the keyboard up, with the browser's form bar above it or without (an installed app)
- **THEN** the text, the toolbar, Cancel and Save are all fully visible above the keyboard and the form bar, Save is the rightmost action, and a long text scrolls inside the field while the toolbar and both buttons stay put

#### Scenario: Landscape
- **WHEN** the phone is held wide but short (landscape) with the keyboard up
- **THEN** the toolbar sits on the left and Cancel and Save on the right of one footer row, still above the keyboard
