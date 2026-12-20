# Spec Delta

## MODIFIED Requirements

### Requirement: Recent notes by default
The system SHALL show recently opened or edited notes before any query, each row with a type label, the title and one line of meta (relative date plus backlink or note count). The list SHALL be the same notes, in the same order, as the sidebar's Recent list, at every screen width. On phones Find's default list is the only place Recent notes are listed (there is no Recent tab).

#### Scenario: Opening Find
- **WHEN** the Find tab opens with an empty query
- **THEN** the list is headed "Recent" and shows rows such as `PERSON · Sample Person · Yesterday · 4 backlinks`

#### Scenario: Same notes as the sidebar
- **WHEN** the app is open at 1024px or wider and Find has an empty query
- **THEN** Find's Recent rows are the same notes, in the same order, as the sidebar's Recent list

#### Scenario: Phone has no other Recent
- **WHEN** a phone user wants a recently opened note
- **THEN** it is in Find's default list, one tap from the Find tab
