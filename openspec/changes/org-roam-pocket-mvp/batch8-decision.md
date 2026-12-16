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
is section 4d of `docs/review-batches-4-6.md`, questions 65 to 92.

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
  confirmed push, the answer is still created (since round 6 the clone is brought to it before
  the answer, or marked catching up: see "Review round 6 fixes"). Tests: a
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

Every exit of a create and its answer (as corrected in rounds 5 and 6, below):

| Exit | Answer |
| --- | --- |
| Invalid kind, title or time; bad or unknown base commit | 400, nothing written |
| Writes disabled | 403, nothing written |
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
| Created, but that fast-forward keeps failing | 201 `created`; the repo is marked catching up (in memory and `.git/pocket-catch-up.json`) |
| While marked: a save or a create | 503 `busy` ("still catching up … Nothing was saved or created"), nothing written; a save's draft is kept (Not synced) |
| While marked: a sync | `not-synced` (502 from `/api/sync`), nothing changed |
| While marked: GET of the new note, the rewritten source or an unknown id | the catch-up is retried; then 200 from HEAD, else 503 `catching-up` (client: open item 28) |
| While marked: the index refresh and `/api/index` | the catch-up is retried; the index is built from the real HEAD only |
| Restart with the marker | the catch-up runs before the startup sync; still failing, the marker stays |
| Index refresh fails after any answer | the answer stands (logged by name); the index is marked stale; GET of a missing note, or of one changed since the index's commit, retries the refresh, else 503 `catching-up` |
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
  (Replaced in round 6 by the catch-up below.)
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

## OPEN ITEMS (product questions, not decided; also in the review doc, questions 65 to 92)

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
28. **A note created while the server cannot catch up** (round 6). The create answers created.
    Until the server's clone has the new commit, opening the new note shows "The note was created.
    It opens here once the server has caught up." with "Try again in a moment." and Retry. Opening
    the note whose link was rewritten shows "This note changed just now. It opens here once the
    server has caught up." Saves and creates meanwhile are refused: "The server is still catching
    up with a note just created. Nothing was saved or created. Try again." (a save's draft is
    kept, Not synced). The editor never opens on old or missing text.
26. **One create at a time** across the app. While a create runs (also from a dismissed sheet), any
    other create is refused before sending with "Another note is still being created. Nothing was
    sent. Try again when it is done."; the buttons themselves are not disabled.

## Decision log

| Date | Who | Verdict | Notes |
| --- | --- | --- | --- |
| 2026-12-15 | Implementer | Proceed | No blocking product question; conservative readings above, recorded as open items. The 8.1 human check (goldens vs Emacs capture templates) is a stop for Mason before merge. |
| 2026-12-16 | Coordinator | Decided (technical) | Review round 2, cluster H: a create is never left unpushed; every push rejected drops the create and answers busy (consistent with open item 10). Recorded as open item 23 for Mason. |
| 2026-12-16 | Coordinator | Decided (technical) | Review round 6: remove the index overlay; the clone takes a confirmed create before the answer or is marked catching up (memory and disk), and nothing is written or served without it meanwhile; the index is built from the real HEAD only. Client sentence recorded as open item 28 for Mason. |
| 2026-12-16 | Coordinator | Decided (technical) | Review round 5: only `[rejected]` / `[remote rejected]` with a reason on the branch's line is a refusal; the "not sent" answer covers preparation only; a confirmed create stays served until the index contains it; name-only error logs. |
| 2026-12-16 | Coordinator | Decided (technical) | Review round 4: one principle for a create's outcome: "nothing written" only when proven (pre-send failure or a porcelain `!` refusal); otherwise created if verified present, else uncertain (open item 25 widened). |
| 2026-12-16 | Coordinator | Decided (technical) | Review round 3: the create commit stays off the branch until the push is confirmed (K); a lost push answer is checked, and an unverifiable one answers "not sure" (L, open item 25 for Mason); creates are serialized at shell scope (M, open item 26). |
