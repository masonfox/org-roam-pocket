# Spec Delta

## MODIFIED Requirements

### Requirement: Read-only fallback
The system SHALL start in read-only mode when the key is missing or unusable, serving notes from the clone and showing why writes are disabled.

#### Scenario: Key missing
- **WHEN** the secret file is absent
- **THEN** reading works, editing and creation are disabled, and Settings shows "Writes disabled: no deploy key"
