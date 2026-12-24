# release-time-versioning

Card: t_b16a1e41. Disposition: proceed (approved by Mason; scope set by the card).

## Acceptance criteria
- AC1: the README, the workflow comment and the `deployment` delta say feature and fix pull requests leave the version alone and a release is a version-only pull request.
- AC2: every push to `main` still publishes the SHA tag, and `latest` while its commit heads `main`; the version tag and release happen only when the version changes.
- AC3: a release's notes cover every pull request merged since the previous release.
- AC4: this pull request does not change the version.

## Test plan
| AC | Verification |
| --- | --- |
| AC1 | Review of the diff; `openspec validate release-time-versioning --strict` |
| AC2 | `publish` steps unchanged in the diff; the job's version script run against an unchanged and a changed version |
| AC3 | Existing releases: v0.10.0 lists #105 (never released on its own) and #106; v0.8.0 lists #100 and #99 |
| AC4 | `git diff origin/main -- package.json package-lock.json` is empty |

Classification: internal (docs and CI comment).
