# Review decisions for batches 9, 10 and 12 (questions 95 to 162), and the rest of section 7

Status: decided by Mason on **2026-12-17**. Built in the branch `masonfox/decisions-9-12` from
freshly fetched `origin/main` **adb574d77ec9fee0878157a44c065e57dada5f0e** (batch 10 merge).
Classification: **server** (commit subjects, the link route) and **spec** (moc-linking,
sync-and-conflict, design D5). No screen changed: the link repair answers with the toast every
link already shows.

The questions are section 7 of `docs/review-batches-4-6.md` (numbers unchanged); each now has its
decision under it, marked `_Decided (Mason, 2026-12-17):_`.

## Decisions

Keep = current behaviour stays, no code change. Change now = built in this branch. Accepted as
built = Mason accepts the behaviour the question describes. Open = waiting on Mason.

| #   | Question                                              | Decision                                                                                          |
| --- | ----------------------------------------------------- | ------------------------------------------------------------------------------------------------- |
| 68  | Folder for Note                                       | **Decided**: `permanent/` confirmed                                                              |
| 87  | A create fails rather than queues                     | Keep (confirmed with Q156: the same rule)                                                         |
| 113 | Commit message for a new journal day                  | **Change now**: `CREATE` for a commit that creates a file (below)                                 |
| 126 | Resolutions are all or nothing                        | Keep (the same rule as Q156)                                                                      |
| 149 | Wording of a conflict whose note was deleted          | Accepted as built                                                                                 |
| 155 | Already linked, but the MOC does not list the note    | **Change now**: the missing entry is added (below)                                                |
| 156 | Link push rejected                                    | Keep the refusal; spec scenario updated (below)                                                   |

Accepted as built (Mason: "every other open question in section 7 is accepted as built"), by
batch:

- Batch 9 (journal and Today): 95, 97, 98, 99, 100, 101, 102, 103, 104, 105, 106, 107, 109, 110,
  111, 112, 115, 116, 120, 121, 122. (96, 108, 114, 117, 118 and 119 were decided on 2026-12-16.)
- Batch 10 (sync status, conflict view, error states): 123, 124, 125, 127 to 148, and 149.
- Batch 12 (link to MOC): 150, 151, 152, 153, 154, 157, 158, 159, 160, 161, 162.
- Batches 4 to 8: nothing else was open. Questions 92 and 93 were already settled (the batch 8
  decisions, built in batch 10: the restart wording and the sync rebuild that removed the manual
  abort); both already read as decided.

Still open: **Q16** (Full text on the Mac mini, a hand check), **Q67** (the template goldens
against Mason's Emacs capture templates, task 8.1), and **task 12.3's comparison** with Mason's
Emacs link-to-MOC command (Q150 is accepted as built; the byte-for-byte comparison stays a hand
check). The batch 14 items D1 to D3 are unchanged. Batch 11's questions (163 and up) are not
covered.

## What was built

### Q113: `CREATE` commits

- A commit that creates a file uses the verb `CREATE`:
  `#pocket: CREATE <file name[, file name]> - <YYYY-MM-DD HH:MM AM/PM>`. Edits keep `UPDATE`. A
  commit that creates one file and edits others (a new note with a parent MOC, a new note from a
  missing link that also rewrites the source) is `CREATE`, naming its files as before (the new
  file first).
- Decided in one place from what the commit really does: `NotesRepo.verbFor(parent, paths)` in
  `apps/api/src/git/repo.ts` answers `CREATE` when any written path is absent in the commit's
  parent tree. Every commit Pocket builds goes through it (`messageFor`): commits built beside the
  branch (creates, journal writes, links, undos, resolutions and both Restore mine routes), saves
  (`writeAndCommit`), and the one commit a sync rebuilds on top of the remote. A replayed commit
  keeps its own message. No route passes a verb.
- So the cases are: a new journal day (its first topic), a create from the New tab, a create from
  a missing link, a create under a parent MOC, Restore mine of a deleted note (the record route
  `/api/conflicts/:id/restore` and the recordless `/api/restore`). A topic added to a day Emacs
  created meanwhile is `UPDATE`, because the file exists in the commit's parent.
- `commitMessage` (`apps/api/src/git/message.ts`) takes the verb as an argument (default
  `UPDATE`); the format is otherwise unchanged.
- **Batch 11 is unaffected**: its idempotent replay looks for the queue id in the commit body
  (`Pocket-Queue-Id:` trailer), never in the subject, so the subject's verb is free to change. A
  unit test checks the trailer stays in the body under `CREATE`.
- Spec: sync-and-conflict "Commit identity and message" now names both verbs, with a new scenario
  "Message format for a created file"; "Message format" (an edit, `UPDATE`) is unchanged.
  Design D5 says the same.

### Q155: a missing MOC entry is repaired

- Linking a note whose `#+parent` is already this MOC, but which the MOC does not list, adds the
  missing entry to the MOC and leaves the note unchanged: a one-file `UPDATE` commit. When both
  sides are in place it is still refused with "This note is already linked to “X”.".
- The rule is one pure function, `linkPlan` in `packages/org/src/moc-link.ts`, used by the server
  route and the golden steps. It reuses batch 12's placement (`targetHeading`, `addMocEntry`), so
  the entry goes where any link puts it.
- Everything else is batch 12's link machinery, unchanged: built beside the branch, moved only on a
  confirmed push, the overlap guard on the read text, both identities re-checked on the pulled
  text, the same refusals. The commit still carries `Pocket-Action: link` and both
  `Pocket-Link-*` paths, so **Undo** checks both participants and restores only the changed path
  (the MOC): it removes only the added entry, and is refused if the note changed since.
- The app needed no change: the repair is reached with "Choose a different MOC" (picking the
  same MOC) or "Add a note to this map", and answers with the usual toast "Linked to X" with Undo.
- Spec: moc-linking "Entry in the MOC" gets the scenarios "Missing entry repaired" and "Both sides
  already in place".
- Golden: a new step in `packages/org/test/moc-link-cases.ts` (Sauce Shelf, whose parent is already
  the root but which the root does not list); `fixtures/moc-link/notes/maps/sample_root.org` gains
  the entry under `* Maps of Content`. The conformance step "link-to-MOC goldens" indexes it.

### Q156, Q126, Q87: all or nothing

- No code change. A link, a resolution or a create that cannot be pushed writes nothing, leaves
  nothing unpushed, and the user can try again ("… Nothing was linked. Try again.").
- Spec: moc-linking "Push rejected" now says so (nothing is written, both files stay as they were,
  the refusal is shown and the user can try again). sync-and-conflict "Push failure state" gets
  the scenario "Creates, links and resolutions are all or nothing" (only an edit's save is kept
  locally as Not synced). note-creation has no scenario that says otherwise.

## Tests

| Decision | Tests |
| --- | --- |
| Q113 | `apps/api/test/git-repo.test.ts` › "spec: Message format: CREATE for a commit that creates a file (Q113)…" (also: the queue id stays in the body) and "matches the spec example" (`UPDATE`); `apps/api/test/create-api.test.ts` › "note/literature/moc/person: writes … one #pocket: CREATE commit… (Q113)" (4), "spec: Create from a missing link: … one CREATE commit (Q113)"; `apps/api/test/journal-api.test.ts` › "spec: New journal file text (one #pocket: CREATE commit…, Q113)", "Emacs created the day meanwhile…: … an UPDATE (Q113)"; `apps/api/test/link-api.test.ts` › "spec: Create a person under a MOC: … one CREATE commit (Q113)"; `apps/api/test/sync-batch10.test.ts` › "Restore mine: one #pocket: CREATE commit (Q113)…" and "round 3, NA: Restore mine by path … one #pocket: CREATE commit (Q113)…"; `apps/web/test/create-flow.test.tsx` (missing-link create subject); `apps/web/test/review-mode.test.ts` › "create (batch 8) … CREATE commit (Q113)", "journal (batch 9): a new day … CREATE commit (Q113)". Edits staying `UPDATE`: `api.test.ts` (save subject), `link-api.test.ts` › "spec: Multi-file commit (sync-and-conflict)…", the repair test below, `sync-batch10.test.ts` (rebuilt save), `review-mode.test.ts` (save). |
| Q155 | `packages/org/test/moc-link.test.ts` › "spec: Missing entry repaired: …", "both sides in place: already-linked", "a note with another parent (or none) is linked as linkTexts links it", the golden steps ("each step changes exactly the files it names", "the steps over before/ give notes/ byte for byte"); `apps/api/test/link-api.test.ts` › "spec: Missing entry repaired: … a one-file UPDATE commit adds the entry, the note unchanged" (then re-linking is refused), "Undo of a repair removes only the added entry…", "Undo of a repair is refused when the note changed since…", "already linked to that MOC, and the MOC lists the note: 409 saying so (Q155)"; `apps/web/test/byte-preservation.test.ts` › "moc-link ($variant): … (a repair only the MOC, Q155) …" (as stored, CRLF and mixed). |
| Q156 | `apps/api/test/link-api.test.ts` › "spec: Push rejected" (renamed: every push rejected, nothing written anywhere, 503 busy). |
| Q87, Q126 | Unchanged tests: `create-api.test.ts` › "every push rejected: a create is never left unpushed (review H)"; the batch 10 resolution tests. |
