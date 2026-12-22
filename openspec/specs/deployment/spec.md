# deployment Specification

## Purpose

Defines the deployment shape: one Docker image, one data volume holding the notes clone, a plain env file and a secret key file, health reporting, and network exposure behind Cloudflare Access with no in-app login.

## Requirements

### Requirement: Single container image
The system SHALL ship as one Docker image that runs the Node API and serves the built PWA, with git and an SSH client installed, running as a non-root user.

#### Scenario: Start the container
- **WHEN** the image runs with the documented env file, data volume and secret file
- **THEN** the app serves the PWA and API on one port and logs a ready message

### Requirement: Image contains no notes
The system SHALL NOT bake any notes, index files or keys into the image, and the build context SHALL exclude them.

#### Scenario: Image scan
- **WHEN** the image filesystem is listed
- **THEN** it contains no `.org` files outside test fixtures and no `*.db` index files

### Requirement: Data volume
The system SHALL keep all mutable state in one mounted volume at `/data`: the notes clone at `/data/notes`, derived caches at `/data/cache`, and pending conflict copies at `/data/conflicts`.

#### Scenario: First start
- **WHEN** `/data/notes` does not exist
- **THEN** the app clones the configured remote into it before serving notes

#### Scenario: Replace the container
- **WHEN** the container is recreated with the same volume
- **THEN** unpushed commits and conflict copies are preserved

### Requirement: Configuration names
The system SHALL read non-secret configuration from an env file named `.env` (keys `NOTES_REMOTE`, `NOTES_BRANCH`, `GIT_AUTHOR_NAME`, `GIT_AUTHOR_EMAIL`, `ROOT_NOTE_PATH`, `PORT`, `TZ`) and the deploy key from a secret file at `/run/secrets/notes_deploy_key` named by `NOTES_DEPLOY_KEY_FILE`.

#### Scenario: Missing required key
- **WHEN** `NOTES_REMOTE` is not set
- **THEN** the app exits at start with a message naming the missing variable

#### Scenario: Example file
- **WHEN** the repository is cloned
- **THEN** `.env.example` lists every key with placeholder values and no real remote or key

### Requirement: Secret handling
The system SHALL pin GitHub's SSH host key, never print the secret file or its content, and keep the secret outside the image, the data volume and the repository.

#### Scenario: Log inspection
- **WHEN** the logs of a full session are searched for key material
- **THEN** none is present

### Requirement: Health endpoint
The system SHALL expose `/healthz` returning ok when the API is up and the notes clone is readable, and including the last pull time and unpushed commit count.

#### Scenario: Healthy
- **WHEN** the notes clone is present
- **THEN** `/healthz` returns HTTP 200 with those fields

#### Scenario: Clone missing
- **WHEN** the clone cannot be read
- **THEN** `/healthz` returns HTTP 503

### Requirement: No in-app authentication
The system SHALL NOT implement login, sessions or tokens, and SHALL document that it must be reachable only through the Cloudflare tunnel behind a Cloudflare Access policy limited to the owner, with no published host port.

#### Scenario: Compose file
- **WHEN** the reference compose file is read
- **THEN** it publishes no host port and attaches the service to the tunnel's network

### Requirement: Read-only fallback
The system SHALL start in read-only mode when the key is missing or unusable, serving notes from the clone and showing why writes are disabled.

#### Scenario: Key missing
- **WHEN** the secret file is absent
- **THEN** reading works, editing and creation are disabled, and Settings shows "Writes disabled: no deploy key"

### Requirement: Image build and publication
The system SHALL build the image in CI on every pull request and publish it on pushes to `main` to a public registry, only after every CI check for that commit has passed, tagged with the commit SHA and `latest`. When a push changes the root `package.json` version (semver), that push SHALL also tag the image with the version, and create the `v<version>` git tag and a GitHub release.

#### Scenario: PR build
- **WHEN** a pull request changes the Dockerfile
- **THEN** CI builds the image and fails the check if the build fails

#### Scenario: Failing check on main
- **WHEN** any CI check fails for a commit pushed to `main`
- **THEN** nothing is published for that commit: no SHA, `latest` or version tag, and no release

#### Scenario: New version merged
- **WHEN** a pull request that bumps the version to 0.2.0 is merged to `main`
- **THEN** the image is published as `0.2.0` as well as the SHA and `latest`, and the `v0.2.0` tag and release exist

#### Scenario: Version unchanged
- **WHEN** a merge to `main` keeps an already released version
- **THEN** only the SHA and `latest` are published and no release is created

### Requirement: Time zone
The system SHALL use the `TZ` value only for server-side timestamps, and the device's local time for journal dates and `#+created` of device-initiated actions.

#### Scenario: Phone in a different zone than the server
- **WHEN** the phone's local date differs from the server's
- **THEN** the journal day follows the phone's date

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
