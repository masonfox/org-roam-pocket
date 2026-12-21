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
- AC14 (build 2, after the gate): the "…" menu has Move to…, a sheet with folder picker, success toast with Undo, collision/error states, disabled offline and with an unsynced draft.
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
| AC14 | Web build 2: component tests for menu, sheet, errors, offline; screenshots; QA pass walking every state (manual, QA agent, expected per the approved mockup) |
| AC15 | Local run recorded in the PR body; CI jobs lint, typecheck, unit, conformance, build |

## Review

Pending: independent proposal review of this revision (see PR).

## Disposition

`proceed` (build 1). Build 2 gated on `DECISION:` for the mockup.
