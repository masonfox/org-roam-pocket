# Spec Delta

## ADDED Requirements

### Requirement: Build identity in More
The system SHALL show, in the More tab's app information, the release version of the running build and the short (7-character) commit it was built from, as `<version> (<commit>)`, and `<version> (dev)` when the build had no known commit. The values SHALL come from the build, never from text written in the app's source.

#### Scenario: Published build
- **WHEN** the user opens More on a build made from commit `abc1234…` at release version 0.1.3
- **THEN** the About section's Version row reads `0.1.3 (abc1234)`

#### Scenario: Build without a commit
- **WHEN** the app was built with no commit SHA given and no git checkout available
- **THEN** the Version row reads the release version followed by `(dev)`, and never `0.0.0`

#### Scenario: New deploy
- **WHEN** a new build is deployed and the user accepts the app's "new version" reload
- **THEN** the Version row shows the new build's version and commit
