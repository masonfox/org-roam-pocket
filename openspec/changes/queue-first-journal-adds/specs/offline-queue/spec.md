# Spec Delta

## ADDED Requirements

### Requirement: Every add is stored first
The system SHALL store every new journal topic or subtopic in the device queue before sending it, online or offline, and SHALL send it in the background in captured order.

#### Scenario: Online add
- **WHEN** the user adds a topic while online and the server is slow to answer
- **THEN** the entry is on the device and shown as a card before the server answers

#### Scenario: App closed before the answer
- **WHEN** the app is closed right after an add and opened again
- **THEN** the entry is in the day exactly once, or still waiting and then sent exactly once

### Requirement: Wait for the server when the device cannot store
The system SHALL, when the device cannot store an entry and no earlier entry waits, send it while online with the composer holding the text until the server answers. Otherwise it SHALL keep the text in the composer with the reason.

#### Scenario: Storage refused online
- **WHEN** the device refuses to store and the user adds a topic online with nothing waiting
- **THEN** the field is read-only until the server answers, and empties only if the topic was added

#### Scenario: Storage refused with entries waiting
- **WHEN** the device refuses to store while an earlier entry waits
- **THEN** nothing is sent and the text stays in the composer with the reason

### Requirement: A sent entry stays until the day shows it
The system SHALL keep a sent entry's card until the day shows the added text, replacing one with the other with no frame showing both or neither. A sent entry SHALL NOT be sent again, deleted or counted as waiting.

#### Scenario: Slow re-read
- **WHEN** the server has answered and reading the day takes several seconds
- **THEN** the card stays until the heading appears in its place

#### Scenario: Delete while the day is read
- **WHEN** an entry has been sent and the day is not yet read
- **THEN** it offers no Delete

#### Scenario: First add of a day
- **WHEN** the first topic of a day is sent
- **THEN** the card stays until the new day shows it, with no loading line in between

### Requirement: Waiting entries read as sending when online
The system SHALL mark an entry that has not failed as `sending` (or `sending · under <topic>`) while the device is online, and as `queued` while it is offline.

#### Scenario: Connection lost while waiting
- **WHEN** the device goes offline with an entry waiting
- **THEN** its marker changes from `sending` to `queued`

### Requirement: Failures that may clear retry on a timer
The system SHALL retry an entry whose send got no answer or a failure that may clear, with growing delays of at most five minutes, while the app is visible and online, keeping later entries behind it.

#### Scenario: Server back without a lifecycle event
- **WHEN** the server is unreachable for a minute while the app stays open and then returns
- **THEN** the waiting entries are sent in order without the user doing anything

### Requirement: A refused entry does not block later entries
The system SHALL keep an entry the server refuses as invalid or conflicting (400 or 409) with the reason, SHALL NOT retry it unchanged on its own, and SHALL send the entries behind it.

#### Scenario: Refusal then a good entry
- **WHEN** the first waiting entry is refused and a second one waits
- **THEN** the second is added and the first stays, marked `not added` with the reason

### Requirement: Recover a refused entry
The system SHALL offer Copy and Delete on every failed entry, and Edit on a refused one, on Today and in the queued list. Saving an edit SHALL store the new text before sending it again. An entry whose outcome is unknown SHALL NOT be editable.

#### Scenario: Edit and resend
- **WHEN** the user edits a refused entry and saves
- **THEN** the new text is stored on the device and sent

#### Scenario: Composer holds other text
- **WHEN** an entry is refused while the composer holds another draft
- **THEN** the draft is unchanged and the refused text is on its card

### Requirement: Day edits wait for pending adds
The system SHALL hold editing, moving and deleting on a day while one of its entries is being added, saying the note is still saving, and SHALL keep its composers usable. The hold SHALL end when the day shows the entries or one of them fails.

#### Scenario: Pencil right after an add
- **WHEN** the user taps the last topic's pencil right after adding another topic
- **THEN** no field opens until the day shows the new topic, and saving then does not conflict

#### Scenario: Send fails
- **WHEN** an entry for the day fails to send
- **THEN** the pencils work again

### Requirement: Task checkboxes wait for pending adds
The system SHALL hold completing and reopening a task that lives in a day's journal while one of that day's entries is being added, saying the note is still saving. Tasks in other notes and days SHALL stay usable. The hold SHALL end when the day shows the entries or one of them fails.

#### Scenario: Checkbox right after an add
- **WHEN** the user taps a task of the day right after adding to that day
- **THEN** the task is unchanged, the still-saving sentence shows, and completing it afterwards does not conflict

#### Scenario: Task in another note
- **WHEN** a day has a pending add and the user completes a task elsewhere
- **THEN** it completes as usual

### Requirement: Consecutive subtopics share their topic
The system SHALL add a queued subtopic at the end of its topic when, since it was typed, that topic only gained whole lines at its end.

#### Scenario: Two subtopics before a re-read
- **WHEN** two subtopics are added under one topic before the day is read again
- **THEN** both are under that topic in order and no topic is duplicated

#### Scenario: Topic text rewritten
- **WHEN** existing text of the topic changed elsewhere before the subtopic is sent
- **THEN** the subtopic is appended as a new topic named after the original, as before

## MODIFIED Requirements

### Requirement: Queue new journal text
The system SHALL accept new journal text offline as a new topic or as text under an existing topic, store it durably on the device, and show it in Today marked "queued". Each queued entry on Today SHALL be a card with a dashed 1px `--status-queued` border, and a queued topic's title SHALL use the display serif like other titles. (C16, Mason's decision on 2026-12-17; code in conformance batch B4.)

#### Scenario: Queued entry card (C16)
- **WHEN** a topic and a subtopic are queued while offline
- **THEN** each is shown on Today in its own card with a dashed 1px `--status-queued` border and the `--radius-md` corners (the radius closest to the design's 12px), with `queued` or `queued · under <topic>` in the status colour at the right of the card's top row (above the title when both do not fit on one line), and each queued title is set in the same serif, weight and size as the day's other titles of its level

#### Scenario: Card while sending
- **WHEN** an entry is added while online
- **THEN** it has the same card, with `sending` in place of `queued`

#### Scenario: Queue a topic
- **WHEN** the user adds the topic "Sample topic" while offline
- **THEN** it appears in Today with a `queued` marker and the count increases by one

#### Scenario: Queue under an existing topic
- **WHEN** the user adds a line under an existing topic while offline
- **THEN** the line is shown under that topic marked `queued · under <topic>`

#### Scenario: Earlier add moves the headings
- **WHEN** an earlier entry is added above the topic a waiting subtopic belongs to
- **THEN** the waiting card stays under its topic

### Requirement: Append-only replay
The system SHALL replay queue entries in the order captured by appending them to the target day's journal file, never overwriting existing text, creating the file with the standard header when it does not exist.

#### Scenario: Day file created by Emacs meanwhile
- **WHEN** Emacs created the day's file while the device was offline
- **THEN** the queued text is appended to that file after pulling

#### Scenario: Under-topic target is gone
- **WHEN** a queued line targets a topic that no longer exists
- **THEN** it is appended as a new topic named after the original topic

#### Scenario: Refused entry sent later
- **WHEN** a refused entry is edited after later entries were added
- **THEN** it is appended after them

### Requirement: Flush triggers
The system SHALL flush the queue when the app opens, when connectivity returns, when the app returns to the foreground, when an entry is added or a refused one is saved, and on the retry timer, and SHALL NOT depend on background sync support.

#### Scenario: iOS home-screen app
- **WHEN** the user reopens the installed app on a device that cannot run background sync
- **THEN** the queue flushes on open

### Requirement: Failed replay surfaces
The system SHALL show Conflict or Not synced if a replayed entry cannot be added or pushed, keeping the entry in the queue and listing it in the error detail.

#### Scenario: Push fails on flush
- **WHEN** the queue flush cannot push
- **THEN** the entries remain queued and the status shows Not synced
