# Batch 8 decision record: note creation and templates (tasks 8.1 to 8.4)

Status: implemented, 2026-12-15. Branch `masonfox/batch8-note-creation` from freshly fetched
`origin/main` **ecd46e64a19431b382cc4f95b901ba932a9fa953** (the TanStack Query and Router
refactor, #11). Classification: **user-facing** (New tab, a new write route, creation from Find,
the link picker and the missing-link sheet).

Sources read: `tasks.md` section 8, `specs/note-creation`, the create parts of `specs/read-view`
("Missing roam link"), `specs/search` ("Create from search") and `specs/link-picker` ("Create from
the picker"), `design.md` D9 (templates as data, slug) and D14 (typed routes, Query, writes
invalidate), `batch6-decision.md` (save path, review kit), `batch7-decision.md` (picker create
stub), `refactor-query-router-decision.md`, `c03-flake.md` (no fixed time limits on real git
saves), and the code: `apps/api/src/{server,git/repo}.ts`, `apps/web/src/{router,shell/*,read/*,
editor/*,search/FindScreen}.tsx`, `packages/org` (`indexFile`, `link-insert`), the oracle sidecar.

## Plan per task

### 8.1 Templates and slug (`packages/org/src/templates.ts`)

- One data table, `TEMPLATES`: per kind (note, literature, moc, person) its label, card detail,
  folder, title suffix, filetags, extra header lines and body. `renderTemplate(kind, {title, now,
  id})` is the only renderer; the server writes with it and the client previews with it.
- `slug` follows `org-roam-node-slug`: NFD, drop the combining marks org-roam lists, NFC, every run
  of non-`[:alnum:]` (Emacs: `\p{L}\p{M}\p{Nd}\p{Nl}`) becomes `_`, runs of `_` collapse, one `_`
  trimmed at each end, lowercase.
- Timestamps: `inactiveTimestamp(wallClock, withTime)` with English weekday abbreviations,
  device-local fields (the client sends its wall clock as `YYYY-MM-DDTHH:MM`).
- Goldens: `fixtures/templates/notes/{permanent/sample_idea,literature/sample_novel,
  maps/sample_topic,people/robin_sample}.org`, rendered from `packages/org/test/template-cases.ts`
  and compared byte for byte; the same directory is indexed by the Emacs oracle in `npm run
  conformance`.
- Slug oracle: `fixtures/templates/slug-cases.json` (59 invented titles: accents, punctuation, CJK,
  Cyrillic, emoji, digits in other scripts, combining marks, underscores, edge cases) checked
  against `org-roam-node-slug` through the sidecar (`sidecar-slug`, `conformance/src/slug.ts`).

### 8.3 Create endpoint (`POST /api/notes`, `NotesRepo.create`)

- Body `{kind, title, now, roam?}`; the server picks the ID (`randomUUID`, regenerated if the index
  has it) and the path (`folder/slug.org`). The client cannot pass either (extra fields dropped).
- In the save queue (same lock as saves): fetch, rebase onto the remote, then the duplicate check
  on `git ls-tree HEAD -- folder/` ignoring case; write; one `#pocket:` commit; fast-forward push.
  A rejected push drops the create commit and runs the whole create again (pull, duplicate check,
  source merge) up to the save flow's retry limit (review round 1, cluster A). A create is never
  left unpushed (review round 2, cluster H): when every push is rejected the create commit is
  dropped and the answer is 503 busy.
- Responses: 201 created (and pushed); 503 busy (every push rejected, nothing written); 409
  `exists` with the existing note's id, title and path; 409 `source-changed` (8.4); 502 unreachable
  (fetch or push failed, nothing written); 400 invalid with the title-problem sentence; 403 writes disabled; 404 unknown
  source note.
- Review kit: `apps/web/scripts/api-proxy.ts` allows `POST /api/notes` exactly (JSON body, no
  method-override header) in review mode only; the default proxy still refuses it.

### 8.2 New tab and title step (`apps/web/src/create/*`, `shell/screens/NewScreen.tsx`)

- Routes `#/new` (cards; `?title=` carried from Find) and `#/new/$kind` (title step; `?title=`),
  typed, validated search, `routerPath` extended for the nested path, New tab current on both.
- Cards: Note, Literature, Map of content, Person, each with its folder; a disabled journal
  shortcut with its reason (journal is batch 9).
- Title step: field, path and full-text preview rendered by `renderTemplate` with the device's
  wall clock (ticking at each minute) and a placeholder ID; Create disabled with the reason when the
  title cannot be created; duplicate message with "Open “X”"; offline sentence "Creating notes needs
  a connection".
- On 201 the index query is invalidated, the new note opens in Edit with the cursor at the end
  of the body; the status shows Saving then Saved (refined in round 2: open items 22 and 24).
- Entry points: Find's "Create note “q”" opens `#/new?title=q`; the link picker's create row
  opens the same flow in a sheet and inserts `[[id:<new>][<title>]]` on success.
- Parent MOC on create ("Create a person under a MOC") is **not built**: task 12.3.

### 8.4 Missing roam link (`packages/org/src/roam-rewrite.ts`, `read/MissingLinkSheet.tsx`)

- The sheet's "Create as Note (permanent)" creates a Note; "Choose a template…" shows the template
  cards and title step in the sheet, title filled in.
- The request names the source note, its base revision and the tapped link (its ordinal among the
  rendered roam links and its raw text). The server rewrites only that link to
  `[[id:<new>][<desc or path>]]`, merged three-way against the latest source, and commits the new
  note and the source in **one** commit. Overlap with a remote change, or a link it cannot locate
  unambiguously, refuses the whole create (409 `source-changed`, nothing written).

## Acceptance criteria

- **AC1** `renderTemplate` output is byte-identical to the four goldens; the goldens index in the
  Emacs oracle with 0 mismatches.
- **AC2** `slug` equals `org-roam-node-slug` for every title in the table (oracle-checked).
- **AC3** Every `note-creation` scenario except "Create a person under a MOC" (12.3) has a passing
  test named `spec: <scenario>`.
- **AC4** Create endpoint: duplicate after pull → 409 naming the existing note, nothing written;
  one `#pocket:` commit; fast-forward push; same queue as saves; byte preservation.
- **AC5** Review mode can create (only to its temp remote); the default proxy cannot; the
  allow-list matches only the exact path.
- **AC6** New tab with four cards and the journal stub; title step with path and header preview;
  preview equals the written file apart from the ID (end to end, real API and git).
- **AC7** Typed routes `#/new` and `#/new/<kind>?title=` survive reload, hash change and Back;
  writes invalidate the index query; the new note opens in Edit with the cursor in the body.
- **AC8** Duplicate message and offline sentence as above.
- **AC9** Find and the link picker create real notes.
- **AC10** Missing roam link: creates the note and rewrites only the tapped link in the same
  commit; the same roam link twice changes only the tapped one; overlap refuses.
- **AC11** Screenshots 390/820/1280 × Light/Dark for the New tab, each template's title step,
  duplicate, offline and the missing-link sheet.

## Test plan (all named tests exist and pass)

| AC | Test |
| --- | --- |
| AC1 | `packages/org/test/templates.test.ts` › "golden files (fixtures/templates/notes)" (`<kind>: <path> is byte-identical…` ×4); `npm run conformance` step 2 (`--notes-dir fixtures/templates/notes`: files=4 nodes=4, 0 mismatches) |
| AC2 | `templates.test.ts` › "spec: Accents and punctuation", "matches org-roam-node-slug over the oracle-checked table…"; `conformance/src/slug.test.ts` › "the table, the app slug and the oracle answer must all agree"; `npm run conformance` step 3 (59 titles, 0 mismatches) |
| AC3 | `templates.test.ts` › "spec: Drawer text", "spec: Create a note", "spec: Literature title is as typed", "spec: User adds the book habit", "spec: MOC title suffix", "spec: Slug excludes the suffix", "spec: Suffix typed by the user is not doubled", "spec: Person created date", "spec: Weekday abbreviation is English", "spec: Accents and punctuation"; `apps/web/test/create-flow.test.tsx` › "spec: Choose a template…", "spec: Preview matches output (<kind>)…" ×4, "spec: Open after create…", "spec: Duplicate title…"; `create-api.test.ts` › "spec: Duplicate title (No overwrite)" (4 tests) |
| AC4 | `apps/api/test/create-api.test.ts` (20 tests: each template one commit touching only that file; device trailer; duplicate in the clone / by the pull / ignoring case / racing push; invalid input; extra fields dropped; 403; 502 unreachable; push race; rejected every time → 503 busy, nothing written); `apps/web/test/byte-preservation.test.ts` › "byte preservation through note creation (batch 8)" (each template adds one file, every other blob identical; the roam rewrite changes only the link bytes) |
| AC5 | `apps/web/test/review-mode.test.ts` › "create (batch 8) lands in the temp remote as one #pocket: commit", rejected path variants (`/api/notes/`, `?x=1`, `//notes`, `%2F`, `/api/notes/new`, other methods, non-JSON, override header); `api-proxy.test.ts` › "…save and create paths included" |
| AC6 | `create-flow.test.tsx` › "spec: Choose a template…", "spec: Preview matches output (note/literature/moc/person)…", "Create stays disabled until the title has a letter or digit…" |
| AC7 | `apps/web/src/router.test.tsx` › `routerPath` cases `#/new/note`, `#/new/moc?title=…`, `#/new/journal` → `/new`, `#/new?title=…`, unknown search dropped; staticData `/new/note` → New; "batch 8: #/new/<template>?title= opens the title step on reload, on a hash change and on Back"; `create-flow.test.tsx` › "spec: Open after create: Edit mode, status Saving then Saved; Back goes to the cards" |
| AC8 | `create-flow.test.tsx` › "spec: Duplicate title…", "offline: cards and Create are disabled…"; `MissingLinkSheet.test.tsx` › "spec: Offline (read-view)…", "a duplicate file name…" |
| AC9 | `create-flow.test.tsx` › "spec: Create from search: the template chooser opens with the query as the title", "spec: Create from the picker: the editor contains an id link to the new note" |
| AC10 | `packages/org/test/roam-rewrite.test.ts` (7 tests, incl. "the same roam link twice: only the tapped one changes", CRLF); `create-api.test.ts` › "POST /api/notes with roam (task 8.4)" (5 tests: one commit, merge, overlap 409, wrong place 409, 404/400); `create-flow.test.tsx` › "spec: Create from a missing link (task 8.4)" (one commit `#pocket: UPDATE worm_bin.org, compost_basics.org - …`; the same roam link twice); `MissingLinkSheet.test.tsx` › "spec: Create from a missing link…", "\"Choose a template…\" goes through the template choice…" |
| AC11 | `apps/web/scripts/screenshots-create.ts` (part of `npm run screenshots`) → `docs/screenshots/batch8/` (48 images + README) |

The end-to-end tests (`create-flow.test.tsx`) run the real API and git against a local bare remote
built from `fixtures/read-view`; they wait on the create request's promise and on the UI, never on
a fixed time limit (`c03-flake.md`).

## What was built, and deviations

Built as planned. Deviations and technical calls:

- **Shared link writer.** `escapeLinkPath`, `cleanDescription` and `orgIdLink` moved from
  `apps/web/src/editor/link-insert.ts` to `packages/org/src/link-make.ts` so the server writes the
  8.4 rewrite with the same function as the picker; `link-insert.ts` re-exports them.
- **Locating the tapped link.** The client sends the link's ordinal among rendered roam links
  (`roamLinkSites`) and its raw text; the server maps that to an offset by counting occurrences of
  the raw text inside the link's top-level block and refuses when the count does not match (a roam
  link whose text also appears outside a link in the same block is refused; open item 18).
- **The source must be what the reader saw.** The sheet sends the source only when the note on
  screen equals the server copy; otherwise it says "This note is still saving. Try again in a
  moment." (an unsaved edit in progress).
- **Unreachable remote creates nothing** (502), unlike a save, because the duplicate check needs the
  latest remote.
- **Commit message** for the missing-link create lists both files:
  `#pocket: UPDATE <new>.org, <source>.org - <server time>`, the save format with two names.
- **Pure package typecheck.** `packages/org` has no DOM or Node types, so the 255-byte file-name
  check counts UTF-8 bytes itself (boundary tests at 3- and 4-byte characters).
- **Screenshots of earlier batches.** Batch 8 changes three earlier harness states, so their images
  and READMEs were regenerated: batch 4's missing-link sheet (the create buttons are now enabled;
  that harness runs with writes disabled, so a tap would be refused), batch 5's Find no-result
  ("Create note …" now enabled) and batch 7's picker no-match (the row is no longer tapped: it
  opens real creation). The other images of those sets were left as they were.
- **Writes disabled is learnt on tap.** The web app has no writes-enabled flag; as with saves, a
  create on a server without a deploy key is refused (403) and the message says so (open item 19).
- **Picker default stub.** `LinkPicker`'s default `createNote` stub stays for component tests;
  `NoteScreen` always passes the real handler.

Bundle (`vite build`, apps/web), against the base commit built the same way: `main` 189.82 kB
(gzip 64.07) → **203.89 kB (gzip 68.62)**, +14.1 kB (+4.6 gzip: templates, slug, the create flow
and routes); `EditorScreen` 345.11 kB (gzip 113.63) → 344.86 kB (gzip 113.55) (the link writer
moved to `packages/org`, shared with `main`); `ThemeSwitcher` unchanged at 234.15 kB. (Batch 7's
record, before the refactor split the chunks: `main` 75.99 kB, `EditorScreen` 340.73 kB.)

Review kit: `npm run dev` (review mode) creates notes in its temporary remote through the exact
`POST /api/notes` route; `npm run dev:fixtures` refuses creation as it refuses saves. The checklist
is section 4d of `docs/review-batches-4-6.md`, questions 65 to 93.

## Human check still open (task 8.1)

**Mason compares the goldens with his Emacs capture templates** before merge:

- `fixtures/templates/notes/permanent/sample_idea.org` (Note)
- `fixtures/templates/notes/literature/sample_novel.org` (Literature)
- `fixtures/templates/notes/maps/sample_topic.org` (Map of content)
- `fixtures/templates/notes/people/robin_sample.org` (Person)

Bytes the spec does not pin (open item 3) are the ones to look at first.

## Review round 1 fixes (2026-12-16)

Multi-review round 1 (`.multi-review/r1/`), seven clusters, one commit each:

- **A** A rejected create push is never replayed file by file. Before, the rebase after a rejected
  push treated the create commit like a save: a file arriving in the race answered 409 "nothing
  created" while the source's `[[id:<new>]]` rewrite was pushed (a dangling link); a case variant
  was not re-checked; a source overlap answered 201 with a silent conflict record
  (`sourceConflictId`). Now the create commit (new file and source edit) is dropped with
  `reset --keep` to the commit before it, with no conflict record, and the whole create runs again
  on the new remote, answering exists / source-changed / created exactly as before a push. A failed
  fetch on a retry answers 502 (nothing created). `sourceConflictId` is removed. (Round 1 still
  kept the commit local as 202 Not synced when every push was rejected; round 2, cluster H, removed
  that: see below.)
- **B** A create that writes nothing leaves the shell's one status alone. Status updates may be a
  function of the current status (`StatusUpdate`): the create marks its own Saving, puts back the
  status it replaced when nothing was written, and leaves a status someone else set meanwhile (the
  editor's Saving) alone unless it has worse news. A create's `otherConflictIds` (conflicts its
  pull recorded for earlier saves) are read and shown as Conflict (open item 22).
- **C** A failed write during a create (the source after the new file) removes the new file and
  restores the source, so the title is not blocked.
- **D** A roam link across a line break (CRLF, list continuation) is located through the source
  bytes (each parsed line break matches any line break plus indentation), and its description keeps
  its bytes, inner line breaks and indentation included, as `org-roam-link-replace-at-point` takes
  it from the buffer; only its ends are trimmed (`org-trim`). No refusal or new open item needed.
- **E** byte-preservation pins its roam cases (ordinal, link text, unique context) and rewrites the
  same link twice in one paragraph of a fresh source, later occurrence first; every case must
  succeed. A new create-flow test answered the create with 202: it found that an opening editor
  reported Saved over Not synced; an editor with nothing of its own to report now leaves an
  actionable status (Not synced, Conflict) alone (open item 21). (Round 2 removed the 202 create
  and replaced that test with an editor test of item 21.)
- **F** One offline constant, one `CreateOutcome` component for the duplicate and error alerts,
  an exhaustive block walk in `roamLinkSites`, AreaScreen's `new` case delegates to NewArea,
  no re-exports from `link-insert`.
- **G** Card names and order recorded as open item 20 (not changed).

Bundle after round 1: `main` 203.71 kB (gzip 68.75), `EditorScreen` 345.04 kB (gzip 113.63).

## Review round 2 fixes (2026-12-16)

Multi-review round 2 (`.multi-review/r2/`), three clusters, one commit each:

- **H** A create is never left unpushed (coordinator decision, conservative and consistent with
  open item 10). Round 1 kept a create whose every push was rejected as a local commit (202 Not
  synced); the next sync or save replayed it file by file through `rebaseOntoRemote`, which could
  push the source's `[[id:<new>]]` rewrite while a same-named remote file turned the new note into a
  conflict record (a dangling link), or push a case-variant duplicate. Now any failed push drops the
  create commit (`reset --keep`, new file and source edit, no conflict record), the clone moves to
  the latest remote, and the answer is **503 busy** ("The notes repository kept changing while
  creating. Nothing was created. Try again.") or 502 for a push failure that is not a rejection. The
  202 create path and its client handling are gone. Tests: every push rejected for a plain and a
  roam create: remote unchanged by the app, clone at the remote head, work tree clean, source bytes
  unchanged, nothing to push, and the next save pushes only its own change.
- **I** Status after a create. (a) Every create answer (409, 502, 503 too) carries the conflicts
  its pulls recorded for earlier unpushed saves, and the client shows Conflict whenever they are
  present. (b) A successful create shows Saved only when Saved was showing before; a prior Conflict,
  Not synced, queued count or an editor's in-flight Saving is put back after the create's own
  Saving (open item 24). (c) The status has one owner, `sync/status-owner.ts`: writers `set` it, a
  create `claim`s it (a numbered token) and learns the value before and whether anyone wrote since;
  no side effects in state updaters and no reliance on object identity.
- **J** One push step (`pushOnce`: read-only guard, test hook, bookkeeping, retryable check)
  shared by saves, syncs and creates; the race tests also check the source bytes on the remote and
  in the clone and a clean work tree.

## Review round 3 fixes (2026-12-16)

Multi-review round 3 (`.multi-review/r3/`), four clusters and a test gap, one commit each:

- **K** A create commit never sits on the local branch before the remote has it. Round 2 committed
  on the branch and reset on a failed push, so a push that threw (git could not be started, the
  push hook) or a failing reset (index.lock held) left the commit there for a later sync to publish
  or replay file by file. Now the commit is built beside the branch (blobs through the same clean
  filters as `git add`, a temporary index file removed in a `finally`, `write-tree`,
  `commit-tree` on HEAD), pushed by its ID (`<sha>:refs/heads/<branch>`), and the branch and work
  tree fast-forward to it only after the push is confirmed. Nothing touches the work tree, the
  index or the branch before that, so there is nothing to roll back and no reset: whatever throws,
  the commit is on no ref that a save or sync pushes. If the local fast-forward fails after a
  confirmed push, the answer is still created (since round 7 the clone is brought to it before
  the answer, or the server restarts: see "Review round 7 fixes"). Tests: a
  thrown push (plain and roam), a throwing push hook, a push-only URL failure with fetch working
  (tests-4), the same with `reset` failing, a failing `commit-tree`, a failing local
  fast-forward after a confirmed push; each checks HEAD, the source bytes, a clean tree, and that
  the next sync and save push only their own change.
- **L** A push whose answer was lost. After a push that failed without a clear refusal (anything
  but a non-fast-forward or lock rejection) or threw, the create fetches and checks whether the
  remote branch contains the commit it pushed: if so it answers created and the clone fast-forwards.
  If that fetch fails too, it answers **504 uncertain** (open item 25). Tests: a real fixture push
  answered as timed out (201); the same with the check's fetch failing (504, then the next sync
  brings the note).
- **M** One create at a time across the app. The status owner has at most one open claim; a
  create that cannot claim it is refused before sending, with "Another note is still being
  created. Nothing was sent. Try again when it is done." (open item 26). Tests: two mounts, the
  first dismissed while running, no-write answers in both orders: the prior Conflict comes back.
- **N** An editor opening with nothing of its own to report writes no status at all: Conflict,
  Not synced, a queued count, another writer's Saving and a running create's claim all stay, and a
  save still running publishes its own result. Tests through the real route (App, fixture API):
  a create with 2 queued showing; a create while another note's save is held, then released.
- **O** Every refusal's `otherConflictIds` (409 exists and source-changed, 502, 503, 504) is
  tested from the response body through `readCreateResponse` to the Conflict status.

## Review round 4 fixes (2026-12-16)

Multi-review round 4 (`.multi-review/r4/`): all five lenses on how an ambiguous create push is
classified. Fixed with one principle rather than case by case, one commit per cluster:

**A create answers "nothing written" only when it is proven the attempted commit never reached
the remote**: a failure before anything was sent, or a refusal of the branch that git reports in
its `--porcelain` ref status (`!`), never by reading diagnostic text. Every other push failure
answers **uncertain** unless the attempted commit is verified present on the remote, which
answers **created**.

- **P** The principle. The push is classified by the porcelain ref line for `refs/heads/<branch>`
  on stdout only (remote hook output is stderr): exit 0 accepted; `!` refused, retried when the
  remote moved (`[rejected]`) or the ref was locked, else 502; anything else ambiguous. After an
  ambiguous push: fetch, then `merge-base --is-ancestor` on the fetched ref before any local
  integration (0 present, 1 absent, anything else or a throw unknown); present is 201, absent and
  unknown 504 (the remote may still be taking it). A local merge failure can no longer change a
  confirmed answer. Every error before the push is sent becomes `CreateNotSentError`, answered
  500 `not-created`; nothing after the push throws.
- **Q** A confirmed create the clone could not fast-forward to (a held index.lock) is served at
  once: its files are laid over the work tree in the index, labeled with its commit, so the note
  (and a rewritten source) open in Edit straight away; `refreshIndex` never moves the index back
  to an ancestor; an index refresh error after a create is logged, never the answer. (The overlay
  was removed in round 6: see "Review round 6 fixes".)
- **R** `git check-ignore` on the new path before building the commit (the temporary index
  bypasses `.gitignore`): ignored is 409 `ignored` ("The notes repository ignores this file name
  (<path>). Nothing was created."); an error fails closed (500 not-created).
- **S** The client says "nothing was created" only for a 4xx or the API's no-write envelopes (502
  `unreachable`, 503 `busy`, 500 `not-created`); a 2xx it cannot read as created (a body cut
  off), a 504 and any other 5xx are uncertain.
- **T** Interruption tests: a roam create paused at the push leaves the branch, index, work tree
  and source untouched; killed there and restarted (a fresh repo object), sync and save publish
  nothing of it; a temporary index that cannot be removed is never the real index, and startup
  now removes leftovers.

Every exit of a create and its answer (as corrected in rounds 5 to 10, below):

| Exit | Answer |
| --- | --- |
| Invalid kind, title or time; bad or unknown base commit | 400, nothing written |
| Writes disabled | 403, nothing written |
| The checkout is blocked (changes in no commit, or an interrupted git operation) | 503 `blocked` with the message for that reason, checked before any ID lookup (saves too), nothing written |
| Unknown source note | 404, nothing written |
| First fetch fails (any attempt) | 502 `unreachable`, nothing written |
| The file name exists (ignoring case) after the pull | 409 `exists`, nothing written |
| Source link moved, overlapping source edit, source conflict pulled | 409 `source-changed`, nothing written |
| The repository ignores the file name | 409 `ignored`, nothing written |
| Any other error while preparing (pull, building the commit, check-ignore error, guard) | 500 `not-created`, nothing written |
| Push exit 0 | 201 `created` |
| Branch line `!` `[rejected] (non-fast-forward \| fetch first \| stale info)` or `[remote rejected] (cannot lock ref… \| failed to update ref…)`, retries left | the whole create runs again |
| The same after the first push and 3 retries | 503 `busy`, nothing written |
| Branch line `!` `[rejected] (<other reason>)` or `[remote rejected] (<other reason>)` (a hook declined) | 502 `unreachable` (cause rejected), nothing written |
| Anything else: a time limit, a lost connection, another exit, a throw, `[remote failure]`, an unknown or cut-off summary, a `!` only for another ref, or any exception after the push was sent; the remote has the commit | 201 `created` |
| The same; the remote lacks it, or the check fails or throws | 504 `uncertain` |
| Created | 201 `created`; before the answer the clone fast-forwards to the commit (local, up to 3 tries) |
| Created, but that fast-forward keeps failing | 201 `created`; the repo stops (no more git or index work, and work already queued behind the create is refused); once the 201 is flushed, `onFatal` runs: the process exits 1 and the container's restart policy starts it again |
| The same, and the client disconnected before the answer | `onFatal` runs at once (the closed response emits nothing more), exactly once |
| After the stop, until the restart: any request (reads, `/healthz`, saves, creates, syncs, search) | 503 `restarting`, nothing run (client: open item 28) |
| Restart | the startup path: clone check, pull (fast-forwards to the create when nothing is unpushed), index |
| Restart in the review kit | the same confinement checks as the first start, before any sync or push (exactly one effective fetch url and one effective push url, both the temporary bare remote, each compared exactly: one git terminator stripped, any CR, LF, blank or extra record refused, and the generated absolute spelling required, on Windows also with `/`, never relative or with `..`, before its real path is checked); a missing or changed clone or remote keeps the API down |
| Startup: the checkout has changes or a git operation in progress | first a checked inventory (each operation marker, `ls-files --stage`, `status`); any git error blocks |
| Startup: any operation marker (`rebase-merge`, `rebase-apply`, `MERGE_HEAD`, `CHERRY_PICK_HEAD`, `REVERT_HEAD`, `sequencer`) in the git directory `rev-parse --absolute-git-dir` names (also when `.git` is a file; an error, or a path that is not UTF-8, blocks), each checked on its own, or any unmerged index entry | blocked as an interrupted git operation: never finished or aborted by the server; every byte, marker and index stage kept; logged without paths ("a git operation was interrupted ... someone must finish or abort it by hand in the server's clone"); `/healthz` 503; saves and creates 503 `blocked` with that message; syncs `not-synced` with it |
| Startup: no operation, and every inventoried path's staged blob and file are absent or the bytes of that path in HEAD or `origin/<branch>` (a fast-forward cut short) | each path is checked again and put back to HEAD (`restore`) or, untracked, removed; the final inventory must be clean; then the pull fast-forwards |
| Startup (or any refresh): a path in no commit, a path that appears or changes during recovery, or a failed git command | nothing more touched or indexed; every byte kept; logged without paths or text; `/healthz` 503; saves and creates 503 `blocked`; syncs `not-synced`, until fixed by hand |
| After a block, in the same process: startup's pull and refresh, refreshes after reads and writes, any automatic retry | blocked without looking or acting; only an explicit `POST /api/sync` (or a restart) runs recovery again |
| Startup: the pull fails (a held lock, an unreachable remote), or read-only mode leaves remote commits outside HEAD | never an exit: the server serves HEAD, `/healthz` 503 until a pull succeeds and a refresh after it indexes the current HEAD |
| `/healthz` | 200 only when a pull succeeded since the start, a refresh completed after it, the last refresh did not fail and the index's commit is the current HEAD; in read-only mode, a later successful fetch proving the clone diverged drops it until an integration and a refresh that ran after that divergence (a failed fetch alone leaves it); a failed ahead count stops a read-only sync before any rebase |
| Any other startup failure | never an exit: the server serves, `/healthz` 503 |
| Index refresh fails after any answer | the answer stands (logged by name); the index is marked stale (`/healthz` 503 until a refresh succeeds); GET of a missing note, or of one changed since the index's commit (or whose text cannot be read at either), retries the refresh, else 503 `stale` |
| Client: 2xx not readable as created, 504, other 5xx | uncertain sentence |
| Client: no answer at all (fetch rejects) | offline sentence (open item 25) |

## Review round 5 fixes (2026-12-16)

Multi-review round 5 (`.multi-review/r5/`), four clusters, one commit each:

- **U** Git also prints `!` for `[remote failure] (remote failed to report status)`, when the
  branch may have been updated. Only `[rejected] (<reason>)` and `[remote rejected] (<reason>)`
  on the branch's own line are refusals (`definiteRefusal`); everything else is checked.
- **V** The "not sent" answer covers only a create's preparation; the push and everything after it
  never throw and never answer "nothing written" unless git reported the branch refused. A
  throwing clock or a synchronously throwing merge after an accepted push still answers 201.
- **W** A confirmed create is the index's pending create until a refresh succeeds at a HEAD that
  contains it (one tri-state ancestry helper; unknown keeps it). While pending, the index serves
  its files (all of them at its parent; on a HEAD a failed save moved, those HEAD did not change),
  GET reads them at the create's commit, and GET of a missing id and `/api/index` retry a failed
  refresh. This also closes the window round 4 left open (a save that could not push dropping
  the new note from the index). Not kept across a server restart: the startup sync catches up.
  (Replaced in round 6 by the catch-up below, itself replaced in round 7 by stop and restart.)
- **X** Create errors are logged by name, git operation and exit code only (`logSafe`).

## Review round 6 fixes (2026-12-16)

Multi-review round 6 (`.multi-review/r6/`) found 13 problems, all in the index overlay and
pending-create code of rounds 4 and 5: a failed overlay rebuild that stopped the retries, a read
of the source first returning the old roam link, the overlay written into the full-text cache
under a commit without it, an offline edit of the new note read as a remote deletion, and a
second refresh failure still answering 404. Coordinator decision (technical): remove the overlay
and keep one invariant instead.

**Invariant:** the server's clone never serves or writes from a state that lacks a create it has
confirmed.

- On a confirmed create the clone is brought to the create's commit before the answer: a local
  fast-forward of the branch to a commit the server built itself (no network), tried up to three
  times (`NotesRepo.takeCreated`, `catchUpHeld`).
- If it still fails, the repo is marked catching up: `{ rev, paths }` in memory and in
  `.git/pocket-catch-up.json`. A save, create, sync and index refresh first retry the catch-up.
  While it fails, saves and creates answer 503 `busy` and syncs `not-synced`, with nothing
  written on top of the clone. Reads of the new note, of the rewritten source or of an unknown
  id retry it and otherwise answer 503 `catching-up`, never old text or a 404. A restart reads
  the marker and catches up before its sync. An unreadable marker is dropped, and the next sync
  brings the remote, create included.
- The index and the full-text cache are only ever built from the clone's real HEAD
  (`ServedIndex.rebuild(rev)`, no overlay). A failed rebuild marks the index stale; until a
  rebuild succeeds, a read of a missing note, or of one whose file differs between HEAD and the
  index's commit, retries the refresh and otherwise answers 503 `catching-up`.
- The create answer stays 201 (it is true). The client opens the note when its read succeeds; on
  503 `catching-up` it shows one sentence with Retry instead of an editor on stale or missing
  text (open item 28).
- Removed: `PendingCreate`, `ServedIndex.pending`, `overlaid`, `pendingMissing`, `revOf`,
  the overlay argument of `rebuild`, the `created` result's `parent` and `files`, and their tests
  (review Q and W). New tests ("review round 6" in `apps/api/test/create-api.test.ts`, and in
  `apps/web/test/create-flow.test.tsx`):
  - the fast-forward fails once, then succeeds;
  - it keeps failing: reads, saves, creates, syncs, `/api/index` and the search cache;
  - the catch-up succeeds on a later read, then an offline edit of the new note;
  - a restart with the marker, catching up even when the remote cannot be reached;
  - a restart while the catch-up still fails;
  - an unreadable marker;
  - one and repeated rebuild failures, with the source read first;
  - the client's sentence and Retry.
- Limits: the marker is cleared only by a fast-forward to its commit or by HEAD containing it. A
  clone that diverged from it in some other way (by hand) stays marked until fixed by hand. A
  checkout interrupted inside git could leave the work tree partly updated while HEAD has not
  moved. The next rebuild reads that work tree, so it is labeled HEAD and is exact only once the
  catch-up succeeds.
- **Superseded in round 7** (below): the catch-up state, the marker file and the catching-up
  answers are gone. The "real HEAD only" index rule and the stale-index guard stay.

## Review round 7 fixes (2026-12-16)

Multi-review round 7 (`.multi-review/r7/`, 21 findings) found every lens's four problems in the
round 6 catch-up: (1) the lag was cleared before the refreshed index was published, so a read in
between got pre-create data; (2) a marker that failed to write or load silently lost the guard
across a restart; (3) a fast-forward stopped at a held branch lock leaves the create's files
checked out while HEAD stays before it, and the index and search cache were then built from that
mixed tree (reproduced with real git); (4) a save to the confirmed new ID, or a create using it
as a roam source, answered 404 without retrying. Plus correctness-5 (two failed blob reads in the
stale-index check counted as unchanged) and test gaps. Decision (Mason, option B): remove the
catch-up state and stop and restart instead.

- **Stop.** On a confirmed create the clone still fast-forwards to it before the answer (local,
  up to three tries, `NotesRepo.takeCreated`). If that fails, the repo stops (`halted`): every
  git command and every queued task refuses with `RestartingError`, so no git or index work
  starts. The create answers 201 (the remote has it). Every other request, reads included, gets
  503 `{ error: 'restarting' }` (an `onRequest` hook). After the 201 is flushed, `onFatal`
  runs once: `main.ts` logs one line without paths or note text and exits 1.
- **Restart.** The container's restart policy (`--restart unless-stopped`, now in the README,
  the Dockerfile comment and task 14.1) starts the server again. The startup path, now one
  function `startup()` in `server.ts` shared by `main.ts`, review mode and the tests, runs
  ensureClone, then sync (pull, push anything unpushed), then the index. The pull fast-forwards
  to the create when nothing is unpushed (tested). A startup failure never exits: it serves
  with `/healthz` 503, so a broken remote cannot crash-loop the container. Only a stop at
  runtime exits.
- **Mixed work tree** (finding 3; the procedure is revised in round 8, below). `NotesRepo.settleWorktreeHeld` runs at startup (ensureClone),
  in every sync after the fetch, and before every index rebuild. The server never leaves changes
  behind on purpose, so any change `git status` reports (tracked, staged or untracked, not
  ignored) is from an interrupted git operation. It is resolved only when that is provably safe:
  every changed path's index entry and file are absent or are byte for byte (`hash-object
  --no-filters`) that path in HEAD or in `origin/<branch>`. Then the checkout is put back to
  HEAD with `read-tree --reset -u HEAD`, which moves no ref (it works with the branch lock still
  held), and the pull fast-forwards. Otherwise nothing is touched. The bytes are kept,
  `/healthz` answers 503 ("notes checkout has changes in no commit"), saves and creates answer
  503 `blocked`, syncs answer `not-synced`, and the work tree is never indexed as if it were
  HEAD (`refreshIndex` throws `WorktreeBlockedError` and builds nothing). No byte that is in no
  commit is ever discarded. One consequence: a save whose commit failed after its file was
  written (a full disk) now also blocks writes until fixed by hand, where it used to ride along.
- **Findings 1, 2 and 4** have no code left to fix: there is no lag flag, no marker and no
  catching-up state. A running server either has the create in HEAD and in the index before it
  answers, so a save to the new ID or a roam create from it works at once, or it is stopping.
- **correctness-5.** The stale-index check (`notServable`) stays. Now a failed blob read at
  either commit counts as changed (503 `stale`, refresh retried), never as unchanged.
- **Client.** After a 201, a 503 `restarting` or no answer at all (or a proxy's 5xx) while
  opening the new note shows "The note was created. The app is reconnecting to the server." with
  "Try again in a moment." and Retry, never an editor on stale or missing text (open item 28,
  reworded). A create answered 503 `restarting` or `blocked` reads as "nothing was created".
- **Review kit.** The API runs in-process in `npm run dev` / `npm run review` / `--lan`.
  Its `onFatal` does what a restart does: it closes that API and starts a new one on the same
  port, with a new NotesRepo, index and in-memory search store from the clone on disk, through
  `startup()`. The same temporary bare remote is the only remote.
- Removed: `CatchingUpError`, `CatchUp`, `catchingUp`, `catchUpHeld`, `catchUp`,
  `loadCatchUp`, `.git/pocket-catch-up.json`, `CATCHING_UP`, `NOTE_CATCHING_UP`,
  `WRITE_CATCHING_UP`, the client's two catching-up sentences, and their tests.
- Tests ("review round 7" in `apps/api/test/create-api.test.ts`, `apps/web/test/create-flow.test.tsx`
  and `apps/web/test/review-mode.test.ts`):
  - the fast-forward fails once, then succeeds: HEAD and the index are on the create before
    any read, the retry is counted before the answer, and the source then the new note read
    post-create;
  - it keeps failing: 201, `onFatal` once, every later request 503 `restarting` (health,
    index, both notes, search, sync, a save to the new ID, a roam create from it), no git
    command and no index or search rebuild after the stop, never the old roam link;
  - a restart against that clone through `startup()` serves the note and the rewritten source,
    then saves the new note and uses it as a roam source;
  - the branch-lock repro with real git (`refs/heads/main.lock` held during the fast-forward):
    while still locked, a restart with a cold disk-backed search cache puts the safe paths back
    to HEAD and indexes HEAD (search and cache at the parent, no new note), and a sync after
    unlocking takes the create. An extra edit in no commit is kept byte for byte, with the
    checked-out create; it is never indexed or searched; `/healthz` is 503; creates and saves are
    refused; the sync is not-synced;
  - a startup failure (not a clone; an unreachable remote) never exits;
  - correctness-5: both blob reads failing answer 503 `stale`, never a 404;
  - the review kit: a stopped API comes back on the same port and serves the new note;
  - the client: 503 `restarting` and a network error after a 201 show the sentence, and Retry
    opens the note in Edit.
- Round 1 to 5 guarantees are unchanged. The 6.5 byte-preservation test passes as before.

## Review round 8 fixes (2026-12-16)

Multi-review round 8 (`.multi-review/r8/`, 26 findings, all on the round 7 restart code) found
six problems. Stop and restart (option B) stays; each is fixed inside it.

- **AA. Served from HEAD, never the work tree** (correctness-4, spec-3, security-6). An ignored
  or untracked `.org` file (`.gitignore`, `.git/info/exclude`), or a work-tree edit that
  `git status` does not show (an eol attribute), entered the index and search under a HEAD
  that never had it. The index and the search store are now built from the files committed in
  HEAD: one `git ls-tree -r -z` and one `git cat-file --batch` (`NotesRepo.filesAt`,
  `readNotesAt`), in the indexer's walk order with the same hidden-directory and file-name rules
  (`walkOrder`). Note reads already came from the indexed commit. **Untracked and ignored
  `.org` files in the server's clone are not served.** Unpushed saves are commits, so HEAD
  holds them. The search cache stays keyed to the HEAD it was built from. Index build time on
  the largest fixture (`fixtures/edge-notes`, 30 nodes, Windows, median of 40 forced
  refreshes): reading and indexing 4 ms before (file reads), 72 ms after (`ls-tree` and
  `cat-file --batch`); the whole refreshIndex, including the work-tree check before it, 78 ms
  before, 250 ms after. Each git process costs about 50 ms on Windows: the refresh now runs five
  (HEAD, `ls-files`, `status`, `ls-tree`, `cat-file`) where it ran two.
- **AB. Recovery decides before it touches anything** (correctness-2/3, maintainability-1/2,
  spec-1/2, security-2/3/4). Round 7 aborted an interrupted rebase before any check, read a
  failed staged-blob lookup as "nothing staged", and deleted every untracked path the second
  `status` showed, including files a restored ignore rule had hidden before. Now
  `settleWorktreeHeld` (1) takes a checked inventory: the operation in progress, every index
  entry (`ls-files --stage -z`, unmerged ones included) and every changed or untracked path,
  with its staged blob and raw file hash; (2) acts only when every inventoried staged blob and
  file is absent or that path's bytes in HEAD or `origin/<branch>`, and only then aborts an
  interrupted rebase (what the abort leaves is checked again; a new path blocks); (3) checks
  each inventoried path again right before putting it back to HEAD (`restore --source=HEAD
  --staged --worktree`) or removing it (untracked); (4) requires a clean final inventory. A
  merge, cherry-pick or revert in progress, unmerged entries, a path that appears or changes
  meanwhile, or any git error blocks: every byte is kept, the log has no paths or note text,
  `/healthz` answers 503 and writes are refused.
- **AC. A disconnect cannot stop the restart** (correctness-1, maintainability-3, spec-7,
  security-1). A client that closed its connection during the push left a response that never
  emits `finish` or `close` again, so `onFatal` never ran and the server answered 503
  `restarting` forever. The once-only callback now runs at once when the response is already
  closed, destroyed or finished.
- **AD. Readiness and blocked answers** (correctness-5/6, spec-4/5). After a restart whose pull
  fails (a held branch lock, an unreachable remote), the clone may lack the confirmed create, yet
  `/healthz` answered 200. It now answers 503 ("not pulled since the server started") until a
  pull succeeds, and 503 ("index out of date") while the last refresh failed. While blocked, a
  save or a roam create answers 503 `blocked` with its message before any ID lookup, never 404.
- **AE. Review-kit restart confinement** (spec-6, security-5). The in-place restart in
  `npm run dev` re-runs the first start's confinement checks (origin is the temporary bare
  remote, no pushurl, no url rewrites, `protocol.allow` never) before any sync or push. A missing
  or changed clone or remote fails closed: the API stays down.
- **AF. Tests** (tests-1/2/4), below.
- Tests ("review round 8" in `apps/api/test/create-api.test.ts`, `apps/api/test/api.test.ts`,
  `apps/web/test/review-mode.test.ts` and `apps/web/test/create-client.test.ts`):
  - an excluded untracked note with an ID is never indexed, read or found; `walkOrder` over the
    fixture paths equals the directory walk;
  - a staged-only unique edit (the exact `:0:` blob and the file bytes survive startup and a
    refused sync); a failed `ls-files`; an interrupted rebase with a unique resolution (not
    aborted, kept); a file appearing after the first restore (kept, blocked); the recoverable
    tree alone (put back, pulled, healthy);
  - a real HTTP client socket aborted while the push is held: `onFatal` exactly once;
  - on a connected request the 201's `finish` comes before the single `onFatal` call;
  - a refresh and a sync queued behind the last merge attempt reject as restarting, with no
    rebuild, search write or git call after the stop;
  - `/healthz` 503 while the branch lock persists and 200 after it clears and a sync runs, on the
    restarted app; 503 with an unreachable remote; 503 while rebuilds fail; a blocked save and
    roam create answer 503 `blocked`;
  - the review kit: a pushurl to a second disposable bare repository, or a removed clone, keeps
    the restarted API down, with nothing pushed there;
  - the client: a POST 503 `restarting` and `blocked` read as refused; an unknown 503 stays
    uncertain.
- Fail-before against 6cb7cba (`.multi-review/r8/failbefore/`, git-ignored): 7 tests for AA to AD
  fail there; the AE tests fail with the check removed.
- Round 1 to 7 guarantees are unchanged. The 6.5 byte-preservation test passes as before.

## Review round 9 fixes (2026-12-16)

Multi-review round 9 (`.multi-review/r9/`, 26 findings in 8 clusters, Codex) on 6cb7cba..2c40820.

**Threat model (coordinator, round 9).** Nothing but the server writes to the server's private
clone while it runs. A person editing it by hand in the instant between the inventory and an
action is out of scope: the per-path rechecks stay, but no machinery is built against that race.
Recovery is not a place for cleverness: when in doubt, it blocks.

- **BA. A search cache from before the HEAD-only index** (correctness-4, maintainability-1,
  security-3, spec-1, tests-1). A schema-1 full-text cache built from the work tree at commit H
  was reused by the new build at the same H, so a draft's text could still be found.
  `FTS_SCHEMA` is now 2: such a cache is rebuilt once, then reused per HEAD as before.
- **BB. The server never aborts a git operation** (correctness-1/2, maintainability-2,
  security-2/4, spec-2/3, tests-4). Round 8 aborted an interrupted rebase once its inventory was
  clean, and a rebase directory hid a merge in progress. The abort path is gone. Each marker
  (`rebase-merge`, `rebase-apply`, `MERGE_HEAD`, `CHERRY_PICK_HEAD`, `REVERT_HEAD`,
  `sequencer`) is checked on its own, and so are unmerged index entries; any one blocks, keeping
  every byte, marker and stage. The log line (no paths), `/healthz`, the sync result and the
  blocked answer of a save or create say a git operation was interrupted and someone must finish
  or abort it by hand in the server's clone. (The `rebase --abort` inside a sync, right after
  the server's own rebase stops on a conflict, is the conflict handling of round 1, not recovery,
  and stays.)
- **Can the server's own sync leave a rebase behind?** Yes, rarely. The server runs `git
  rebase` only when the clone has unpushed commits (a save that could not push: offline or
  rejected), in a sync, save, create or push retry. If the process dies while that rebase runs
  (milliseconds for a few small commits), or between a rebase stopping on a conflict and the
  `rebase --abort` that follows it, `.git/rebase-merge` stays. `docker stop` once the server
  listens closes Fastify, which lets running requests finish first, so a sync request normally
  completes; during startup (before the signal handler exists), or after the 10 s grace
  (SIGKILL), or on power loss, git is killed mid-rebase. Most likely case: a NAS reboot or a
  container update just as the startup pull rebases saves made while offline. A fast-forward
  (`merge --ff-only`) cut short leaves no marker and is still put back automatically. Since round
  9 such a rebase blocks the server until a person aborts it (open item 29).
- **BC. A block holds for the process** (correctness-3, spec-4). After one failed `ls-files`
  blocked startup, startup's pull ran recovery again and could act. Now, once recovery blocks,
  later automatic passes (startup's pull and refresh, refreshes after reads and writes) return
  blocked without looking; a blocked sync does not even fetch. Only an explicit `POST /api/sync`,
  or a restart, tries again.
- **BD. Readiness** (correctness-6/7, maintainability-3, spec-6/7). `/healthz` turned 200 as
  soon as a recovery pull succeeded, before the refresh of the pulled commit (the old index at
  the old HEAD), and a read-only fetch counted as a pull even when the remote had commits HEAD
  lacks. Now the refresh that completes after a pull sets the ready flag
  (`ServedIndex.pulledAndIndexed`), never the pull; `/healthz` also requires the index's commit
  to equal the current HEAD; in read-only mode a fetch counts only when `origin/<branch>` is an
  ancestor of HEAD. Read as: a pull has succeeded since the start (as in round 8), not that the
  latest one did: a later failed fetch keeps 200 and reports the error in the body, as before.
- **BE. Review-kit confinement** (correctness-5, security-1, spec-5). The check read one
  `remote.origin.url` with `--get` (the last value), while git fetches from the first and
  pushes to every one. It now reads origin's effective urls with `git remote get-url --all` and
  `--push --all` (after any rewrite, from any config scope) and requires exactly one of each,
  both the temporary bare remote, besides the round 8 checks (no pushurl, no local `url.*`
  rewrite, `protocol.allow` never), at the first start and before every restart.
- **BF. Command-line length** (maintainability-4). Recovery passed every changed path to one
  `ls-tree`; 600 long paths pass the Windows limit (32,767 characters) and spawn fails on every
  retry. It now reads each revision's whole tree once (`treeOf`, shared with `filesAt`) and
  filters in memory.
- **BG. Tests** (tests-2, tests-3), below.
- Tests ("review round 9" in `apps/api/test/fts-store.test.ts`, `apps/api/test/api.test.ts`,
  `apps/api/test/create-api.test.ts` and `apps/web/test/review-mode.test.ts`):
  - a schema-1 cache holding a draft's words at the current HEAD: rebuilt, the draft's hits gone,
    the committed hits kept, and reused afterwards;
  - restart with `MERGE_HEAD` and a clean tree; with conflict stages whose file bytes equal HEAD
    and no marker; with a rebase directory and `MERGE_HEAD` together: each blocks as
    interrupted, through startup and an explicit sync, with the markers, `ls-files --stage`,
    status, HEAD and file bytes unchanged;
  - a one-shot `ls-files` failure: blocked through startup, index, note, search and health reads,
    refreshes and an automatic sync, with the checkout and HEAD unchanged; then an explicit
    `POST /api/sync` recovers;
  - the refresh after a recovery pull held at `cat-file`: `/healthz` 503 until it publishes, then
    200 at the pulled commit; read-only with a local commit and remote commits HEAD lacks: 503;
    read-only with only a local commit on top: 200 (control);
  - restart with another url first and the fixture url last: the API stays down; the first start
    refuses a second url;
  - 600 paths over 32,767 characters: no git command line over 200 characters, one tree read per
    revision;
  - before the refresh, a tracked note edited (same ID, new title and words) and an ordinary
    untracked note: the committed title, text and search hits are served, neither draft's words;
  - a work-only and a stage-only change to a second recoverable path made after the first
    restore: blocked, its exact bytes and blob kept, no second restore.
- Fail-before against 2c40820 (`.multi-review/r9/failbefore/`, git-ignored, with a README): the
  BA to BF tests fail there (BB's `MERGE_HEAD`-only and stages-only cases already blocked, and
  fail only on the new reason and message); BG's tests pass there and fail under mutations
  (work-tree bytes in `readNotesAt`; the per-path recheck removed).
- Unchanged in this round, awaiting Mason: whether a blocked server should serve HEAD read-only
  (it still serves no index while blocked).
- Round 1 to 8 guarantees are unchanged. The 6.5 byte-preservation test passes as before.

## Review round 10 fixes (2026-12-16)

Multi-review round 10 (`.multi-review/r10/`, 11 findings in 5 clusters, all medium or low,
Codex) on 2c40820..af262f6.

- **CA. Read-only divergence after a ready start** (correctness-1, maintainability-1,
  security-2, spec-1). A read-only clone ready at startup stayed at 200 after a later
  successful fetch showed remote commits HEAD lacks. Now that fetch sets the pull flag false
  (`ancestry` absent; unknown leaves it), and every refresh sets `pulledAndIndexed` from it, so
  `/healthz` is 503 until an integration and a refresh. A failed fetch alone leaves readiness as
  it was.
- **CB. Exact url match in review-kit confinement** (correctness-3, security-1, spec-2). Empty
  lines were dropped from `git remote get-url` output, so a url ending in LF (another directory
  on POSIX) read as the fixture's. Now exactly one git terminator per record is stripped and any
  remaining CR or LF, a blank record or an extra record is refused before comparing.
- **CC. A separate git directory** (correctness-2). Markers were looked for under `.git` only;
  with `.git` a file they were missed. Recovery now asks `git rev-parse --absolute-git-dir`, once
  per process
  (checked; an error blocks). `sequencer` was already in the list.
- **CD. HEAD read once** (maintainability-2). Settling read HEAD's tree twice; it now reads it
  once and passes it to the commit check.
- **CE. Tests** (tests-1, tests-2), below.
- Tests ("review round 10" in `apps/api/test/create-api.test.ts` and
  `apps/web/test/review-mode.test.ts`):
  - read-only control: ready, still ready after an offline sync, then a desktop commit and a
    sync: 503;
  - restart with origin's url set to the fixture path plus LF: the API stays down;
  - a clone with a separate git directory and a rebase stopped with a clean tree: blocked as
    interrupted, nothing changed; `rev-parse --absolute-git-dir` failing: blocked;
  - settling a recoverable tree: one `ls-tree` per ref;
  - restart with exactly one of each marker (`rebase-merge`, `rebase-apply`, `MERGE_HEAD`,
    `CHERRY_PICK_HEAD`, `REVERT_HEAD`, `sequencer`), a clean tree and no unmerged entry, and with
    only unmerged entries: each blocks, unchanged after startup and an explicit sync;
  - health between `repo.sync()` and `refreshIndex()`: after an offline startup and an unchanged
    remote, and after a healthy startup and an advancing remote: 503 before the refresh, 200
    after, the index never stale.
- Fail-before against af262f6 (`.multi-review/r10/failbefore/`, git-ignored): the CA to CD
  tests fail there; CE's tests pass there and fail under mutations (markers removed from the
  list; each readiness guard removed on its own).
- Round 1 to 9 guarantees are unchanged. The 6.5 byte-preservation test passes as before.

## Review round 11 fixes (2026-12-16)

Multi-review round 11 (`.multi-review/r11/`, 7 findings in 5 clusters, none high, maintainability
clean, Codex) on af262f6..6b91bd6.

- **DA. Checked count for read-only** (spec-1). `unpushedCount()` reads a git error as zero, so
  a failed count sent a read-only clone with a local commit through the rebase. The read-only
  decision now uses a checked `rev-list --count`; an error stops the sync (`unknown`) before
  any rebase, and readiness is left as it was.
- **DB. Generated fixture url spelling** (security-1, tests-2). Confinement resolved the url
  lexically before the real path, so `<root>/link/../notes.git` passed while POSIX follows the
  link first. Each effective url must now be the generated absolute bare path (on Windows also
  with `/` separators), never relative and with no `..` component, and then resolve to the bare
  remote.
- **DC. Divergence generation** (correctness-2, tests-1). A sync after a divergence could make
  the clone pulled again while the last refresh still predated the divergence. The repo counts
  proven divergences; a refresh records the count, and `/healthz` needs it current.
- **DD. Git directory as bytes** (correctness-1). `rev-parse --absolute-git-dir` is read from
  its raw bytes; a path that does not round-trip as UTF-8 throws, so it blocks.
- **DE. Marker contents in the snapshot** (tests-3). The operation snapshot holds each file
  inside a marker directory (relative name and bytes) and is compared right after restart and
  again after an explicit sync.
- Tests ("review round 11" in `apps/api/test/create-api.test.ts` and
  `apps/web/test/review-mode.test.ts`): read-only local-ahead with a one-shot count failure (HEAD
  unchanged, no rebase, merge or push); divergence by a direct sync, then the remote rewound to
  the common parent and a sync: 503 until a refresh, 200 after; a non-UTF-8 git directory path:
  blocked; restarts with the fixture url plus CR and with a directory link (a junction on
  Windows) followed by `..` to a bare copy: the API stays down.
- Fail-before against 6b91bd6 (`.multi-review/r11/failbefore/`, git-ignored): the DA, DB (link),
  DC and DD tests fail there; the CR plant and DE pass there (DE fails under a mutant that
  deletes `rebase-merge/git-rebase-todo` at startup).
- Round 1 to 10 guarantees are unchanged. The 6.5 byte-preservation test passes as before.

## OPEN ITEMS (product questions, not decided; also in the review doc, questions 65 to 93)

1. **Clock and zone for `#+created`:** the device's local wall clock at the moment of Create, sent
   by the client; the server does not convert. (A device in another zone writes its local time.)
2. **Title rule:** trimmed only; refused when empty, containing a line break, tab or other control
   character, with no letter or digit (empty slug: `🌱`, `???`), over 200 characters, or giving a
   file name over 255 UTF-8 bytes. Inner spaces and every other character kept as typed.
3. **Bytes the spec does not pin:** one blank line between the header and the body; `#+source:`
   with no trailing space; the MOC body `* Notes` ends with one newline; Note, Literature and
   Person end with the blank line after the header (`\n\n`) and no body.
4. **Folder for Note:** `permanent/` (proposal question 1 still asks).
5. **Journal shortcut** on the New tab is a disabled stub with the sentence "Adding a topic to
   today's journal arrives in a later build." (batch 9).
6. **Back after create:** from the New tab, the title step is replaced by the new note, so Back
   goes to the template cards; from the missing-link sheet and the picker, Back goes to the source
   note (the picker case stays in the source note's editor, with the link inserted).
7. **MOC suffix:** ` (MOC)` is recognised only when typed exactly at the end (case-sensitive); `(moc)`
   is kept as typed and the suffix added (`x (moc) (MOC)`, file `maps/x_moc.org`). Spaces typed
   before a recognised suffix go (`x  (MOC)` → `x (MOC)`).
8. **Only the tapped roam link is rewritten.** Emacs' `org-roam-link-replace-all` (on save, when
   enabled) would rewrite every `roam:` link to that title. Description = the link's description,
   or its path when it has none (as `org-roam-link-replace-at-point`).
9. **Same commit, all or nothing:** the rewrite goes in the create commit; overlap with a remote
   change or an ambiguous link refuses the whole create (nothing written), rather than creating the
   note and leaving the link. This holds when the change arrives between the pull and the push too:
   the create runs again and refuses (review A), and when every push is rejected nothing is created
   (item 23).
10. **Unreachable remote creates nothing** (502, "Could not reach the notes repository. Nothing was
    created."), unlike saves, which commit locally. Since round 2 this covers a failed push too;
    since round 3 only after the remote was checked and does not have the create (item 25).
11. **Duplicate check ignores case** (`Compost Basics` vs `compost_basics.org`), because a
    case-insensitive file system cannot hold both; the slug itself is lowercase, so this only
    matters for files written by hand.
12. **Picker duplicate:** "Open “X”" opens the existing note (the editor saves on leaving) rather
    than linking it into the note being edited.
13. **Wording:** "“X” already has this file name (path). Nothing was created." with "Open “X”";
    title problems ("Type a title.", "The title must be on one line.", "The title cannot hold tabs
    or control characters.", "The title needs a letter or digit to make a file name.", "The title
    is too long (at most 200 characters)."); "Could not reach the notes repository. Nothing was
    created."; "The note with this link changed elsewhere. Nothing was created. Open it again and
    retry."; "Could not create the note. Nothing was created."; "This note is still saving. Try
    again in a moment."
14. **Parent MOC on create** ("Create a person under a MOC") deferred to 12.3; no test yet.
15. **Commit message** for a missing-link create: `#pocket: UPDATE <new>.org, <source>.org - <time>`
    (one commit, both names), not `#pocket: CREATE`.
16. **Preview ID** shows `(new ID on create)` in the drawer, padded as the real one.
17. **Cards disabled offline** too (the spec names only Create); "Creating notes needs a connection"
    beneath.
18. **A roam link whose raw text also appears outside a link in the same block** (in code or
    verbatim) is refused rather than guessed.
19. **Writes disabled:** the create buttons are enabled and a tap is refused with the server's
    message, as saves are; no up-front disabled state.
20. **Card names and order.** The New tab shows Note, Literature, Map of content, Person (in that
    order, with their folders); the spec lists "Note (permanent), Person, MOC and Literature". The
    labels and order come from the `TEMPLATES` table (`label`, table order) in
    `packages/org/src/templates.ts`; the missing-link sheet says "Create as Note (permanent)".
    Not changed in review (finding spec-3).
21. **An opening editor keeps the status it finds.** An editor with nothing of its own pending
    writes no status on opening (round 3: not only Not synced and Conflict but also a queued count
    and another writer's Saving stay); it stays until a save or sync reports otherwise. Before, opening any note in Edit showed Saved even with an unpushed commit.
    Test: "Not synced from an earlier save stays when another note opens in Edit" in
    `apps/web/src/editor/EditorScreen.test.tsx`.
22. **Conflicts pulled by a create** (recorded for earlier unpushed saves) show the status
    Conflict after the create, whether it wrote anything or not; saves parse the same field but do
    not show it yet (batch 10).
23. **Under heavy contention a create fails rather than queues** (for Mason). A create is never
    left unpushed: when every push is rejected (the remote kept changing: the first push and three
    retries, each re-running the whole create), nothing is created, the clone is left on the latest
    remote and the user sees "The notes repository kept changing while creating. Nothing was
    created. Try again." (503). A save in the same situation commits locally and shows Not synced.
24. **Status after a successful create** refines the spec's "Saving then Saved": the create shows
    Saving, then Saved only if Saved was showing before; a Conflict, Not synced or queued count
    showing before (or an editor's own Saving) comes back after the create, since it is still
    true and more urgent, and the new note's editor opening does not cover it (round 3, item 21).
25. **A create whose outcome cannot be confirmed** (for Mason). Since round 4 the rule is: the
    app says "Nothing was created" only when that is proven (a failure before anything was sent,
    or a refusal git reports for the branch). Any other push failure (a time limit, a lost
    connection, an unexpected exit, git failing to run, a push URL or key problem that git does not
    report as a refusal) is checked on the remote: if the remote has the note, it counts as
    created; otherwise, or if the check fails, the answer is 504 and the user sees "Could not
    confirm whether the note was created. If it was, it appears after the next sync." A negative
    check is not proof (the remote may still be taking the push). The client also shows this
    sentence for any answer it cannot read as created or as a no-write answer (a body cut off, a
    proxy's 5xx). The note may or may not exist; the app never keeps the create locally. Not
    covered: a request whose answer never reaches the browser at all still reads as offline
    ("Creating notes needs a connection"), as before.
27. **A file name the repository ignores** (`.gitignore`) is refused: "The notes repository ignores
    this file name (<path>). Nothing was created." (409).
28. **A note created just before the server restarts** (round 7; replaces round 6's catching-up
    sentences). The create answers created. If the server's copy of the notes cannot take the new
    commit (rare: a local file lock), the server restarts itself. Meanwhile, opening the new note
    shows "The note was created. The app is reconnecting to the server." with "Try again in a
    moment." and Retry; the editor never opens on old or missing text. Anything else sent during
    the restart is refused ("The server is restarting. Try again in a moment."; a create says
    "Nothing was created").
29. ~~**An interrupted sync needs a manual abort on the NAS**~~ **Closed in batch 10** (Q93,
    `review-decisions-8.md`): the sync rebuilds beside the branch, so a kill never leaves a rebase
    and there is no manual step; a foreign operation still blocks. Was (round 9, for Mason): If the server
    is killed while it rebases unpushed saves onto the remote (rare: a reboot, power loss or a
    container stop just then), it keeps the clone as it is and refuses saves, creates and syncs
    ("A git operation in the notes checkout on the server was interrupted. ... Someone must finish
    or abort it by hand in the server's clone."), `/healthz` 503. To fix it (the default data
    directory; the container name as deployed):
    `docker exec <container> git -C /data/notes status` (says which operation), then
    `docker exec <container> git -C /data/notes rebase --abort` (for a merge, cherry-pick or
    revert: `merge --abort`, `cherry-pick --abort`, `revert --abort`), then
    `docker restart <container>`. The abort puts back the branch with the unpushed saves; the
    restarted server's pull rebases and pushes them again. The server never runs the abort
    itself.
26. **One create at a time** across the app. While a create runs (also from a dismissed sheet), any
    other create is refused before sending with "Another note is still being created. Nothing was
    sent. Try again when it is done."; the buttons themselves are not disabled.

## Decision log

| Date | Who | Verdict | Notes |
| --- | --- | --- | --- |
| 2026-12-15 | Implementer | Proceed | No blocking product question; conservative readings above, recorded as open items. The 8.1 human check (goldens vs Emacs capture templates) is a stop for Mason before merge. |
| 2026-12-16 | Coordinator | Decided (technical) | Review round 2, cluster H: a create is never left unpushed; every push rejected drops the create and answers busy (consistent with open item 10). Recorded as open item 23 for Mason. |
| 2026-12-16 | Coordinator | Decided (technical) | Review round 9: threat model (only the server writes to its clone while it runs; a hand edit between inventory and action is out of scope); the server never finishes or aborts a git operation, any marker or unmerged entry blocks; a block holds for the process until `POST /api/sync` or a restart; ready only after a refresh following a pull indexes HEAD (read-only divergent is not ready); FTS schema 2; the review kit requires one effective fetch and push url. Open item 29 for Mason. Serving HEAD read-only while blocked is unchanged pending Mason. |
| 2026-12-16 | Coordinator | Decided (technical) | Review round 8, inside option B: serve the index and search from HEAD only (untracked and ignored `.org` files in the server's clone are not served); startup recovery inventories and checks everything before acting, rechecks each path, and blocks on anything new or any git error; a disconnect cannot stop the restart; `/healthz` 503 until a pull and refresh succeed; blocked answers before ID lookups; the review kit's restart re-checks confinement. |
| 2026-12-16 | Mason | Decided (option B) | Review round 7: remove the round 6 catch-up state; a confirmed create the clone cannot fast-forward to answers 201 and the server exits after it (restart policy required); a startup failure never exits; a work tree with changes is put back to HEAD only when every changed byte is in a commit, else kept, not indexed, writes refused. Client sentence: open item 28 (reworded) for Mason. |
| 2026-12-16 | Coordinator | Decided (technical) | Review round 6: remove the index overlay; the clone takes a confirmed create before the answer or is marked catching up (memory and disk), and nothing is written or served without it meanwhile; the index is built from the real HEAD only. Client sentence recorded as open item 28 for Mason. |
| 2026-12-16 | Coordinator | Decided (technical) | Review round 5: only `[rejected]` / `[remote rejected]` with a reason on the branch's line is a refusal; the "not sent" answer covers preparation only; a confirmed create stays served until the index contains it; name-only error logs. |
| 2026-12-16 | Coordinator | Decided (technical) | Review round 4: one principle for a create's outcome: "nothing written" only when proven (pre-send failure or a porcelain `!` refusal); otherwise created if verified present, else uncertain (open item 25 widened). |
| 2026-12-16 | Coordinator | Decided (technical) | Review round 3: the create commit stays off the branch until the push is confirmed (K); a lost push answer is checked, and an unverifiable one answers "not sure" (L, open item 25 for Mason); creates are serialized at shell scope (M, open item 26). |
