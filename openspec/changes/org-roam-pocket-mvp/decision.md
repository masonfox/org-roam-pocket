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
