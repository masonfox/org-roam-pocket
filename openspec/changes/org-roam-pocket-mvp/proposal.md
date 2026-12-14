# Proposal

## Why

Mason keeps his notes as org-roam `.org` files in a private git repo and edits them in Emacs. On a phone there is no tool that understands org-roam: no search by title, no backlinks, no link picker, no capture templates. Anything beyond typing a sentence waits until he is at a computer. org-roam-pocket is a self-hosted PWA that reads and writes the same repo and produces files exactly as Emacs would, so the phone becomes a first-class companion rather than a lossy text editor.

This change is the MVP plan: it fixes scope, behavior, architecture and build order before any app code is written. It is spec-only; no application code lands with it.

## What Changes

- Add one OpenSpec change, `org-roam-pocket-mvp`, with this proposal, `design.md`, `tasks.md` and 14 capability deltas.
- Add reference artifacts, moved into `apps/web/src/styles/` in batch 1: the design tokens (`tokens.css`, `tailwind-theme.css`) and the contrast check (`check-contrast.py`, run with `npm run contrast`).
- Add the synthetic conformance fixtures `fixtures/edge-notes/` (invented content only).
- Add a short "Architecture" pointer to this change in `README.md`.
- No app code, no CI workflow files, no Dockerfile. Those arrive in the build batches listed in `tasks.md`.

Decisions already made (Mason, 2026-12-13) that this plan builds on:

1. TypeScript end to end: Node API plus PWA with a CodeMirror 6 editor. The spike's plain indexer is ported 1:1 to TypeScript; its conformance suite is the fixtures plus a comparison against an Emacs org-roam oracle that runs in CI only, never at runtime.
2. No auth in the app. It is reachable only through the Cloudflare tunnel behind Cloudflare Access (a "Mason only" policy, same pattern as Kuma).
3. Git access through a deploy key scoped to the private notes repo. The app commits with a distinct identity and a `#pocket:` message prefix, only fast-forwards, never force-pushes, and shows the conflict view on a rebase conflict.
4. Offline: read cached notes and queue new journal or capture text (append-only). Editing an existing note needs a connection.
5. Theme setting: System, Light, Sepia, Dark. Sepia is a first-class theme.

Design fold-ins that override the design PDF, each reflected in the specs:

- **F1** Templates match the maintainer's Emacs capture templates exactly (see `note-creation`).
- **F2** The conflict view labels the other side from the commit tag, never a hardcoded machine name (see `sync-and-conflict`).
- **F3** Edit while offline is disabled with an explanation and an add-to-journal action (see `note-editor`, `offline-queue`).
- **F4** Four screens the design did not draw: More tab, full-text search results, edit on desktop/iPad, error state on a screen (see `app-shell`, `search`, `note-editor`).
- **F5** The journal title format `%B, %d %Y (%a)`, comma included, is correct (see `journal-today`).
- **F6** Tokens ship as a CSS custom-properties block plus a Tailwind theme block, with a contrast check run in CI (see `theming-and-tokens`, `ci-pipeline`).
- **F7** Link-to-MOC mirrors the Emacs command on both sides; extract-heading-to-note is phase 2 (see `moc-linking`).

## Capabilities

### New Capabilities

- `note-index`: Parse the notes repo into org-roam's nodes, aliases, tags and links, and compute backlinks, exactly as org-roam would; verified against an Emacs oracle.
- `read-view`: Rendered note view with header, tags, parent MOC, backlinks and missing-link handling.
- `note-editor`: Raw org editing surface with syntax highlighting, keyboard accessory bar, protected ID, save flow, and the desktop/iPad editing layout.
- `link-picker`: Note picker sheet that inserts `[[id:...][Title]]` links.
- `note-creation`: Create notes from the four templates, byte-matching the Emacs capture templates.
- `moc-linking`: Two-sided link-to-MOC (`#+parent` plus an entry under the MOC), mirroring the Emacs command.
- `journal-today`: Today's journal entry with date ID and title, topics, day navigation.
- `search`: Fuzzy title/alias search with type filters, recent notes, and full-text search.
- `sync-and-conflict`: Pull, commit, fast-forward-only push, status vocabulary, conflict view and error state.
- `offline-queue`: Offline read cache and an append-only queue for new journal/capture text.
- `theming-and-tokens`: Light, Sepia and Dark themes from one token set, theme setting, type scale, contrast guarantee.
- `app-shell`: Navigation shell on phone and desktop, the More tab, empty and error states.
- `deployment`: Docker image, notes volume, env and secret file names, health, exposure.
- `ci-pipeline`: Lint, typecheck, unit, fixture conformance versus the Emacs oracle, contrast, hygiene, and the required status check names.

### Modified Capabilities

None. The repository has no existing specs.

## Impact

- New repository content only: `openspec/`, `fixtures/edge-notes/`, README pointer. Nothing runs yet.
- Public repository: the plan, fixtures and examples use invented content only. Every example title, name and ID in these artifacts is synthetic.
- Follow-up outside this repo (not part of this change): an ops card for the NAS stack and Cloudflare Access application, and Mason creating the deploy key (per the HKB decision record, 2026-12-13).
- This PR has no CI checks because no CI exists yet; the first build batch adds it.

## Open Questions

Each has a recommendation; none blocks the specs as written. The specs follow the recommendation.

1. **Where do new permanent notes land?** The Emacs capture templates write to `permanent/` with no filetags, and the spec follows that. The spike observed that a separate Emacs flow may also capture ideas elsewhere and move them later. Recommendation: follow the capture templates (`permanent/`, no tags). Mason confirms against his own notes privately before batch 8; if his flow differs, one template constant changes.
2. **When does a save commit?** Recommendation: edits autosave to a local draft immediately; a commit-and-push happens on Done, when leaving the note, and after 5 seconds of idle typing, coalesced into one commit per burst.
3. **Does System theme ever mean Sepia?** The design says Sepia "can stand in for light when the system is light". Recommendation: no extra toggle in MVP; System follows the OS (Light or Dark) and Sepia is chosen explicitly.
4. **Commit message verbs.** Emacs writes `#desktop: UPDATE <file> - <time>` and `#desktop: MOVE`/`DELETE`. Recommendation: the app writes `#pocket: UPDATE <file> - <time>` for edits and creations (as Emacs does for captures) and never moves or deletes in MVP.
5. **Image registry.** Recommendation: CI publishes a public image to GHCR on pushes to `main` (the image contains no notes); the NAS pulls it. Alternative: build on the NAS.
6. **Real-corpus oracle runs.** Public CI can only run on synthetic fixtures. Recommendation: provide a local script that runs the same comparison against a real notes checkout, run by Mason on demand or after an org-roam or Emacs bump, with its output never committed.
7. **Status and org syntax colors.** The design names these tokens but prints no values. The values in `apps/web/src/styles/tokens.css` are proposed and pass AA by the contrast check. Recommendation: the maintainer eyeballs them on device in batch 3 and any change must keep the check green.
8. **Image attachments.** The brief mentions "a simple image display". Recommendation: defer to phase 2; MVP shows image links as plain links.
9. **Required status checks.** Branch protection requires configuration after the first green CI run. Recommendation: after batch 1 merges and its run is green, add the seven check names from `ci-pipeline` as required checks.
10. **Delete and rename of notes.** Recommendation: out of scope for MVP; notes are created and edited only, so the app never produces `MOVE`/`DELETE` commits.
