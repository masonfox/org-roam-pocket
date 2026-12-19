# Decision: org-roam-pocket-mvp review

- **Reviewed proposal commit:** `d8da1e1` ("openspec: org-roam-pocket-mvp proposal, design, tasks, specs") on branch `spec/org-roam-pocket-mvp`. This is the commit made in this review's commit step, and it contains the review fixes listed below.
- **Date:** 2026-12-13
- **Verdict:** **Proceed.** Start batch 1 (scaffold, CI, ported indexer, conformance suite) from `tasks.md`.

## Provenance (process note)

The proposal artifacts (`proposal.md`, `design.md`, `tasks.md`, `specs/`, `tokens/`) and `fixtures/edge-notes/` were written by the coordinator in a scratch directory on a Mac and copied into this worktree with `scp`. An Orca agent did not write them. This review was independent: the reviewer read the files on disk, fixed small defects directly, and committed them.

## Evidence

- `openspec validate org-roam-pocket-mvp --strict` → `Change 'org-roam-pocket-mvp' is valid`, both before and after the review fixes.
- **Coverage.** The change has 14 capability deltas, matching the proposal: note-index, read-view, note-editor, link-picker, note-creation, moc-linking, journal-today, search, sync-and-conflict, offline-queue, theming-and-tokens, app-shell, deployment and ci-pipeline. Together they cover every area in the brief: index, read view, editor and accessory bar, link picker, creation and templates, journal and Today, search, sync and conflict, offline queue, theming and tokens, deployment and CI. Every requirement has at least one scenario, and strict validation enforces this.
- **Scope and non-goals.** The proposal fixes scope: it is spec-only, with no app code, CI files or Dockerfile. `design.md` lists the non-goals: no auth, multi-user, offline edit or create, delete, rename or move, agenda or git UI, images, extract-heading, runtime Emacs, or writes to `org-roam.db`. Phase 2 items are kept apart in tasks section 15.
- **Acceptance and verification.** Every task in `tasks.md` has a "Verify:" clause. Human checks are marked as human (3.5, 8.1, 12.3, 14.3). The CI check names are fixed (`lint`, `typecheck`, `unit`, `conformance`, `contrast`, `hygiene`, `docker-build`, plus `e2e` later).
- **First batch.** Tasks 1.1 to 1.10 are scaffold (1.1, 1.2), CI and hygiene (1.3, 1.4, 1.10), the 1:1 indexer port (1.5) and conformance against the CI-only Emacs oracle (1.6 to 1.9), as the brief requires.
- **F1 template rules** in `specs/note-creation/spec.md` were checked one by one:
  - Note: `permanent/`, `#+title` and `#+created`, and NO `#+filetags`. This has its own requirement and scenario.
  - Literature: `#+filetags: :literature:` and an empty `#+source:`. "(Book)" is NOT auto-appended; a title typed with "(Book)" is stored as typed.
  - MOC: the title gets the suffix ` (MOC)`, `#+filetags: :moc:` is set, and the body is `* Notes`. The slug comes from the typed title, and a typed suffix is not doubled. This guard is documented as a deliberate difference from Emacs.
  - Person: `#+created: [YYYY-MM-DD Day]` is inactive and date-only.
  - Journal (`journal-today`): the title is `%B, %d %Y (%a)` WITH the comma, for example `December, 05 2026 (Sat)`. A requirement forbids removing the comma.
- **Two-sided MOC linking** (`moc-linking`) is coherent:
  - The note gets a `#+parent` line, which replaces an existing one in place, and the MOC gets an entry under its target heading, skipped when the MOC already lists the note.
  - The target heading is `Notes` for every parent except the root note, which uses split headings.
  - A MOC that is linked gets the `top` or `nest` tag.
  - Self-links are refused.
  - Both files change in one atomic commit with a two-file Undo.
  - Creating a note with a parent reuses the same rule in the same commit (`note-creation`).
  - `read-view` "Add a note to this map" and `sync-and-conflict` "Multi-file commit" agree with it.
- **Cross-spec consistency.** The status vocabulary, the 4 s toast and Undo, the offline wording ("Creating notes needs a connection" and "Editing needs a connection"), the ID-only link format and the device-local date are the same in every spec that mentions them.
- **Public-repo hygiene.** No UUID-shaped strings appear outside `fixtures/`. All example titles (`Sample Idea`, `Sample Topic`, `Sample Novel`, and others) are invented. The fixtures use synthetic `aaaaaaaa-…` IDs and `example.com` URLs.

## Review fixes applied (in `d8da1e1`)

1. `moc-linking`:
   - "Root note" was undefined. It is now the note at the configured `ROOT_NOTE_PATH`, a key `deployment` already lists.
   - The "Picker restriction" scenario contradicted "Follow an existing parent". It now applies to a note without `#+parent`, or to "Choose a different MOC".
   - A new scenario makes relink behavior explicit: the previous MOC is not edited.
2. `offline-queue`: "Offline" read as a sixth status state, which contradicted the five-state vocabulary in `sync-and-conflict`. It is now header text shown alongside the `N queued` state.
3. `theming-and-tokens`: the contrast requirement exempted org meta without giving its minimum. It now states 3:1, which matches `design.md` and the check.
4. `design.md` D6: "Keep Emacs" hardcoded the other side, against F2. It now reads "Keep <other side>", labeled from the commit tag.

## Key assumptions

- The root note is identified by `ROOT_NOTE_PATH`, not by a tag or ID.
- When a note is relinked, the old MOC's entry is left in place. The reviewer assumed the Emacs link-to-MOC helper does not remove it either. Confirm against `config.el` in batch 12 (task 12.3 already has a human comparison step).
- The Person template's blank line after the headers, and the exact `:person:` filetag, follow the coordinator's reading of `config.el`. The golden-file human check in task 8.1 covers both.
- The heading names `Maps of Content` and `Other Higher-Order Notes` are structural conventions from the Emacs MOC helpers, not note content.
- The 10 Open Questions in `proposal.md` are taken at their recommendations, as the proposal states. None of them blocks batch 1.
- The repository stores text with LF line endings (`core.autocrlf` normalizes them). This keeps the fixtures LF-only, which matches the note that CRLF is an untested construct.

## Batch 1 decisions (2026-12-13)

Recorded after the batch 1 implementation report. org-roam (the CI oracle) is the source of truth for the index; where the spec and org-roam disagree, the spec is corrected.

1. **ROAM_EXCLUDE on a file (spec correction).** The `note-index` scenario "Excluded file" said no heading node inside an excluded file is indexed. org-roam checks `ROAM_EXCLUDE` per node, without inheritance: an excluded file drawer drops only the file node, and heading nodes inside it with their own `:ID:` (and no `:ROAM_EXCLUDE:` of their own) are indexed. The scenario now says so; the indexer and its unit test already behave this way and the oracle agrees (0 mismatches). `design.md` did not repeat the claim.
2. **Single-quoted `ROAM_ALIASES`.** Emacs `split-string-and-unquote` groups only double-quoted words; single quotes are literal characters. The spike's Python `shlex` also grouped single quotes. The TypeScript indexer follows Emacs (`packages/org/src/aliases.ts`); this is the only intended difference from the spike's output on the fixtures.
3. **TypeScript 6.0.x pin.** `typescript` is pinned `~6.0.3` because `typescript-eslint` 8.x supports `<6.1.0`. Move to a newer minor only together with a `typescript-eslint` release that supports it.
4. **Private key rule wording.** The `ci-pipeline` spec says "a private key header". `hygiene` implements this as any PEM armor line `-----BEGIN [WORDS ]PRIVATE KEY[ BLOCK]-----` (OPENSSH, RSA, EC, DSA, ENCRYPTED, PGP and plain PKCS#8 all match), anywhere in the tree including `fixtures/`. Findings name rule, file and line, never the matched text.
5. **Gitignored files.** `hygiene` checks tracked and untracked non-ignored files only; gitignored files are not scanned. Kept as a documented limitation.
6. **Task 1.9.** The counts-only `conformance/run-local.sh` is delivered and verified on the fixtures, so 1.9 is ticked; the real-corpus run is the maintainer's and is never committed. Task 1.10 (required checks) stays open.
7. **Task 1.7 (red-run proof).** The `conformance` job is green on this PR. A deliberately broken indexer commit (heading `ROAM_ALIASES` dropped), kept out of this PR on a throwaway branch and opened as a draft PR into `main` that was closed unmerged, made it red for the right reason (a mismatch, not infrastructure): <https://github.com/masonfox/org-roam-pocket/actions/runs/49182562017>. Fixture counts from that log: `aliases` truth 15, candidate 4, miss 11; 4 nodes with differing `aliases`; `TOTAL mismatches: 15`; `conformance: FAIL`. `unit` also went red (the golden JSON), as expected. Branch and PR were then deleted and closed.
8. **`run-local.sh` entry point.** The runner resolves `@org-roam-pocket/org` through `conformance/tsconfig.json` `paths` and `run-local.sh` starts the repo's own `tsx` with `node`, so it no longer depends on the `node_modules` workspace link, on `npx`, or on the cwd (an unresolvable link reproduced the reported `ERR_MODULE_NOT_FOUND`). Relative arguments now resolve against the caller's cwd, not the repo root. Guarded by `conformance/src/run-local.test.ts` and a CI step that runs the script over the fixtures.

### Assumptions (implementation choices the spec leaves open)

- **Note type classification.** File tags are checked in the fixed priority `journal`, `person`, `moc`, `literature`; then the top-level directory (`journal/` → journal, `people/` → person, `maps/` → moc, `literature/` → literature, `permanent/` → note); otherwise note. Heading nodes take their file's type.
- **Backlinks.** Only `id` links count. One row per (target, source) pair, taken from the first link in index order; self-links and links whose source or target is not a node are dropped. Rows carry source id, title and type; journal sources also get a single-line snippet of at most 140 characters around the link, with org links shown as their descriptions and leading heading stars or list bullets removed.

## Batch 2 decisions (2026-12-13)

Recorded with the batch 2 implementation (tasks 2.1 to 2.6).

1. **Task 1.10 verified.** `gh api repos/masonfox/org-roam-pocket/rulesets` lists the active ruleset "main protection" on the default branch. Its `required_status_checks` rule names `lint`, `typecheck`, `unit`, `conformance`, `contrast`, `hygiene` and `docker-build`; it also blocks deletion and non-fast-forward updates and requires a pull request.
2. **Configuration.** Required: `NOTES_REMOTE`, `GIT_AUTHOR_NAME`, `GIT_AUTHOR_EMAIL` (a missing one exits 1 naming it). Defaults: `NOTES_BRANCH=main`, `PORT=8080`, `NOTES_DEPLOY_KEY_FILE=/run/secrets/notes_deploy_key`. Added optional keys, listed in `.env.example`: `DATA_DIR` (default `/data`), `CONFLICTS_DIR` (default `$DATA_DIR/conflicts`) and `SSH_KNOWN_HOSTS_FILE`. `.env` (or `ENV_FILE`) seeds the environment; real variables win.
3. **Key check.** The key file is only stat'ed, never read. Writes are enabled only for a non-empty, readable regular file with permission bits exactly `600`. A missing file gives "Writes disabled: no deploy key". Any other mode, `400` included, gives "Writes disabled: key file permissions". Anything else gives "Writes disabled: key file unusable". In read-only mode git gets no key.
4. **Push retries.** One push, then up to three more fetch, rebase and push rounds after non-fast-forward rejections, then Not synced. A `[remote rejected]` (for example a protected branch) is not retried.
5. **Guard scope.** The guard is stricter than the task text. It refuses every `reset --hard`, and any reset onto a remote-tracking ref, in any mode. On push it also refuses `--mirror`, `--delete`/`-d`, `--prune` and deleting refspecs. The app's only reset is `reset --keep <merge-base>`, run on the local branch after a conflict has been captured.
6. **Merge and conflicts.** `POST /api/notes/:id/save` requires `baseRev`. When the file changed since then, `git merge-file` merges it against the latest text. When a rebase of unpushed commits conflicts, each file changed on both sides is captured, files changed only by the app are committed again on top of the remote (new subject), and the local branch moves back to the merge base before it is fast-forwarded. A capture is `<CONFLICTS_DIR>/<id>/{base,mine,theirs,meta.json}`, with directories 700 and files 600.
7. **API extras.** `POST /api/sync` (pull, push anything unpushed, rebuild the index) was added for client-driven pulls and restarts. Status codes: 202 Not synced (commit kept locally), 409 conflict, 403 read-only, 400 invalid body or unknown `baseRev`.
8. **Commit time** uses the process time zone (`TZ`).
9. **Image.** `node:24-alpine` (pinned digest) with `git`, `openssh-client` and `tini`, running as `node` (uid 1000). The API is bundled into one file with esbuild (root devDependency pinned `0.28.2`). npm, npx, corepack and yarn are removed from the runtime PATH; their bytes stay in the base layer. The GitHub host keys come from `api.github.com/meta` and were checked with `ssh-keygen -lf` against the published SHA256 fingerprints. A unit test recomputes the fingerprints, and the smoke test checks that github.com accepts the pinned key (failing only at publickey authentication).
10. **C1, `run-local.sh` on macOS.** bash 3.2 was not the cause: the tests pass under bash 3.2.57 unchanged. The script took a logical `$PWD` inherited through `spawnSync`, which named the repo through a symlink or with different case, so the runner's entry-point string comparison failed and the runner exited 0 silently. Fixed with `pwd -P` and a real-path entry-point check (also applied to `scripts/hygiene.ts`). Covered by a regression test, and by CI running the run-local tests under bash 3.2.

## Batch 3 decisions (2026-12-14)

Recorded with the batch 3 implementation (tasks 3.1 to 3.4). Task 3.5 (device review of the proposed status and org syntax colors) is Mason's and stays open; the story page screenshots `docs/screenshots/batch3/3.3-stories-{light,sepia,dark}.png` carry every status and org syntax token as text on surface, raised and sunken for that review.

1. **System never means Sepia.** Proposal Open Question 3 is taken at its recommendation: System resolves to Light or Dark from `prefers-color-scheme`; Sepia is only chosen explicitly.
2. **Theme storage and first paint.** The setting is stored in `localStorage` under `orp-theme` (`system`, `light`, `sepia` or `dark`); a missing or unknown value means System, and a storage failure falls back to System without persisting. An inline script (`apps/web/src/theme/prepaint.ts`) is injected first in `<head>` of every HTML entry by a Vite plugin. The screenshot harness checks the first paint with the app bundle blocked.
3. **Tailwind palette.** `tailwind-theme.css` now starts its `@theme inline` block with `--color-*: initial`, so the default Tailwind palette (`text-red-500` and so on) does not exist and only token colors are utilities.
4. **Toast tokens (spec addition).** The spec requires dark toasts in every theme but lists no toast tokens. Added `--toast-surface`, `--toast-ink` and `--toast-accent` to every theme block of `tokens.css`, marked `[PROPOSED]`, mapped in the Tailwind theme block. `check-contrast.py` now checks toast-ink on toast-surface at 7:1 and toast-accent on toast-surface at 4.5:1 in every theme (lowest: dark toast-accent 6.45:1), reports a missing pair as a failure instead of crashing, and accepts single- or double-quoted `data-theme` selectors.
5. **Lint rule scope (wider than the spec).** The spec bans hex literals; `local/no-color-literals` also bans `rgb()`, `rgba()`, `hsl()`, `hsla()`, `hwb()`, `lab()`, `lch()`, `oklab()`, `oklch()` and `color()`, in all JS/TS/TSX and all CSS except `apps/web/src/styles/tokens.css`. Named colors (`red`) are not reported. Fragment-only JSX `href` values (`href="#add"`) are exempt; any other string shaped like `#abc` (three to eight hex letters after `#`) is still reported, even when it is not a color.
6. **Sidebar holds More.** The spec lists Today, Find, New note, a Recent list and the sync status; the sidebar also lists More, because the theme setting lives there and the tab bar is hidden at 1024px and above.
7. **Placeholder screens.** Today, Find, New and More are composed from the core components with invented sample content (`apps/web/src/sample/sample-notes.ts`) until batches 4, 5, 8, 9 and 10 wire them: Recent rows do not open notes, the New templates are disabled, Add to today is disabled, sync details show dashes and Sync now is disabled. The sync status is fixed at Saved until the state machine (10.1).
8. **Status indicator.** Saved is the 6px dot only everywhere (its label is screen-reader text). Conflict and Not synced are 44px buttons when a handler is given. One `StatusAnnouncer` live region per screen announces changes politely once; the first status is not announced.
9. **Fonts.** Literata, Inter and IBM Plex Mono are self-hosted from `@fontsource` (Latin subsets only), so the app needs no font CDN.
10. **Story page ships in the build.** `stories.html` is a second Vite entry and is in `apps/web/dist`. The production image does not serve the web app yet; whether to exclude the story page is decided when it does.
11. **Screenshots are harness captures.** Playwright Chromium against `vite preview`; headless Chromium has zero safe-area insets, so notch padding is verified by code and tests, not by the images. `web-shell` is a new non-required CI job that rebuilds the captures and fails on the no-flash or touch-target checks.

### Assumptions and open items

- The web app manifest, icons and service worker (app-shell "Installable PWA") are not in tasks 3.1 to 3.4 and are left to batch 11.
- When a Content Security Policy is added, the inline pre-paint script needs a hash or nonce.
- Dynamic type to 200% and a keyboard walkthrough are task 13.2.
- A few sizes are literal px values (list row and sidebar title sizes, the tag chip); only colors are token-enforced.

## Batch 4 decisions (2026-12-14)

Recorded with the batch 4 implementation (tasks 4.1 to 4.4, and Recent rows opening notes). Task 3.5 stays open; no status or org syntax colour token changed.

1. **Renderer location.** The org-to-view parser is pure and lives in `packages/org/src/render.ts` (shared, no I/O), so the API or an offline cache can reuse it; the React rendering is `apps/web/src/read/OrgView.tsx`. It is a line-level parser like the indexer, not an org AST, and it never changes the text.
2. **What is hidden.** Property drawers (file and heading, so every `:ID:`) and the header keywords `#+title`, `#+created`, `#+filetags` and `#+parent` before the first heading, which the note header shows instead. Everything else is rendered, or shown as written: other `#+keywords` (for example `#+source:`) as a muted keyword line, comments and comment blocks as muted text, other drawers (`:LOGBOOK:`) collapsed, dynamic blocks and table.el tables as literal text, unknown inline syntax (footnotes, entities, macros, LaTeX, cookies) as text. Tests prove every source line is rendered, hidden as one of those, or blank.
3. **Links.** `id:` links resolve against the index snapshot; `roam:` links resolve by exact title, then alias (as org-roam does) and open the note when found. Missing ones use a dashed underline in `--muted` (no new token). http(s) open in a new tab, `mailto:` in place; `file:`, fuzzy, custom-id and other types are shown as link-coloured text and not followed (images are phase 2).
4. **Header wording.** `<Type> · in <parent>` above the title; below it `aka <aliases> · created <Mon D, YYYY> · linked from N`. The date format and the "linked from N" wording are choices (the spec names neither).
5. **MOC entries.** The list items under the first level-1 `* Notes` heading whose text starts with an `id:` link, in order and across every list in the section (mixed and split lists included), duplicates kept (a MOC listing a note twice shows two rows); text after the link is the row's detail. Those items are replaced by the counted rows; other list items, an entry's nested content and anything else in the section render as body, and ordered lists keep their numbering. A MOC with no entries shows the empty state "This map has no notes yet." with the disabled add action.
6. **Routing.** A note is `#/note/<id>`; every navigation is a history entry, so the browser's Back returns to the previous note. The header's Back button goes back within the app, or to Today on a deep link (each history entry records its in-app depth in `history.state`). The note screen is no area: no tab is marked current.
7. **Recent rows** (batch 3 placeholders) now open notes. Until search (batch 5) defines recents, the list is notes opened on this device (localStorage `orp-recent`, newest first), then file nodes in index order without journal days, five rows.
8. **Read-only.** The client issues GET requests only (`/api/index`, `/api/notes/:id`). Tests run the view against the real API over a fixture remote and assert only GETs, an unmoved remote, and unchanged note files and text; the screenshot harness also fails on any non-GET.
9. **Fixtures.** `fixtures/read-view/` is a new invented corpus (not part of conformance). Render snapshots live in `fixtures/render-snapshots/` because they carry the fixtures' UUID-shaped IDs.
10. **Screenshots** are harness captures against the real API (`docs/screenshots/batch4/README.md`). Inline links in running text are exempt from the 44px audit (WCAG 2.5.8 inline exception); the header's parent link and every other control are 44px. The batch 3 harness, run first by `npm run screenshots`, has no API: its captures now show an empty Recent list, so the committed batch 3 images were not regenerated.
11. **Index and note loading** (from review). The note and the index are fetched at the same time; the note never waits on the index. Until an index whose revision matches the note has loaded (or when it failed), links resolve where they can but none is labelled missing. Once both have settled, a failed or older index is refetched once per note load.
12. **Dev proxy** (from review). The Vite dev and preview servers forward only GET and HEAD on `/api` and answer other methods 405; batch 6 (saving) widens this deliberately.
13. **Review.** A multi-agent review (codex reviewers, claude fixers) ran to a clean round on the fixes; results are in the PR.

### Open items (product questions, not decided here)

_Decided 2026-12-15: see `review-decisions-4-7.md` (review questions 1 to 7)._

- Header date format and "linked from N" wording; whether the backlink count belongs in the header at all when the section shows it.
- Duplicate MOC entries: show each (current) or once.
- Whether other file properties (for example `ROAM_REFS`) should be shown; all property drawers are hidden now.
- Comments (`# ...`) are shown muted; org export hides them.
- What "Recent" / "Recently edited" should mean (viewed on this device versus last edited in git).
- Empty MOC wording ("This map has no notes yet.") is a placeholder choice.
- The Edit placeholder and the disabled "Add a note to this map" and create actions are stubs for batches 6, 7, 8 and 12.

## UI conformance decisions (2026-12-17)

A UI conformance audit of the shipped app against the design document produced findings C01 to C40 (the report is private and not in this repository). Mason's decisions on them, the design pages the shipped app deliberately supersedes and the conformance batch that carries each code change are recorded in [`conformance-decisions.md`](conformance-decisions.md), and reflected in the specs. Phase-2 task 15.4 (drawer folding and short IDs in the editor) was added to `tasks.md`.
