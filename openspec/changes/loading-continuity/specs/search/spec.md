# Spec Delta

## ADDED Requirements

### Requirement: Find restores its results
The system SHALL, when the user returns to Find within five minutes, show the same results at once: the exact query as typed, the mode, the type chip, every page loaded with "Show more", and the scroll position. After five minutes it SHALL still restore the query, mode and chip and load the results again.

#### Scenario: Back from a full-text result
- **WHEN** the user searches full text for `seed  order` under the Notes chip, loads a second page, opens a result far down and goes back
- **THEN** the field holds `seed  order` with both spaces, Full text and Notes are selected, both pages are shown at the same position, and "Searching…" does not appear

#### Scenario: Back from a title result
- **WHEN** the user opens a title result found after "Show more" and goes back
- **THEN** the same number of rows is shown at the same position

#### Scenario: Another query from an address or quick search
- **WHEN** Find is opened with a query of its own, such as `#/find?q=compost&mode=text`
- **THEN** that query is searched and no earlier results or position are used

### Requirement: Restored results are checked again
The system SHALL ask the server again for restored full-text results. It SHALL NOT show results of one query, mode or chip as those of another.

#### Scenario: Notes unchanged
- **WHEN** the notes have not changed since the results were loaded
- **THEN** the pages and position stay as they are

#### Scenario: Notes changed
- **WHEN** the notes changed meanwhile
- **THEN** as many pages as were shown are loaded again and replace the old ones together

#### Scenario: Check fails
- **WHEN** the check fails
- **THEN** the restored results stay with "Could not refresh results." and Retry

#### Scenario: Query edited during the check
- **WHEN** the user changes the query before the check is answered
- **THEN** the late answer is ignored

### Requirement: Focus on return to Find
The system SHALL NOT move the page to the search field when it restores a scroll position. Focus SHALL go to the result that was opened, when it is still listed.

#### Scenario: Keyboard user goes back
- **WHEN** a result was opened with the keyboard and the user goes back
- **THEN** that result has focus and the page has not scrolled to the field

#### Scenario: Fresh visit
- **WHEN** Find is opened with nothing to restore
- **THEN** its field takes focus as before
