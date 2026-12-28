# Spec Delta

## Purpose

Defines how every wait in the app looks, sounds and fails, so quick loads show no flash, slow loads explain themselves next to what is waiting, and errors are never mistaken for loading.

## ADDED Requirements

### Requirement: Timing of a wait
The system SHALL show no loading indication for the first 200 ms of a wait, a placeholder or local indication from 200 ms, and a status naming what is loading from 2 seconds. Content SHALL replace them as soon as it is ready, with no minimum display time.

#### Scenario: Fast answer
- **WHEN** the content is ready within 200 ms
- **THEN** no placeholder, loading text or dimmed control is ever visible

#### Scenario: Slow answer
- **WHEN** the content takes three seconds
- **THEN** a placeholder is shown from 200 ms and a status such as "Loading this note…" from 2 seconds

#### Scenario: Ready just after the placeholder
- **WHEN** the content is ready at 210 ms
- **THEN** it is shown at once

### Requirement: One wait per screen
The system SHALL time a screen's wait from the user's action to its content, as one wait, even when code, the index and the data load one after another.

#### Scenario: Code, then data
- **WHEN** a screen's code takes 1.5 seconds and its data one second more
- **THEN** one placeholder is shown without being replaced or restarted, and the status appears 2 seconds after the action

### Requirement: Static themed placeholders
The system SHALL draw placeholders in the shape of the content they stand for, using theme tokens only, with no animation. Known parts such as titles, headers and navigation SHALL be shown for real.

#### Scenario: Cold note, day, list
- **WHEN** a note, a day, Tasks or search results load for the first time and take over 200 ms
- **THEN** the placeholder follows that screen's own layout, and the header does not move when the content arrives

#### Scenario: Every theme
- **WHEN** a placeholder is shown in any theme family, light or dark, or in forced colors
- **THEN** it is distinguishable from the background and uses no color of its own

#### Scenario: No motion
- **WHEN** a placeholder is shown, with or without reduced motion
- **THEN** nothing in it pulses, shimmers or moves

### Requirement: Feedback stays local
The system SHALL show a wait beside the control or part that is waiting, and SHALL keep content already on screen in place and readable meanwhile.

#### Scenario: Editor opens slowly
- **WHEN** the user taps Edit or a heading's pencil and the editor takes over 200 ms to load
- **THEN** the note's text stays where it is until the editor replaces it, and "Opening editor…" is shown by the control used

#### Scenario: Picker opens slowly
- **WHEN** a link, MOC or quick search picker is slow to open or to list notes
- **THEN** the control used shows that it is opening, or the open sheet keeps its field usable and shows the wait in its list

#### Scenario: Move
- **WHEN** the folder list is slow, or a chosen move is being sent
- **THEN** the wait is shown in the list, or on the Move button as "Moving…", and the rest of the sheet stays in place

#### Scenario: Queue
- **WHEN** the queued entries are being read, or one is being sent
- **THEN** the wait is shown in the list, or on that entry only

#### Scenario: Conflict
- **WHEN** a conflict's two versions or its merge editor are loading
- **THEN** no version, old or partial, is offered for a decision, and a slow merge editor leaves both versions on screen

#### Scenario: More results
- **WHEN** "Show more" is loading a page
- **THEN** the loaded rows stay and only the button shows the wait

### Requirement: Repeated actions while waiting
The system SHALL act once on a control whose action is waiting, and SHALL acknowledge the action at once when it sends a write.

#### Scenario: Second tap
- **WHEN** the user taps a control again while its action is waiting
- **THEN** no second request, sheet or write is started

#### Scenario: Leaving during the wait
- **WHEN** the user leaves the screen or closes the sheet while its code or data is loading
- **THEN** nothing opens or takes focus later on the screen now shown

### Requirement: Failure is not loading
The system SHALL replace a wait's indication with a plain message and a next action when it fails, beside the part that failed, including when the app's own code cannot be loaded.

#### Scenario: Data fails
- **WHEN** a load fails, before or after the placeholder appeared
- **THEN** the placeholder and status are gone and the error with Retry is shown

#### Scenario: Editor code fails to load
- **WHEN** the editor's code cannot be fetched
- **THEN** the note stays readable, any draft is kept, and "Could not open the editor." with Retry is shown

#### Scenario: Next page fails
- **WHEN** a "Show more" page fails
- **THEN** the loaded rows stay and the button can be used to try again

### Requirement: Waits are accessible
The system SHALL hide placeholders from assistive technology, mark the waiting region as busy, and announce a status politely, once, only when it appears at 2 seconds. Failures SHALL be announced when shown.

#### Scenario: Fast load with a screen reader
- **WHEN** content loads in under 2 seconds
- **THEN** no loading message is announced

#### Scenario: Slow load with a screen reader
- **WHEN** content takes three seconds
- **THEN** the specific status is announced once, and the region stops being busy when the content is there

#### Scenario: Keyboard focus
- **WHEN** a placeholder or preview is replaced by content or an error while a control has focus
- **THEN** focus stays on that control or its replacement and is never lost to the page body

#### Scenario: Waiting control
- **WHEN** a focused control is waiting
- **THEN** it keeps focus and its state is exposed, not shown by color alone
