# Tasks

Ordered into small, PR-sized build batches. Each batch is one pull request that keeps `main` green. Every task states how it is verified. Tasks 1.x are the first batch: scaffold, CI, ported indexer and conformance suite.

## 1. Batch 1: repo scaffold, CI, ported indexer, conformance suite

- [x] 1.1 Scaffold npm workspaces (`apps/api`, `apps/web`, `packages/org`), TypeScript strict config, ESLint and formatter config, `.editorconfig`, `.env.example`. Verify: `npm ci && npm run lint && npm run typecheck` pass locally.
- [x] 1.2 Move `tokens/` into `apps/web/src/styles/` unchanged and wire `npm run contrast` to run `check-contrast.py` on it. Verify: `npm run contrast` exits 0 and prints every pair.
- [x] 1.3 Add `.github/workflows/ci.yml` with jobs named `lint`, `typecheck`, `unit`, `conformance`, `contrast`, `hygiene`, `docker-build` (the last as a stub that builds a placeholder image until batch 2). Verify: first PR shows all seven checks green; paste the run URL in the PR.
- [x] 1.4 Add the `hygiene` script: fail on `.org` outside `fixtures/`, `*.db`, `.orgids`, UUID-shaped strings outside `fixtures/`, private key headers. Verify: unit tests with a passing tree and one failing tree per rule.
- [x] 1.5 Port the spike's plain indexer to `packages/org` (file and heading nodes, titles, tags with inheritance, aliases, exclusions, link extraction with block and context skipping, URL and abbreviation handling, backlinks, type classification). Pure functions, no I/O. Verify: unit tests per rule in `note-index` and a golden JSON for `fixtures/edge-notes`.
- [x] 1.6 Vendor the Emacs sidecar (`Dockerfile`, `sidecar.el`, pin file) and the comparison script under `conformance/`, with the org-roam, org and package revisions in one pin file. Verify: `npm run conformance` builds the sidecar and prints 0 mismatches locally with Docker; confirm none of the vendored files contain real note content before committing.
- [x] 1.7 Wire the `conformance` job: build the sidecar with layer caching, run oracle and TS indexer over `fixtures/edge-notes`, compare, fail on any mismatch. Verify: the job is green, and a deliberately broken indexer commit (kept out of the PR) makes it red.
- [x] 1.8 Add fixture cases for every construct listed in `note-index` that `edge-notes` does not yet cover, each checked against the oracle. Verify: conformance still reports 0 mismatches over the larger fixture set.
- [x] 1.9 Add a local script `conformance/run-local.sh <notes-dir>` that runs the oracle and indexer over a real checkout and prints counts only (no titles, no paths in logs). Verify: run on the fixtures; real-corpus runs are the maintainer's, never committed.
- [x] 1.10 After the first green run, add the seven check names as required status checks on `main` (admin action). Verify: `gh api repos/masonfox/org-roam-pocket/rulesets` (or branch protection) lists them.

## 2. Batch 2: notes access, writes and the API skeleton

- [x] 2.1 Config loader for `.env` keys and the secret file path with startup validation and read-only fallback. Verify: unit tests for missing variable, missing key, key mode not 600.
- [x] 2.2 Git layer: clone, fetch, serialized write queue, commit with identity and `#pocket:` message, rebase, fast-forward push with retries. Verify: integration tests against a local bare remote, including a concurrent remote commit.
- [x] 2.3 Forbidden-flag guard: command builder rejects `--force`, `--force-with-lease`, `reset --hard` on the remote branch. Verify: unit test asserting rejection.
- [x] 2.4 Three-way merge and conflict capture to `/data/conflicts`. Verify: tests for disjoint (merges) and overlapping (conflict) edits.
- [x] 2.5 API: `GET /api/index`, `GET /api/notes/:id`, `GET /healthz`, `POST /api/notes/:id/save`; rebuild index after pull and write. Verify: API tests with a fixture remote.
- [x] 2.6 Real `docker-build` job and Dockerfile (non-root, git, openssh-client, pinned GitHub host key) plus a smoke test hitting `/healthz`. Verify: job green; image listing contains no `.org` files outside fixtures.

## 3. Batch 3: PWA shell, tokens and theming

- [x] 3.1 Vite React app, Tailwind v4 theme block, theme switcher with System, Light, Sepia, Dark and no-flash first paint. Verify: component test and a screenshot at 390px in all three themes.
- [x] 3.2 Navigation shell: tab bar, sidebar at 1024px and above, safe-area handling, status indicator component. Verify: screenshots at 390, 820 and 1280px.
- [x] 3.3 Core components from the design: list row, chip, search field, backlink row, sheet, toast, empty state, buttons. Verify: component tests and a story page screenshot per theme.
- [x] 3.4 Lint rule banning hex literals outside the token file. Verify: lint fails on a sample violation.
- [x] 3.5 Device review of proposed status and org syntax colors by Mason (human step; agents verify the contrast check only). Verify: Mason's reply recorded on the PR. [Evidence: Mason reviewed and approved the status colours on device; Saved changed from gray to muted green in PR #47 (d96dd71, card t_490eefee) and Mason replied "Worked great!" after deploy. Scope note: that reply covers the status colours; org syntax colours have no separate recorded reply.]

## 4. Batch 4: read view

- [x] 4.1 Org-to-view renderer for headings, lists, checkboxes, TODO, timestamps, tables, quotes, emphasis, links, tag chips, with literal fallback. Verify: unit tests plus snapshot of the fixture notes.
- [x] 4.2 Note header, parent MOC line, backlinks with journal snippets, MOC entries list. Verify: tests for person, MOC and note fixtures.
- [x] 4.3 Missing `roam:` link sheet (create and template actions disabled offline). Verify: component test.
- [x] 4.4 Outline column on wide screens and Read/Edit toggle scaffold. Verify: screenshots at 1280px.

## 5. Batch 5: search

- [x] 5.1 Client title and alias fuzzy search with ranking and type filters from the index snapshot. Verify: unit tests for ranking examples in `search`.
- [x] 5.2 Server FTS5 full-text with snippets and grouped results; query sanitation. Verify: API tests including punctuation queries.
- [x] 5.3 Find screen: recents, chips with counts, Titles/Full text, no-result state with the two actions, full-text results and Show more. Verify: component tests and screenshots.

## 6. Batch 6: editor and save flow

- [x] 6.1 CodeMirror 6 org language mode with highlighting tied to the `--org-*` tokens. Verify: unit tests on tokenization of fixture lines.
- [x] 6.2 ID lock transaction filter. Verify: tests for typing in the ID, select-all-delete, paste over it.
- [x] 6.3 Accessory bar (link, H−, H+, `*`, `-`, TODO, `:#:`) with keyboard-attached positioning. Verify: unit tests for each command's text transform; manual iPhone check listed in the PR.
- [x] 6.4 Draft persistence, idle/Done/leave saves, Saving and Saved states, stale-base handoff to conflict flow. Verify: tests for each trigger and for restore after reload.
- [x] 6.5 Byte-preservation test: edit one line of each fixture and diff against the original. Verify: only that line differs.
- [x] 6.6 Desktop/iPad layout: inline toolbar, shortcuts, outline and backlinks beside the editor. Verify: screenshots at 820 and 1280px.

## 7. Batch 7: link picker

- [x] 7.1 Picker sheet with recent and related, fuzzy results, alias hint and type chips. Verify: component tests.
- [x] 7.2 Insert logic including `[[` replacement, alias description, cancel behavior, journal-date links. Verify: unit tests for each scenario in `link-picker`.
- [x] 7.3 Create-from-picker flow (uses batch 8's creation; stub until then). Verify: component test with a stub.

## 8. Batch 8: note creation and templates

- [x] 8.1 `renderTemplate` and `slug` pure functions with golden files for the four templates, including: Note without filetags, Literature with `#+source:`, MOC with suffix, `:moc:` and `* Notes`, Person with date-only `#+created`. Verify: golden-file tests; Mason compares goldens with his Emacs capture templates (human check on the PR). Implemented and golden-tested (batch8-decision.md); left open until Mason has compared the goldens. [Closed by Mason, 2026-12-19 (kanban t_19bac9bf), not verified (the goldens were never compared with the Emacs capture templates); the golden-file tests themselves exist (batch8-decision.md).]
- [x] 8.2 New tab, template cards, title step with path and header preview. Verify: component tests; preview equals written file.
- [x] 8.3 Create endpoint with duplicate protection and a single commit. Verify: API tests including an existing file.
- [x] 8.4 Convert a `roam:` link to an id link when its note is created from the missing-link sheet. Verify: test with a fixture note containing a roam link.

## 9. Batch 9: journal and Today

- [x] 9.1 Journal file creation, title format, date ID drawer and topic append (new topic, under topic). Verify: golden tests including single-digit days and an existing file with trailing blank lines.
- [x] 9.2 Today screen, empty state, day stepper, date picker, add-topic field. Verify: component tests and screenshots; one-to-two-tap check recorded in the PR. Implemented, tested and screenshotted (batch9-decision.md; the harness counts one tap in Chromium). Still open: the one-to-two-tap check on Mason's iPhone, to be recorded in the PR.
- [x] 9.3 Device-local date handling and midnight-boundary test. Verify: unit tests with injected clocks.

## 10. Batch 10: sync status, conflict view and error states

- [x] 10.1 Status state machine (Saved, Saving, N queued, Conflict, Not synced) and the indicator everywhere. Verify: state tests and ARIA announcements.
- [x] 10.2 Conflict view with changed-section and whole-file modes, Keep mine, Keep other side with Undo, Merge by hand with marker guard. Verify: tests for each action; label tests for `#desktop:`, unknown tag and no tag.
- [x] 10.3 Not synced detail screen and error toast with Retry; periodic pull (open, foreground, 60 s). Verify: tests with a failing remote.
- [x] 10.4 More tab: sync details and Sync now. Verify: component test.

## 11. Batch 11: offline cache and queue

- [x] 11.1 Service worker precache and IndexedDB stores for index snapshot, note cache and full-text cache. Verify: Playwright test reading notes with the network disabled.
- [x] 11.2 Queue entries for journal text with captured local date; offline UI states including disabled Edit and New templates and the add-instead action with prefilled link. Verify: Playwright tests.
- [x] 11.3 Flush triggers, idempotent replay via commit body id, under-topic fallback. Verify: tests that crash between push and clear.
- [x] 11.4 Persistent storage request and queue item delete. Verify: component tests.

## 12. Batch 12: link to MOC

- [x] 12.1 Pure functions for parent line placement, filetags top/nest rule, entry insertion and target heading choice. Verify: unit tests for every scenario in `moc-linking`, including root.
- [x] 12.2 Two-file atomic commit, self-link refusal, toast with Undo. Verify: API tests and an undo test.
- [x] 12.3 UI entry points: "Link to MOC" on notes, "Add a note to this map" on MOCs, optional parent when creating. Verify: component tests; Mason compares outputs with his Emacs command on a throwaway copy (human check).
  - [x] 12.3 human check: Mason compares outputs with his Emacs command on a throwaway copy. [Waived by Mason, 2026-12-19 (kanban t_859051d5), not verified (outputs never compared with the Emacs command); component tests exist.]

## 13. Batch 13: wide layouts and polish

- [x] 13.1 Verify every MVP screen at 390, 820 and 1280px; fix gaps. Verify: screenshot set attached to the PR (`docs/screenshots/batch13/`; layout audit in `apps/web/e2e/a11y.spec.ts`).
- [x] 13.2 Accessibility pass (focus ring, labels, dynamic type to 200%, reduced motion). Verify: axe checks in e2e and a manual keyboard walkthrough (scripted in `apps/web/e2e/a11y.spec.ts`).
  - [x] 13.2 human check: Mason's VoiceOver and keyboard walk, and Larger Text on the iPhone. [Waived by Mason, 2026-12-19 (kanban t_859051d5), not verified (VoiceOver, keyboard walk and Larger Text on iPhone never done by a human); automated axe checks in e2e only.]
- [x] 13.3 Add the `e2e` job and make it required. Verify: job green on the PR; check list updated (spec and README name eight checks).
  - [x] 13.3 human step: Mason adds `e2e` to the required checks of the "main protection" ruleset. (Evidence: the "main protection" ruleset 29416810 lists `e2e` in required_status_checks, read via the GitHub API on 2026-12-19.)

## 14. Batch 14: deployment

- [x] 14.1 Reference compose file (no published port, tunnel network, `restart: unless-stopped`: the server exits 1 on purpose after a create it cannot apply locally, batch 8 review round 7), `.env.example` final, README deployment section. Verify: `docker compose config` passes; no real remote or key in files.
- [x] 14.2 Image publication on `main` to the registry with SHA and `latest` tags. Verify: workflow run URL and the pulled image's file listing.
- [x] 14.3 Hand off to ops: Dockge stack, Cloudflare Access application, blind deploy-key check (outside this repo). Verify: ops card id recorded in the PR. [Evidence: ops card t_bf4663ce (done): Dockge stack on foxnas, notes clone via deploy key, writes enabled, /healthz 200, 99 notes indexed. The Cloudflare Access application and tunnel were handled by the default bot outside that card.]

## 15. Phase 2 (not part of the MVP)

- [x] 15.1 Extract a heading to its own note under `permanent/`, leaving a link behind (mirrors the Emacs extract command). Verify: golden tests of both files. [Closed by Mason, 2026-12-19 (kanban t_19bac9bf), not verified / not built: phase 2 backlog item closed, never implemented.]
- [x] 15.2 Inline image display for attachment links. Verify: component test with a synthetic image. [Closed by Mason, 2026-12-19 (kanban t_19bac9bf), not verified / not built: phase 2 backlog item closed, never implemented.]
- [x] 15.3 Optional real-corpus nightly drift check run privately. Verify: counts-only output. [Closed by Mason, 2026-12-19 (kanban t_19bac9bf), not verified / not built: phase 2 backlog item closed, never implemented.]
- [x] 15.4 Fold the file-level `:PROPERTIES:` drawer and abbreviate `id:` link targets to 4 characters plus "…" in the editor, display only through CodeMirror decorations (the document text is unchanged). The note-editor requirement "Folded drawer and short IDs are phase 2" comes first and is in place, because folding interacts with the ID lock (C32, `conformance-decisions.md`). Verify: tests that the document text and the saved file are unchanged with the drawer folded and the IDs abbreviated, and that every "ID is locked" scenario passes with the drawer folded. [Closed by Mason, 2026-12-19 (kanban t_19bac9bf), not verified / not built: phase 2 backlog item closed, never implemented.]
- [x] 15.5 Show `[[id:…][Title]]` links in the editor without an underline, as the design draws them (C32); the read view's links are unchanged. Conformance batch B5 hid the read header in Edit and put the text on the raised surface; the drawer folding and ID abbreviation of 15.4 and this link style were left for phase 2. Verify: a computed-style test that editor links have no underline and keep the link colour, and that the text is unchanged. [Closed by Mason, 2026-12-19 (kanban t_19bac9bf), not verified / not built: phase 2 backlog item closed, never implemented.]
