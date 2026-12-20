# Spec Delta

## ADDED Requirements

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
