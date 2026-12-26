## ADDED Requirements

### Requirement: Spelling is checked, never corrected automatically
Every editor on the shared setup (the note editor, the journal section editors and "Merge by hand") SHALL turn the browser's spelling check on and SHALL leave autocorrect off.

#### Scenario: Editor attributes
- **WHEN** any of those editors is open
- **THEN** its content element has `spellcheck="true"` and `autocorrect="off"`
