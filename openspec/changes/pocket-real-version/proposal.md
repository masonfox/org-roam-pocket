# Proposal: pocket-real-version

## Why

More > About shows a hardcoded `Version: 0.0.0` (`apps/web/src/shell/screens/MoreScreen.tsx`), so a phone cannot tell which build of notes.foxnas.net it is running, even though every pull request bumps the root `package.json` version and each image is published per commit.

## What Changes

- The web build stamps two compile-time values into the bundle: the release version (root `package.json`, the version CI releases) and the short commit SHA (7 hex characters).
- The commit comes from the `COMMIT_SHA` build environment variable when it is a valid hex SHA, else from `git rev-parse --short=7 HEAD` when git is available, else `dev`.
- More > About's Version row shows `<version> (<sha>)`, for example `0.1.3 (abc1234)`, or `0.1.3 (dev)` for a build with no known commit. Nothing about the version is hardcoded in app source.
- The Dockerfile's `web` stage takes `ARG COMMIT_SHA` (empty default; a build without it still succeeds) and CI's `docker-build` and `publish` steps pass `COMMIT_SHA=${{ github.sha }}`.
- The Docker smoke test checks that the bundle carries the version, and the SHA when one was passed.
- Root version bumped 0.1.2 → 0.1.3 (patch: a fix), per the CI convention.

## Capabilities

### New Capabilities

None.

### Modified Capabilities

- `app-shell`: the More tab's app information names the running build (version and commit). Added as a new requirement; the existing "More tab" requirement is unchanged.
- `deployment`: the production image build stamps the release version and the commit it was built from into the PWA.

(Both capabilities are defined in the unarchived `org-roam-pocket-mvp` change; `openspec/specs/` is still empty, so these deltas only ADD requirements.)

## Impact

- `apps/web`: new build-info helper (Node side, used by the shared Vite config), a global-constant declaration file, the About row in `MoreScreen.tsx`, tests.
- `vitest.config.ts`: the same defines, so components compile and run in unit tests.
- `Dockerfile`, `.dockerignore` (allow-list the new helper file), `.github/workflows/ci.yml`, `scripts/docker-smoke.sh`.
- `package.json` / `package-lock.json`: root version 0.1.3.
- No API, data or dependency changes. No new infrastructure.
