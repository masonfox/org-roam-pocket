# Batch 12 decision record: link to MOC (tasks 12.1 to 12.3, and review question 76)

Status: implemented, 2026-12-16. Branch `masonfox/batch12-moc-link` from freshly fetched
`origin/main` **b185119e62902e86abe9d87bbcea69ea7f7096b5** (batch 9, journal and Today, #14).
Classification: **user-facing** (new note actions, the MOC's "Add a note to this map", a parent
field on the create sheet, two new write routes, the picker's "Link to “X”").

Sources read: `tasks.md` section 12, `specs/moc-linking` (17 scenarios), the parent parts of
`specs/note-creation` ("Create a person under a MOC") and `specs/sync-and-conflict` ("Multi-file
commit"), `design.md` D4 (Emacs is the reference, byte preservation), D5 (write path), D9 (one
commit per action, fast-forward pushes) and D14 (typed routes, Query, writes invalidate),
`batch7-decision.md`, `batch8-decision.md` (the create path this reuses: commit built beside the
branch, moved forward only on a confirmed push, stop and restart, the draft guard),
`batch9-decision.md`, `c03-flake.md`, the worker rules' threat model, and the code:
`apps/api/src/{server,git/repo,git/message}.ts`, `apps/web/src/{read,create,editor}/*`,
`packages/org` (`parseOrgDocument`, `indexFile`, `journal.ts`'s line helpers), the oracle sidecar.

## Plan per task

### 12.1 Pure functions (`packages/org/src/moc-link.ts`)

- `targetHeading(parentIsRoot, noteIsMoc)`: `Notes`, or in the root `Maps of Content` /
  `Other Higher-Order Notes`.
- `setParentLine(text, moc)`: replace the first `#+parent:` header line whole, else insert one
  after the last `#+title:` / `#+created:` / `#+filetags:` header line, else after the file
  property drawer, else at the start. New lines use the file's first line break.
- `setMocLevelTag(text, parentIsRoot)`: only for `moc`-tagged files; the first `#+filetags:`
  value rewritten with `top`/`nest` removed and the right one appended last.
- `addMocEntry(mocText, heading, note)`: unchanged when the MOC already links the note's ID;
  after the last non-blank line of the heading's own section; a missing heading is appended after
  one blank line as `* <heading>`.
- `linkNoteText` and `linkTexts` compose these; `isMocText`, `parentIdOf`, `mocLinksTo` read.
- Goldens: `fixtures/moc-link/before/` (14 invented files, IDs `ffffffff-1200-4000-8000-…`,
  CRLF, no final newline, a drawer-only note, a `** To sort` subheading) and the result of nine
  sequential link steps in `fixtures/moc-link/notes/`, written by
  `packages/org/test/write-moc-link-golden.ts`. The conformance job indexes the goldens with the
  Emacs oracle (new step; job name `conformance` unchanged).

### 12.2 Two-file write (`NotesRepo.link`, `undoLink`; `POST /api/link`, `POST /api/link/undo`)

- The create path (`commitBeside`): fetch, both files read at the base revision and at HEAD; the
  plan applied to HEAD; if HEAD moved, the base's change must merge into HEAD exactly as the plan
  applied to HEAD (otherwise 409 `changed`, nothing written; overlapping edits never joined).
  One commit with both files (`#pocket: UPDATE <note>.org, <moc>.org - …`, trailer
  `Pocket-Action: link`), pushed by SHA, the branch moved forward only on a confirmed push; busy,
  uncertain and stop-and-restart answers as for creates.
- Refusals: self link (409 `self`, "A note can't be its own MOC", checked first), not a MOC (400),
  already linked (409, the note's parent is this MOC), not UTF-8 (409), writes disabled (403),
  blocked worktree (503).
- Undo: only a commit with `Pocket-Action: link` that is an ancestor of HEAD; refused (409
  `changed`) unless both files at HEAD are byte-identical to what the link wrote; a new commit
  (`Pocket-Action: undo-link`) restoring the exact previous bytes.
- Parent on create: `POST /api/notes` takes `parent: { mocId }`; the new file gets `#+parent:`
  (and `top`/`nest` for a MOC) and the MOC its entry, in the create's one commit (`also` file,
  merged against the index revision; 409 `parent-changed` if the MOC changed there).
- `GET /api/index` names the root (`root: <id> | null`) from `ROOT_NOTE_PATH`.

### 12.3 UI (`apps/web/src/moc/*`, `read/NoteScreen.tsx`, `create/*`)

- `useMocLinking`: "Link to MOC" (opens the parent when there is one, the picker when not; spec
  "Follow an existing parent"), "Choose a different MOC", "Add a note to this map" on maps; the
  lazy `MocPicker` (the link picker restricted to MOCs and the root, or to file notes with Recent
  first); the status claim (one create or link at a time); the draft guard (sent only when the
  served text is the text on screen and nothing is saving); toast "Linked to <title>" with Undo
  for 4 seconds; then the index is invalidated and the note re-read (D14).
- Create sheet: optional "Parent MOC" (Choose a parent MOC / Change / Remove) with the preview
  showing the `#+parent:` line; not offered for a create from a missing `roam:` link.
- Q76 (folded in): from the link picker, a duplicate title offers "Link to “X”", which inserts
  `[[id:<id>][X]]` at the cursor and stays in the editor. Find and the New tab keep "Open “X”".

## Acceptance criteria

- **AC1** The pure functions produce the goldens byte for byte (LF, CRLF, no final newline), and
  the goldens index in the Emacs oracle with 0 mismatches.
- **AC2** Every `moc-linking` scenario (17) has a passing test named `spec: <scenario>`.
- **AC3** A link is one commit touching exactly the note and the MOC, or nothing; overlapping
  edits are never joined; the previous MOC is never edited; Undo restores the exact bytes or
  refuses.
- **AC4** Byte preservation: link and Undo change only the computed bytes of both files and no
  other blob, for the fixture set as stored, CRLF and mixed.
- **AC5** Review mode can link and undo, only in its temp remote; the default proxy cannot; the
  allow-list matches exactly `/api/link` and `/api/link/undo`.
- **AC6** The UI entry points, the parent field and Q76 work through the screen (component tests)
  and are captured in `docs/screenshots/batch12/`.

## Test plan (all named tests exist and pass)

| AC | Test |
| --- | --- |
| AC1 | `packages/org/test/moc-link.test.ts` (27 tests: the goldens byte for byte, the CRLF goldens really CRLF, both-direction edges, and the `spec:` tests below); `npm run conformance` step "link-to-MOC goldens" (`--notes-dir fixtures/moc-link/notes`: files=14 nodes=14 links=21, 0 mismatches) |
| AC2 | `moc-link.test.ts` › "spec: No parent yet…", "spec: Change the parent…", "spec: Previous MOC is not edited (golden)…", "spec: Append to Notes…", "spec: Missing heading…", "spec: Already listed…", "spec: Link a MOC under root…", "spec: Link a plain note under root…", "spec: MOC under root becomes top…", "spec: Relink top MOC under another MOC…", "spec: Non-MOC tags are left alone…"; `apps/api/test/link-api.test.ts` › "spec: Multi-file commit (sync-and-conflict)…", "spec: Previous MOC is not edited…", "spec: Self link…", "spec: Undo…", "spec: Create a person under a MOC…"; `apps/web/test/moc-link-flow.test.tsx` › "spec: Picker restriction…" (2), "spec: Already linked…", "spec: Self link…", "spec: Undo…", "spec: MVP scope…", "spec: Add a note to a map…", "spec: Create a person under a MOC (through the screen)…" |
| AC3 | `link-api.test.ts` (21 tests: also already linked 409, 400/404/403, no `ROOT_NOTE_PATH` 400, index names the root, an Emacs edit elsewhere merged, an overlapping edit 409, push throws 504, undo after a change 409, undo twice / not a link, undo with the note only, a MOC under root on create, parent invalid 400) |
| AC4 | `apps/web/test/byte-preservation.test.ts` › "byte preservation through link to MOC and Undo (batch 12)" (3 tests: as stored, CRLF, mixed; four links each — no parent, missing heading, new parent into a file with no final newline, a MOC under root — each undone and redone; expected bytes computed in the test) |
| AC5 | `apps/web/test/review-mode.test.ts` › "link to MOC and its Undo (batch 12) land in the temp remote as #pocket: commits" and the rejected variants (`/api/link/`, `?x=1`, `//link`, `%2F`, `/api/link/undo/x`, `/api/links`, `..`, other methods, non-JSON, override header); `api-proxy.test.ts` › "default proxy is GET/HEAD only (save, create, journal and link paths included)" |
| AC6 | `moc-link-flow.test.tsx` (12 tests: also the toast leaves after 4 s, the draft guard, offline, the root as a parent); `apps/web/test/create-flow.test.tsx` › "a duplicate title from the picker offers "Link to “X”"…(Q76)"; `NoteScreen.test.tsx` and `read-view.test.tsx` (untagged map: disabled with its reason); `npm run screenshots` (`scripts/screenshots-moc.ts`, 36 captures, touch targets audited) |

## What was built, and deviations

- **Push rejected** (spec: "both files stay in the local pending state together and show Not
  synced"): built like note creation, as the brief asked: the commit is built beside the branch
  and dropped when the push is rejected repeatedly; nothing is written and the answer is 503
  "The notes repository kept changing while linking. Nothing was linked. Try again." Both sides
  are still always together. Review question 156: the spec scenario "Push rejected" is
  **pending Q156** (Mason decides); the test is named for what it checks ("every push rejected:
  nothing is written…").
- **Already linked** is refused (409) when the note's parent is already the chosen MOC, even if
  the MOC does not list the note (question 155).
- **Undo** is limited to Pocket's own link commits and refuses when either file changed since
  (never joins edits; question 159).
- **Root**: `ROOT_NOTE_PATH` names the root; without it, no note is the root (question 157).
  `/api/index` gained a `root` field; `AppDeps` gained `rootNotePath`.
- **The picker** gained `title`, `only`, `relatedLabel`, `allowCreate`, `chips` and `onPickNode`
  props; `LinkPicker` now imports the keyboard helper directly, so it is its own 9.5 kB chunk
  and no longer pulls CodeMirror into the read view.
- **Review kit**: `npm run dev` also seeds `fixtures/moc-link/before/` with `ROOT_NOTE_PATH` set
  to its root (a constant); the review proxy forwards exactly `POST /api/link` and
  `POST /api/link/undo` with a JSON body.
- **Bundle**: main chunk 231.36 kB (gzip 77.56) at the base, 239.72 kB (gzip 80.06) now:
  +8.4 kB (+2.5 kB gzip) for the note actions, the toast, the parent field and the org functions;
  the pickers are lazy. EditorScreen 345.55 → 335.92 kB (LinkPicker split out).

## Human check still open (task 12.3)

Mason compares what Pocket writes with his own Emacs link-to-MOC command on a throwaway copy
(review doc 4f, last item; the byte rules are questions 150 to 154). Task 12.3 stays open for
that part only.

## OPEN ITEMS (product questions, not decided; also in the review doc, questions 150 to 162)

1. (150) Where `#+parent:` goes in a note without one.
2. (151) Changing the parent replaces only the first `#+parent:` line.
3. (152) `top`/`nest`: only `moc` files; removed from every `#+filetags:` line, the new one
   appended once at the end of the last line (review round 1, KE).
4. (153) The entry's heading match (first heading, any level, no keyword, exact text) and place
   (before subheadings); a missing heading appended after one blank line as `* <heading>`.
5. (154) Entry text, and line breaks in the file's first break.
6. (155) Already linked: refused, or mend the MOC?
7. (156) Push rejected: nothing written (built) vs the spec's local "Not synced". The spec
   scenario "Push rejected" is pending Q156: no test claims it; `link-api.test.ts` checks only
   that nothing is written when every push is rejected.
8. (157) The root note only from `ROOT_NOTE_PATH`.
9. (158) "Add a note to this map" only on `moc` notes and the root.
10. (159) Undo: toast only, Pocket link commits only, refused after a change.
11. (160) Parent on create for every template, not from a `roam:` link; the parent-changed text.
12. (161) Offline until batch 11.
13. (162) Wording.
14. Q76 is built as briefed but stays open in the review doc (batch 10 writes its decisions).

## Review round 1 fixes (2026-12-16)

Findings in `.multi-review/r1/`; one commit per item, each with a regression test.

- **KA** (correctness-1, spec-1, maintainability-2): parent-on-create reads both versions of the
  MOC with the round-trip guard (`readUtf8At`) and refuses the whole create (409 `not-utf8`,
  nothing written) when either is not lossless UTF-8. `CreateResult` gained `not-utf8`.
- **KB** (correctness-2, security-1, spec-2, maintainability-1): a plan refused on the read text
  but writing on the latest one is `changed`; every file changed since the read that the link
  writes must merge (read plan into latest) to the wanted text, also when the read plan left it
  alone.
- **KC** (correctness-3, -5, security-2, spec-3, maintainability-3): each attempt parses both
  latest texts with the indexer (file ID, and `moc` tag or root path for the parent) and refuses
  `changed`; parent-on-create checks the MOC the same way (`CreateAlso.check`) and refuses
  `parent-changed` when the merged MOC differs from `addMocEntry` on the latest text.
- **KD** (correctness-4, security-3, -4, spec-4, maintainability-4, tests-2): link commits carry
  `Pocket-Link-Note` and `Pocket-Link-Moc`; Undo reads only the final trailer block strictly,
  checks both files against the link revision and restores only those the link changed. Trailer
  values strip C1 controls and U+2028/U+2029. A link commit made before this fix cannot be undone
  (none was ever deployed).
- **KE** (correctness-6, maintainability-6): level tags across every `#+filetags` line (golden
  `maps/sauce_shelf.org`).
- **KF** (correctness-8, spec-6, maintainability-5): one reload generation in `NoteScreen` for
  editor exits, links and Undo; a superseded answer is dropped.
- **KG** (spec-5, maintainability-7): the root note outside `maps/` without the `moc` tag shows
  "Add a note to this map" after its body.
- **KH** (tests-3, tests-4): a competing Emacs item at the MOC append point; Undo at 3999 ms and
  not at 4000 ms on a fake clock.
- **Q156** (correctness-7, tests-1): behaviour unchanged, pending Mason; the test is renamed.
- Known debt: the new note's `#+parent` description and the MOC entry use the titles the index
  had (an Emacs retitle in the race keeps the old title in the link text; IDs are checked).

## Review round 2 fix (2026-12-17, final)

- **LA** (correctness-1, security-1): the indexer exposes `fileTagLines`, the line numbers of
  every `#+filetags` line it reads (below the first heading too). `isMocText` and
  `setMocLevelTag` use them, so MOC detection agrees with the server's MOC list and a relinked
  MOC keeps no stale `top` or `nest` from a `#+filetags` line under a heading. Other bytes and
  line endings are kept. Tests: `a #+filetags line below the first heading is read and edited
  too, CRLF kept (round 2, LA)` and `root entry: a MOC whose moc tag sits below the first
  heading goes under Maps of Content (round 2, LA)`; both fail on `e7428fc`.
- Known debt (correctness-2, not fixed): a root-level file name with a leading space (for
  example ` Child.org`) loses its path trailer, because trailer values are trimmed, so Undo of
  that link answers not-a-link. Undo refuses and nothing is written, so no bytes are at risk;
  exotic paths are out of scope by the threat model.

## Decision log

- 2026-12-16: implemented from the brief; byte rules not in the spec chosen conservatively
  (insert, never reflow; first line break; first matching line) and listed above.
