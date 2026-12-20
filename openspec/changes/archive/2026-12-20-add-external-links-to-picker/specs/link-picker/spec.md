## ADDED Requirements

### Requirement: Insert an external link
The system SHALL treat text in the picker's search field that begins with a URL scheme (`http:`, `https:`, `mailto:`, `tel:`, or any typed `scheme:` followed by a non-space character) as a link target and SHALL offer a "Web link" row above the note results, highlighted so Enter picks it. Picking it SHALL insert `[[<url>]]`, or `[[<url>][<text>]]` when text is given, at the cursor and place the cursor after the link. When text is selected, the selected text SHALL be the description and the Text field SHALL NOT be shown. Brackets and trailing backslashes in the URL and description SHALL be escaped as Emacs' `org-link-make-string` does. Note results SHALL still be searched below the row. The search field's placeholder SHALL be "Search notes or paste a link".

#### Scenario: Paste a URL
- **WHEN** the user pastes `https://stables.co/features` into the picker and picks the "Web link" row
- **THEN** the editor contains `[[https://stables.co/features]]` at the cursor and the cursor is after it

#### Scenario: URL with text
- **WHEN** the user types `Stables` in the Text field and picks the row for `https://stables.co`
- **THEN** the editor contains `[[https://stables.co][Stables]]`

#### Scenario: Selection becomes the description
- **WHEN** the word `Stables` is selected, the picker is opened and `https://stables.co` is pasted and picked
- **THEN** `Stables` is replaced by `[[https://stables.co][Stables]]` and no Text field was shown

#### Scenario: Brackets in a URL
- **WHEN** the URL contains `[` or `]`
- **THEN** they are backslash-escaped in the written link and the link parses back to the same URL

#### Scenario: Cursor in the ID line
- **WHEN** the cursor is in a locked `:ID:` line and a web link is picked
- **THEN** the document is unchanged and the toast "Links can't go in the ID line" is shown

#### Scenario: Not a URL
- **WHEN** the query is plain words such as `stables pricing`
- **THEN** no "Web link" row is offered and results are the usual note matches

### Requirement: Edit an existing link
When the link action is used with the cursor or selection inside a bracket link (`[[target]]` or `[[target][description]]`, `id:` or external), the system SHALL open an "Edit link" sheet showing the target and the text. Saving SHALL replace only that link's characters. For an `id:` target the target SHALL be shown as the note's title. The user SHALL be able to pick a different note or enter a URL as the new target. "Remove" SHALL replace the link with its description, or with its target when it has none. Cancel SHALL leave the document untouched.

#### Scenario: Edit an external link
- **WHEN** the cursor is inside `[[https://stables.co][Stables]]`, the target is changed to `https://stables.co/pricing` and the user saves
- **THEN** the link is `[[https://stables.co/pricing][Stables]]` and nothing outside it changed

#### Scenario: Retarget to a note
- **WHEN** the user opens Edit link on an external link and picks the note `Sample Note`
- **THEN** the link becomes `[[id:<ID of that note>][<kept text>]]`

#### Scenario: Remove
- **WHEN** the user chooses Remove on `[[https://stables.co][Stables]]`
- **THEN** the link is replaced by `Stables`

#### Scenario: Cursor outside any link
- **WHEN** the link action is used with the cursor not inside a link
- **THEN** the insert picker opens as before

#### Scenario: Cancel
- **WHEN** the user dismisses Edit link
- **THEN** the document is unchanged
