# Decision: move-note

Classification: `user-facing` (new API behavior and, in build 2, UI). Card t_41271d9f. Tier T1 repo; the PR is stacked on `delete-note` (#92).

## Context

Mason asked to move a note to another folder from the PWA without losing content, metadata or identity. Fixed by the card: identity = `:ID:`; git rename through `apps/api/src/git`; existing write guards; edge-case answers; endpoint `POST /api/notes/:id/move`; UI in the "…" menu behind the design gate.

## Verdicts

- **dev (author)**: `proceed` for build 1 (API + OpenSpec change). Build 2 (UI) waits for the design gate.
- **Independent proposal review**: recorded below under "Review" (a separate subagent, same proposal revision).

## Decisions

1. Rename of the same blob, one `#pocket: MOVE` commit, through `commitBeside`. (design 1, 2)
2. Folders are never created; missing folder is 404. A folder "exists" when HEAD's tree has an entry under it. (design 3)
3. Conflict state: **reject** with 409 `conflicted` (conflict records are keyed by path). Recorded here as the card required. (design 7)
4. Pending offline saves: drafts and the save map are keyed by note id and survive; the merge base would break, so `baseTextAt` makes pre-move saves merge into the moved file; the offline queue only carries journal entries keyed by day id, not note paths. The UI also disables Move while a draft is unsynced. (design 8)
5. `baseRev` is optional; a stale one still moves the current file because a rename loses no bytes; a file gone from its indexed path is 409 `changed`. (design 6)
6. Derived type follows the top-level folder: allowed and surfaced (response `type {from,to}`, picker warning), tags are not rewritten. This is the one place "metadata" can differ after a move; file bytes never do. (design 10)
7. Root note and heading nodes are not movable. Online only. File name never changes. (design 9, 12)
8. Stacked on #92 because both change `createCommit`'s file list and the note routes; merge bottom-up. Version: `0.6.0` (minor over #92's `0.5.0`).

## Acceptance criteria

- AC1: A moved note is in the new folder and absent from the old; its file bytes, `:ID:` and node metadata (title, aliases, tags) are identical; exactly one pushed `#pocket: MOVE` commit that git sees as a 100% rename.
- AC2: Links by ID still resolve after the move (links and backlinks of the moved note unchanged).
- AC3: Unknown note 404; heading node 400; root note 400.
- AC4: Destination folder missing (or a file path) is 404 `folder-not-found`; no folder or file is created.
- AC5: Destination equal to the current folder is 200 `unchanged` with no commit.
- AC6: A name collision in the destination (also differing in capitals) is 409 `exists`; neither file changes.
- AC7: Folders outside the notes root, with traversal, absolute, backslash, NUL, empty segments, `.git` or hidden segments, or a malformed body are 400; nothing is written.
- AC8: Guards: writes disabled 403; blocked checkout 503; remote unreachable 502 with nothing written; a stale `baseRev` moves the current file with its unseen edits; a malformed or unknown `baseRev` is 400; a file gone from its indexed path is 409 `changed`.
- AC9: A note with an open conflict record, or an unpushed save that just conflicted, is 409 `conflicted`; the record is untouched.
- AC10: A save made before the move merges into the moved file (no conflict, no old-path file); an overlapping later edit conflicts at the new path with the right base. Emacs conformance still passes.
- AC11: `GET /api/folders` lists nested folders with parents, sorted, without hidden ones.
- AC12: Non-UTF-8-safe: CRLF files move byte for byte (blob identical).
- AC13: The derived type follows the new top-level folder and the answer reports `type {from,to}`.
- AC14: the "…" menu has Move to… (not for the root note), a sheet with the folder picker (variant B), success toast with Undo for 4 s, collision/folder-gone/other error states, disabled offline, with an unsynced draft and while in conflict.
- AC16: The picker lists the notes root as "Notes root", disables the current folder, filters by search, wraps long names, and warns before a move that changes the note's type (still allowed).
- AC15: `npm run lint`, `typecheck`, `test`, `conformance`, `hygiene` pass; root version bumped; docs and `openspec/specs` updated.

## Test plan

| AC | Verification |
| --- | --- |
| AC1 | `apps/api/test/move-api.test.ts` › "renames the file into the folder in one pushed #pocket: MOVE commit; bytes, :ID: and metadata identical; index follows" (R100 diff-tree, blob id equal, text equal, node equal but file/type, work tree clean, Emacs pull sees it) |
| AC2 | `move-api.test.ts` › "links by ID keep working: the backlinks and links of a linked note are the same after the move" |
| AC3 | `move-api.test.ts` › "404 for an unknown note; 400 for a heading node and for the root note" |
| AC4 | `move-api.test.ts` › "404 when the destination folder does not exist: never created, nothing written" |
| AC5 | `move-api.test.ts` › "already in the destination folder: 200 unchanged, no commit, no network" |
| AC6 | `move-api.test.ts` › "409 exists when the folder has a note file of that name (also in other capitals): never overwritten" |
| AC7 | `move-api.test.ts` › "400 for a folder outside the notes root, a traversal, an absolute or hidden path, .git: nothing written" |
| AC8 | `move-api.test.ts` › "403 when writes are disabled", "503 when the checkout is blocked", "502 when the remote cannot be reached", "a stale baseRev still moves the current file", "409 changed when the file is no longer at its indexed path", and the bad-`baseRev` rows of AC7's test |
| AC9 | `move-api.test.ts` › "409 conflicted when a conflict record names the note" and "...an unpushed local save of the note conflicted upstream" |
| AC10 | `move-api.test.ts` › "saves made before a move" (both tests); `npm run conformance` (CI job) |
| AC11 | `move-api.test.ts` › "GET /api/folders lists every folder with files..." |
| AC12 | `move-api.test.ts` › "keeps non-UTF-8 bytes and CRLF exactly" |
| AC13 | `move-api.test.ts` first test (`type` before/after, response) |
| AC14 | `apps/web/src/move/useMoveNote.test.tsx` › "the menu item (AC14)" (enabled, offline, draft, conflict reasons, hidden for the root note / no API), "moving" (request body, sheet closes, reload, Undo at 3999/4000 ms, Undo back to the original folder or "Notes root", Moving… and double press, "unchanged"), "refusals keep the sheet open" (exists, folder gone, conflicted, changed, busy, unreachable, uncertain, offline, throwing API, failed Undo), "one write at a time"; `apps/web/src/read/NoteScreen.move.test.tsx` (menu order, move reads the note again, offline reasons); `apps/web/src/move/folders.test.ts` (`readMoveResponse` mapping); QA pass walking every state (QA agent, expected per the approved mockup) |
| AC16 | `useMoveNote.test.tsx` › "the folder picker (variant B)" (rows, current disabled, deep long name with its path as title, selection only selects, search, "Notes root" move, type warning with and without a file tag, folder-list error with Retry); `folders.test.ts` (type prediction equals `classifyNoteType`) |
| AC15 | Local run recorded in the PR body; CI jobs lint, typecheck, unit, conformance, build |

## Review

Multi Review (subagent lenses, pinned to the head SHA, over this card's own diff against its base `t_0ced9a9e/delete-note-api`). Round 1 at `a44f871` covered the web half (correctness+adversarial, test quality with mutants, a11y/UX, conventions+security). Fixed in the next commit, each with a test:

- BLOCKING: `readMoveResponse` read a 500 `not-created` (nothing written) as "uncertain"; now `refused`, as for link and create. Test: `folders.test.ts` › "a refusal that wrote nothing".
- BLOCKING: the move's `isSaving` guard ran after the status was claimed and left the claim open; it now runs before, and a refusal shows in the sheet. Test: "while a save of the note is out".
- BLOCKING: the draft/conflict/cache/saving wait logic in `NoteScreen` was untested (mutant survived); extracted as `moveWaitReason` (unit-tested) and covered by four `NoteScreen.move.test.tsx` cases; the same mutant now fails 4 tests.
- BLOCKING (a11y): folder rows ran their words together for screen readers ("q4archive/2026"); real spaces added, tests assert the accessible names.
- NON-BLOCKING, done: Cancel is disabled while a move is out.

Round 2 at `ec68f1f`: API half (correctness, adversarial, security), delta re-review of the web fixes and the lazy chunk (clean), and an independent QA pass against the real API and app (`npm run dev`, 390 and 1280 px, light and dark). Findings and fixes:

- BLOCKING (API): the folder-exists check ran `git ls-tree ... <folder>/` without `--`, so a folder named like an option (`-archive`) answered 404 although `GET /api/folders` listed it. Fixed; regression test "a folder whose name starts with "-"" fails without the fix.
- BLOCKING (QA, harness): the review/dev proxy (`apps/web/scripts/api-proxy.ts`) never forwarded `POST /api/notes/<id>/move`, so no move could be done from the app in review mode and every click showed the generic refusal. Added `isMoveUrl` to the allow-list; `apps/web/test/api-proxy-move.test.ts`.
- QA D1 (move not disabled with an unsynced draft): not reproduced as a defect. Leaving Edit saves the text, and the section pencils (which wait on the same conditions) were enabled too; the disabled states are covered by `NoteScreen.move.test.tsx` with real kept drafts. Re-checked live in the QA re-run (below).
- NON-BLOCKING, done: tests for a destination the repository ignores (409 `ignored`) and for a note moved twice with a save from before both moves.
- NON-BLOCKING, accepted: Undo does nothing if the screen's file note is briefly unresolved right after a heading-node move (the index refetch has not landed yet; pre-existing pattern of `linkFile`); the server still answers `PathError` with the folder message for repository-integrity errors (shared by every write route).
- NON-BLOCKING, accepted: the menu's single note joins the reasons of every disabled item (existing C28 behaviour; Link to MOC and Move are rarely disabled for different reasons). `isRoot` is unknown until the index loads; the server refuses the root note with 400.
- NIT: left-truncation of the parent path was checked in a real browser by the reviewer (nearest parent stays visible); jsdom cannot assert it.

## Design gate (2026-12-21)

Mockups on card t_41271d9f (copies in `docs/design/move-note/`). Mason: "Agree with your recommendation; B" (comment on the card), which was "approve B with the defaults": warn and allow a type-changing move; show the notes root as "Notes root"; Undo toast 4 s; the current folder shown disabled. Variant B = searchable list, folder name large, parent path below.

Choices made while building, inside that approval (no new question):

- The type warning is predicted client-side with `classifyNoteType` (file tag first, then top-level folder) so it never disagrees with the index; the server's `type {from,to}` stays the authority and is parsed but the toast does not repeat it.
- "Unsynced draft" disables the item when the screen already knows of a kept draft, a kept section text or a save in flight (the same conditions that disable the section pencils); "conflict" when the kept draft belongs to a conflict. Anything the client cannot see (a conflict record made elsewhere) is refused by the server with 409 `conflicted`, shown in the sheet.
- Undo names its destination (the folder the note came from) and sends no `baseRev`, because the screen's revision predates the move; the server moves the current file either way (design 6).
- The search field exists from the first paint, so the sheet's opening focus lands on it while the list loads (found by a test).
- Version stays `0.6.0` (stack: `0.5.0` from delete-note, plus this feature's minor); build 1 already bumped it.

## Disposition

`proceed` for build 1 and, after the design gate, build 2 (UI). Merge: bottom-up behind delete-note (#92), see PR.
