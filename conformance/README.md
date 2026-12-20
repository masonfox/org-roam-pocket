# Conformance suite

Checks that the TypeScript indexer (`packages/org`) indexes notes exactly as
org-roam does. The reference is an **oracle**: headless Emacs with pinned org
and org-roam revisions (`sidecar/`), which builds a real `org-roam.db`. The
oracle runs in CI and locally only. It is never part of the app image.

| File                   | Purpose                                                                                                                                                                                    |
| ---------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| `sidecar/Dockerfile`   | Debian + `emacs-nox` + `fd`, base image pinned by digest                                                                                                                                   |
| `sidecar/pins.txt`     | The one pin file: org, org-roam and supporting package commits                                                                                                                             |
| `sidecar/fetch.sh`     | Fetches exactly the pinned commits at image build time                                                                                                                                     |
| `sidecar/sidecar.el`   | The indexing-relevant subset of the maintainer's Doom config; runs `org-roam-db-sync`; `sidecar-tasks` and `sidecar-complete` are the task oracle (`sidecar-slug` is the file-slug oracle) |
| `src/run.ts`           | Runner: index with TypeScript, run the oracle, compare                                                                                                                                     |
| `src/compare.ts`       | Comparison (port of the spike's `compare.py`)                                                                                                                                              |
| `src/tasks.ts`         | Task runner: extraction and completion bytes versus `sidecar-tasks` / `sidecar-complete`                                                                                                   |
| `src/tasks-compare.ts` | Pure task comparison logic (unit-testable without Docker)                                                                                                                                  |
| `run-local.sh`         | Counts-only run over a real notes checkout (see below)                                                                                                                                     |

## Run

```sh
npm run conformance            # fixtures/edge-notes, builds the oracle image, prints details
```

Compared: files, nodes (id), node fields (title, file, level, aliases, tags,
olp), aliases, tags and links (source, destination, type). Any mismatch fails.

## Real notes (local only)

```sh
conformance/run-local.sh <notes-dir> [org-roam.db]
```

Prints counts only: no titles, IDs, paths or link targets. The notes directory
is mounted read-only and Emacs indexes a copy inside the container; the
optional `org-roam.db` (for example the one Emacs keeps) is opened read-only
and both indexes are also compared with it. Never commit the output.

The script runs the repository's own `tsx` with `node` (no `npx`) and resolves
`@org-roam-pocket/org` through `conformance/tsconfig.json` `paths`, so it works
from any cwd and does not depend on the `node_modules` workspace link (a link
that does not resolve, for example a broken Windows junction, used to fail with
`ERR_MODULE_NOT_FOUND`). Relative paths are taken from the caller's cwd. CI runs
it over `fixtures/edge-notes`, and `src/run-local.test.ts` covers it in `unit`.

## Bumping the oracle

Change `sidecar/pins.txt` in a dedicated pull request. A new mismatch after a
bump is a finding to fix in the indexer or the fixtures.

## Tasks (add-tasks-tab)

```sh
npx tsx --tsconfig conformance/tsconfig.json conformance/src/tasks.ts --details
```

Compares, over `fixtures/tasks/notes`: every heading of every extraction note
(`extraction/`, task or not: keyword, priority, title, own and inherited
tags, SCHEDULED/DEADLINE/CLOSED with repeater and warning period) against
`sidecar-tasks`'s dump, and `completeTask`'s bytes for every completion case
(`completion/`, one open task per file) against `sidecar-complete`'s
`org-todo 'done`. The one normalisation: the whitespace between a completed
heading's title and its tags (Emacs re-pads that column; the app does not).

`org-log-done` is set to `'time` for the oracle run (Doom's default,
_accepted_; the maintainer's own live Emacs value is not checked — see
`fixtures/tasks/README.md`).

`--oracle-dir <dir>` runs the comparison against already-produced oracle
output (a `tasks.json` and a `completion/` tree, as `sidecar-tasks` and
`sidecar-complete` write them) instead of Docker, for a machine with no
Docker daemon.
