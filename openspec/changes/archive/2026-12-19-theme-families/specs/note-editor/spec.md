# Spec Delta

## ADDED Requirements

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
