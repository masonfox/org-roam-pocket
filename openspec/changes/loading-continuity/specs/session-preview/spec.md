# Spec Delta

## Purpose

Lets a user return to a note or journal day they just viewed without a loading screen, by showing a short-lived read-only preview while the server is asked again, and never letting that preview become the base of an edit.

## ADDED Requirements

### Requirement: Preview on return
The system SHALL, when the user returns to a note or journal day left no more than five minutes ago, show the last copy the server gave for it in the first frame, in Read, in place of a loading state.

#### Scenario: Back to a note
- **WHEN** the user leaves a loaded note for Find and opens the same note again two minutes later, with the server answering slowly
- **THEN** the note's text is shown at once and no loading line or placeholder appears

#### Scenario: Back to Today
- **WHEN** the user opens a note from Today and goes back within five minutes
- **THEN** the day's topics are shown at once

#### Scenario: Too old
- **WHEN** the user returns more than five minutes after leaving, including after the device slept
- **THEN** no preview is shown and the screen loads as on a first visit

#### Scenario: Never loaded
- **WHEN** the earlier visit ended before the server answered, or showed only the device's offline copy
- **THEN** no preview is shown

### Requirement: Preview matches exactly
The system SHALL show a preview only for the same note ID or the same calendar date it was taken from. A day's preview SHALL also need the current index to name the same note for that date.

#### Scenario: Midnight passes
- **WHEN** Today was left at 23:58 and is opened again at 00:01
- **THEN** the new day is shown without any of the previous day's text

#### Scenario: Stepping between days
- **WHEN** the user steps from one day to another whose answer is slow
- **THEN** the first day's text is not shown under the second day's title

#### Scenario: Day's note changed or gone
- **WHEN** the index now names another note for the date, or none
- **THEN** the old preview is not shown

### Requirement: Every return asks the server
The system SHALL request the note again on every return, whatever the preview's age, and SHALL replace the preview with the answer.

#### Scenario: Nothing changed
- **WHEN** the answer has the same text and details as the preview
- **THEN** nothing on screen moves, focus and text selection stay, and the editing controls become available

#### Scenario: Changed elsewhere
- **WHEN** Emacs changed the note while the user was away
- **THEN** the new text replaces the preview without user action, keeping the reader's place where the heading being read still exists

#### Scenario: Late answer for another screen
- **WHEN** the user moves to another note or day before the answer arrives
- **THEN** that answer changes neither the text nor the scroll position of the screen now shown

### Requirement: Preview is read-only
The system SHALL NOT start an edit, a draft or any write based on a note's text from a preview. Such controls SHALL wait for the server's copy and say why when used. Reading, scrolling, copying, following links and adding a new topic to the day SHALL keep working.

#### Scenario: Edit tapped too early
- **WHEN** the user taps Edit, a heading's pencil, "Add under", Move or Delete while the preview is being checked
- **THEN** nothing opens or is written, and "Checking for changes…" is shown by the control

#### Scenario: Base of the next edit
- **WHEN** the note changed elsewhere, the answer has arrived and the user then edits and saves
- **THEN** the edit starts from the new text and revision, not the preview's

#### Scenario: Quick Add meanwhile
- **WHEN** the user adds a new topic to Today while its preview is being checked
- **THEN** the topic is sent or queued as usual

### Requirement: Local text comes first
The system SHALL NOT show a preview for a note while this device holds unsettled text for it: a draft, a conflict, an open subtopic text or a save not yet answered. Those SHALL open as they do today, and a preview SHALL never change, replace or delete them.

#### Scenario: Draft on this device
- **WHEN** the user returns to a note with an unsaved draft
- **THEN** no preview is shown, and the draft opens in Edit once the note has loaded

#### Scenario: Save still out
- **WHEN** the user returns while a save of the note is unanswered
- **THEN** no preview is shown and the "still saving" behaviour is unchanged

#### Scenario: Open as note
- **WHEN** a note is opened to be edited at once ("Open as note", or just created)
- **THEN** no preview is shown and Edit opens on a fresh read

### Requirement: Queue and offline behaviour stay
The system SHALL show queued entries from the queue itself, never from a preview, and SHALL keep the offline copy, its "From cache" indication and the offline limits on editing as they are.

#### Scenario: Entry sent while away
- **WHEN** an entry queued for the day is sent while the user is on another screen
- **THEN** returning never shows the day without that entry: the old preview is not used

#### Scenario: Return while offline
- **WHEN** the device is offline and the user returns to a previewed note
- **THEN** the device's own copy takes the preview's place with its "From cache" indication, and editing stays disabled

### Requirement: Own writes drop previews
The system SHALL drop a note's preview when the app begins a write that can change it, and SHALL NOT keep a copy requested before that write. When the affected notes are not known, it SHALL drop all previews.

#### Scenario: Task completed
- **WHEN** a task in a previewed note is completed from Tasks and the note is then opened
- **THEN** the text from before the completion is not shown

#### Scenario: Old answer after a save
- **WHEN** a read started before a save is answered after it
- **THEN** that answer is not kept as a preview

### Requirement: Failed check
The system SHALL keep a preview on screen, read-only, when the check fails, with a message and Retry. It SHALL remove the preview when the server says the note does not exist.

#### Scenario: Server not reached
- **WHEN** the check fails or the server is restarting, and the device has no copy of its own to show
- **THEN** the preview stays with "Could not check for changes." and Retry, and the editing controls stay unavailable

#### Scenario: Retry works
- **WHEN** the user taps Retry and the server answers
- **THEN** the message goes and the controls become available on the server's copy

#### Scenario: Note deleted elsewhere
- **WHEN** the server answers that the note does not exist
- **THEN** the preview is removed and the usual not-found state is shown

### Requirement: Scroll position on return
The system SHALL show a preview at the scroll position the user left it at. A link to a heading, or the user's own scrolling, SHALL take precedence.

#### Scenario: Halfway down a long note
- **WHEN** the user leaves a long note halfway down and returns, by Back or by opening it again
- **THEN** the same text is at the top of the screen, and it stays there when the server's identical copy arrives

#### Scenario: Link to a heading
- **WHEN** the user opens the note through a link to one of its headings
- **THEN** that heading is shown, not the old position

#### Scenario: User scrolls first
- **WHEN** the user scrolls before the server's answer arrives
- **THEN** the answer does not scroll the page back

### Requirement: Previews are bounded and temporary
The system SHALL keep previews in memory only, for at most 20 screens and 2 million characters of text, dropping the least recently used first. They SHALL NOT be written to device storage and SHALL be gone after a reload.

#### Scenario: Many notes opened
- **WHEN** the user opens more notes than the limit within five minutes
- **THEN** the oldest load as on a first visit and the recent ones show previews

#### Scenario: Very large note
- **WHEN** one note alone is over the text limit
- **THEN** it is not kept, and other previews are not dropped for it

#### Scenario: Reload
- **WHEN** the app is reloaded
- **THEN** no preview exists and nothing about them is in device storage
