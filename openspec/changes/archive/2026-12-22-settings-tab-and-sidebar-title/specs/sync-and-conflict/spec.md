# Spec Delta

## MODIFIED Requirements

### Requirement: Credentials stay out of sight
The system SHALL read the deploy key only from the mounted secret file, never log it or return it from any endpoint, and refuse to start writing if the file's mode is not 600.

#### Scenario: Key file too open
- **WHEN** the key file is group-readable
- **THEN** the app starts in read-only mode and the Settings tab shows "Writes disabled: key file permissions"
