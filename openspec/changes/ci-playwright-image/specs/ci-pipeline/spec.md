## ADDED Requirements

### Requirement: Browser jobs use the pinned image
The system SHALL run the Playwright commands of `e2e` and `web-shell` inside the official Playwright image whose tag is the locked `@playwright/test` version, pinned by digest, SHALL NOT install browsers or system packages on the runner in those jobs, and SHALL pull the image in a step with its own time limit that retries a failed or hung pull.

#### Scenario: Version drift
- **WHEN** a change bumps `@playwright/test` without the image tag
- **THEN** `unit` fails

#### Scenario: Pull fails once
- **WHEN** an image pull fails or hangs
- **THEN** it is attempted again, up to three attempts in all
