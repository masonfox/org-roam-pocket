# Spec Delta

## ADDED Requirements

### Requirement: Date picker on touch devices
The system SHALL open the device's date picker when the user taps the "Pick a date" control on a phone or tablet (iOS Safari and Android Chrome), without depending on `showPicker()`, which some browsers provide but do not honour for date inputs.

#### Scenario: Tap on an iPhone
- **WHEN** the user taps "Pick a date" on Today in iOS Safari
- **THEN** the tap lands on the native date input and the iOS date picker opens

#### Scenario: Pick a day without a file
- **WHEN** the user picks 2026-11-20, which has no journal file
- **THEN** the app shows `#/today/2026-11-20` with the empty state, and `journal/2026-11-20.org` is created only when the first text is added
