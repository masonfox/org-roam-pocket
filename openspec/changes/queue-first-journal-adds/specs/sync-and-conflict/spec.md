# Spec Delta

## ADDED Requirements

### Requirement: Adds sending while online show Saving
The system SHALL show Saving, not N queued, while the device is online and journal entries that have not failed are waiting, being sent, or not yet shown in their day.

#### Scenario: Two quick adds
- **WHEN** two entries are added quickly while online
- **THEN** the status reads Saving until both are in the day, then Saved
