# Spec Delta

## ADDED Requirements

### Requirement: Image names its build
The system SHALL, when building the production image, stamp the PWA with the root package version and the commit SHA passed to the build, and SHALL still build when no SHA is passed. CI SHALL pass the workflow's commit SHA to every image build.

#### Scenario: SHA passed
- **WHEN** the image is built with build argument `COMMIT_SHA` set to a 40-character commit SHA
- **THEN** the served PWA bundle contains the root package version and the SHA's first 7 characters

#### Scenario: No SHA
- **WHEN** the image is built without `COMMIT_SHA`
- **THEN** the build succeeds and the PWA reports the root package version with `dev` as its commit

#### Scenario: Invalid SHA
- **WHEN** `COMMIT_SHA` is not 7 to 40 hexadecimal characters
- **THEN** it is ignored, and the image build reports `dev` as its commit (the build context has no git checkout)
