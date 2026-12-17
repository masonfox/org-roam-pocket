# Review decisions for batch 8 (questions 65 to 94)

Status: decided by Mason on **2026-12-16** ("Agreed, go with your recommendations", covering the
coordinator's recommendation list). Built in the batch 10 branch `masonfox/batch10-sync-conflict`
from freshly fetched `origin/main` **b185119e62902e86abe9d87bbcea69ea7f7096b5** (batch 9 merge),
because the changes are error states. Classification: **user-facing** (error and restart wording,
a banner) and **server** (read-only while blocked, the sync rebuild).

The questions are section 7 of `docs/review-batches-4-6.md` ("From batch 8", numbers unchanged);
each now has its decision under it. Question 94 is new: the blocked-server question, which had no
number in batch 8 (the batch 9 list reserved it).

## Decisions

Keep = current behaviour stays, no code change. Change now = built in batch 10. Later = recorded
for the batch named, no code here. Open = waiting on Mason.

| #   | Question                                        | Decision                                                                                                             |
| --- | ----------------------------------------------- | -------------------------------------------------------------------------------------------------------------------- |
| 65  | Clock and zone for `#+created`                  | Keep                                                                                                                 |
| 66  | Title rule                                      | Keep                                                                                                                 |
| 67  | Bytes the spec does not pin (the goldens)       | **Open**: Mason compares the four goldens with his Emacs capture templates byte for byte (task 8.1)                   |
| 68  | Folder for Note (`permanent/`)                  | **Open**                                                                                                             |
| 69  | Journal shortcut stub                           | Keep (moot: batch 9 wired it)                                                                                        |
| 70  | Back after create                               | Keep                                                                                                                 |
| 71  | MOC suffix                                      | Keep                                                                                                                 |
| 72  | Only the tapped roam link is rewritten          | Keep (tapped link only)                                                                                              |
| 73  | All or nothing                                  | Keep                                                                                                                 |
| 74  | Remote unreachable: nothing created             | Keep                                                                                                                 |
| 75  | Duplicate check ignores case                    | Keep                                                                                                                 |
| 76  | Duplicate from the picker                       | **Decided, built in batch 12** (merged as 13aea13): the link picker's sheet offers "Link to “X”", which inserts `[[id:<id>][X]]` for the existing note and stays in the editor (Find and the New tab still offer "Open “X”") |
| 77  | Wording (create)                                | Keep                                                                                                                 |
| 78  | Parent MOC on create waits for 12.3             | Keep                                                                                                                 |
| 79  | Commit message for a missing-link create        | Keep (`UPDATE`, one commit)                                                                                          |
| 80  | Preview ID text                                 | Keep                                                                                                                 |
| 81  | Cards disabled offline                          | Keep                                                                                                                 |
| 82  | Ambiguous roam link refused                     | Keep                                                                                                                 |
| 83  | Writes disabled: buttons look enabled           | Keep                                                                                                                 |
| 84  | Card names and order                            | Keep (Note, Literature, Map of content, Person)                                                                      |
| 85  | Opening a note keeps Not synced / Conflict      | Keep                                                                                                                 |
| 86  | Conflicts found by a create's pull              | Keep                                                                                                                 |
| 87  | A create fails rather than queues               | Keep                                                                                                                 |
| 88  | Status after creating                           | Keep                                                                                                                 |
| 89  | A create the app cannot confirm                 | Keep                                                                                                                 |
| 90  | One create at a time                            | Keep                                                                                                                 |
| 91  | A file name the repository ignores              | Keep                                                                                                                 |
| 92  | A note created just before the server restarts  | **Change now**: new wording (below)                                                                                  |
| 93  | An interrupted sync needs a manual abort        | **Change now**: the sync rebuilds beside the branch; the manual abort is gone (below)                                |
| 94  | Blocked server                                  | **Change now**: notes served read-only from HEAD, writes refused, a banner (below)                                   |

## What was built

### Q92: restart wording

- Opening a note just created, while the server cannot serve it yet: **"Note created.
  Reconnecting to the server…"** with Retry, and no detail line (replaces "The note was created.
  The app is reconnecting to the server." with "Try again in a moment.").
- Any other note read while the server restarts: **"The server is restarting. Try again in a
  moment."** with Retry, no detail line. A refused create adds "Nothing was created." (unchanged:
  `RESTARTING_CREATE` in `apps/web/src/api/client.ts`).
- Code: `NOTE_CREATED_RECONNECTING` and `SERVER_RESTARTING` in `apps/web/src/read/NoteScreen.tsx`.
- Tests: `apps/web/test/create-flow.test.tsx`, "Q92: a note read while the server restarts" and
  the two "(review round 7)" cases (no detail line).

### Q93: the sync rebuilds beside the branch

- `NotesRepo.rebaseOntoRemote` no longer runs `git rebase`. Unpushed commits are replayed one by
  one onto the remote commit with `git merge-tree --write-tree --merge-base=<parent>` and
  `git commit-tree` (each keeps its message, author and date). Where replay cannot apply
  cleanly, the old per-file three-way merge builds one commit in a temporary index instead
  (conflicting files go to the conflict store and keep their remote text, as before). Neither path
  touches the branch, the index or the worktree.
- Only when the new commit exists does the branch move: `refs/pocket/replay` is set to it, the
  worktree is switched with `git read-tree -m -u`, then `update-ref` moves the branch from the
  old commit to the new one, then the replay ref is deleted. The push follows.
- A kill at any step leaves no rebase or other operation in progress. Startup's settle step also
  accepts worktree bytes found at `refs/pocket/replay`, so a kill between the worktree switch and
  the ref update ends clean; the restarted server sends the saves again.
- Kept: "never auto-abort an operation it didn't start" (a foreign rebase, merge or cherry-pick
  still blocks with the interrupted message), and round 3 HA's refusal of a note that is not
  UTF-8 on both sides.
- Batch 8 open item 29 (manual abort) is closed: there is no manual step.
- Kill points tested (the brief names "after rebuild, after push, before ref update"; this design
  pushes after the ref update, so the three points are where a kill can fall): after the rebuild
  (commit made, nothing moved), after the worktree switch (before the ref update), after the ref
  update (before the push). Each ends with a fresh startup: no rebase state, no replay ref,
  nothing unpushed, both texts on the remote, exactly one `#pocket:` commit.
- Tests: `apps/api/test/sync-batch10.test.ts`, describe "Q93: unpushed saves are rebuilt beside
  the branch, never with git rebase".

### Q94: blocked server serves notes read-only

- While the notes checkout is blocked (changes in no commit, or a git operation interrupted),
  the server builds its index, search and note reads from HEAD. Saves, creates, journal writes and
  conflict resolutions stay refused (503 `blocked` with the blocked message). `/healthz` stays 503.
- The app shows a banner above every screen: **"The server needs attention, so saving is paused.
  You can still read your notes."** (from `GET /api/sync`'s `blocked`).
- Tests: `apps/api/test/sync-batch10.test.ts`, "Q94: a blocked server serves its notes read-only
  from HEAD"; `apps/api/test/create-api.test.ts` (index built at
  HEAD while blocked); `apps/web/test/sync-flow.test.tsx`, "blocked (Q94)".
