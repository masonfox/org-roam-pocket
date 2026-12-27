## ADDED Requirements

### Requirement: Composer toolbar without a touch keyboard
Without a touch keyboard, the "Add to today…" composer and an open subtopic composer SHALL each show the editor's inline toolbar above the field, acting on that field's text with its first line as the heading. Offline it SHALL have no link button.

#### Scenario: Both composers on a desktop
- **WHEN** Today is open at 1280px with a mouse and the subtopic composer is open
- **THEN** each composer has a toolbar named "Formatting" above its field, and each toolbar changes only its own field

#### Scenario: Offline
- **WHEN** the device goes offline
- **THEN** neither toolbar offers Insert link, and `Mod-k` and `[[` open no picker

#### Scenario: A section field is open
- **WHEN** a section of the day is being edited, so "Add to today…" is disabled
- **THEN** that composer's toolbar is out of use and only the section field's shows, with nothing moving

#### Scenario: The toolbar cannot load
- **WHEN** the toolbar's code cannot be fetched
- **THEN** Today and both composers still work, without the toolbar

### Requirement: Link picker shortcuts in composers
In both composers, typing `[[` SHALL open the link picker on every device, and `Mod-k` SHALL open it without a touch keyboard. A pick SHALL write `[[id:<ID>][<description>]]` at the caret, replacing the typed `[[` and query or the selection, which becomes the description. Dismissing the picker or tag prompt SHALL keep the composer, its text and its focus.

#### Scenario: Mod-k with a selection
- **WHEN** `the layout` is selected in a composer, the user presses `Mod-k` and picks a note
- **THEN** `the layout` is replaced by a link to that note with `the layout` as its description

#### Scenario: Typing brackets
- **WHEN** the user types `[[` in a composer and picks a note
- **THEN** the typed `[[` is replaced by the link and nothing is added to the day

#### Scenario: Escape
- **WHEN** the user presses Escape in the picker or the tag prompt
- **THEN** it closes and the composer keeps its text and focus
