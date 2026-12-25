## ADDED Requirements

### Requirement: Release-time versioning
A pull request that delivers a feature, fix, documentation or CI change SHALL NOT change the version in `package.json` or `package-lock.json`. A release SHALL be a separate pull request that changes only the version, covering everything merged since the last `v<version>` tag: a minor release if any of it adds a feature or changes behaviour, otherwise a patch release. The release notes SHALL list the pull requests merged since the previous release.

#### Scenario: Feature merged
- **WHEN** a feature pull request is merged to `main`
- **THEN** the version is unchanged, the SHA tag is published, `latest` moves if that commit still heads `main`, and no release is created

#### Scenario: Release cut after several merges
- **WHEN** a version-only pull request is merged after two other pull requests since the last tag
- **THEN** the new release's notes list both of them
