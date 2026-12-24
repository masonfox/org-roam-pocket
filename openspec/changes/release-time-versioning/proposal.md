## Why
Every feature and fix pull request bumped the root version, so open pull requests collided on `package.json` and `package-lock.json` and had to be renumbered after each merge.

## What Changes
- Feature and fix pull requests no longer change the version.
- A release is a separate version-only pull request covering everything since the last tag.
- README "Versions" and the `publish` job comment say so. The workflow's steps are unchanged.

## Capabilities
- Modified: `deployment`
