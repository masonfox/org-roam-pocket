# Batch 10 decision record: sync status, conflict view, error states (tasks 10.1 to 10.4)

Status: implemented, 2026-12-16. Branch `masonfox/batch10-sync-conflict` from freshly fetched
`origin/main` **b185119e62902e86abe9d87bbcea69ea7f7096b5** (batch 9, journal and Today, #14).
Classification: **user-facing** (the status everywhere, the conflict view, Not synced, More, the
blocked banner) and **server** (resolve, sync details, read-only while blocked, the sync rebuild).

Folded in: Mason's batch 8 decisions (`review-decisions-8.md`: Q92 wording, Q93 sync beside the
branch, Q94 blocked read-only; Q76 goes to batch 12; Q67 and Q68 stay open).

Sources read: `tasks.md` section 10, `specs/sync-and-conflict`, the status parts of
`specs/app-shell`, `design.md` D6 (conflict view) and D14 (routes, Query refetch hooks, writes
invalidate), `batch6-decision.md` (save flow, drafts, C07), `batch8-decision.md` (create machinery,
rounds 7 to 9, open item 29), `batch9-decision.md` (`commitBeside`), `b8-decisions.md`,
`c03-flake.md`, the worker rules, and the code: `apps/api/src/{server,git/repo,git/conflicts}.ts`,
`apps/web/src/{shell,sync,editor,journal,read,api}/*`, the review kit scripts.

## Plan per task

### 10.1 One status (`apps/web/src/sync/model.ts`, `useSync.ts`, `StatusIndicator.tsx`)

- One pure function, `deriveStatus`, from everything pending: the writers' own report (the
  existing status owner: save flow, create, journal, conflict view), the server's unpushed count
  and open conflicts (`GET /api/sync`, `GET /api/conflicts`), this device's drafts kept as a
  conflict or with a save owed, and the queued count (always 0: `QueuedReporter` is the typed hook
  for batch 11). Priority: Conflict > Saving > Not synced > N queued > Saved.
- The indicator stays the shell's (header below 1024 px, sidebar above), which every writing
  screen has; Saved is the dot only; plain saves never toast.
- `StatusAnnouncer`: a polite `role=status` region and a separate assertive live region; Conflict
  and Not synced are said assertively, once per entry into that state; the other changes politely.

### 10.2 Conflict view (`ConflictScreen.tsx`, `MergeEditor.tsx`, `conflict-text.ts`, `POST /api/notes/:id/resolve`)

- Routes `#/conflict/<id>` (a server record id, or `note:<noteId>` for a conflict found on this
  device) as a detail screen; opened from the status, from "Open the conflict" in the editor and
  in Today's section editor.
- Changed section (each changed place with two shared lines around it) and Whole file, side by
  side from 1024 px. Labels from the other commit's subject tag: `#desktop:` → "Emacs · desktop",
  any other tag → "Emacs · <tag>", none → "Elsewhere", `#pocket:` → "Pocket"; "pushed 9:41".
- Keep mine and Merge by hand go through a new route, `POST /api/notes/:id/resolve`, built on
  batch 9's `commitBeside` (temporary index, push by sha, the branch fast-forwarded only after a
  confirmed push): a normal `#pocket:` commit, fast-forward only, all or nothing. If the file at
  the latest remote is not the text the user chose against (any newer change), or a pull found a
  new conflict on it, the server stores a new conflict record (mine = the chosen text) and answers
  409: the app shows Conflict again, never merges. Text holding a marker line is refused (400)
  before any git runs.
- Keep other side commits nothing. **Where Undo's bytes live:** the device draft itself, set
  aside in its own storage slot keyed by the conflict for the 4-second toast (round 2, MA; round 1, JG: a reload
  inside the window shows the conflict again); when the toast ends the draft is deleted, only if
  it is still exactly the one shown (round 1, JA), and Undo shows it again, never writing over a
  newer draft. For a server conflict the record's `mine` file also keeps the bytes until the toast
  ends, when the record is discarded (`POST /api/conflicts/:id/discard`, a write like any other:
  refused while blocked or with writes disabled, round 1 JE).
- Merge by hand: the editor's own CodeMirror setup on the text with marker lines in the file's line
  break; Done disabled while any marker line remains (lazy chunk).

### 10.3 Not synced, error toast, periodic pull (`NotSyncedScreen.tsx`, `useSync.ts`, `GET/POST /api/sync`)

- `GET /api/sync`: last pull, last push, heads, unpushed commits with their files, last error
  (cause and `CAUSE_MESSAGES` text), writes, blocked, conflict count. Never key material or paths.
- `#/not-synced`: one sentence (blocked, writes disabled, last error, or not reached), the files
  not pushed, drafts kept only on this device with Open, Retry now.
- Pull as a Query: `POST /api/sync {push:false}` with `refetchInterval` 60 s (not in the
  background), `refetchOnWindowFocus: 'always'`, mount; disabled while Saving. It never pushes, so
  unpushed saves survive a reload as Not synced with no silent retry; Retry, Sync now and the
  next save push. A pull keeps the last push error while saves wait.
- Error toast "Couldn't push to the repo." with Retry on a save answered 202 and on a Sync now or
  Retry that leaves saves unpushed.
- Read mode follows a pull: the open note refetches once when the branch head moves.

### 10.4 More (`MoreScreen.tsx`)

- Rows: Status, Last pull, Last push, Branch head, Remote head, Not pushed, Queued, Last error;
  "Writes disabled: <reason>" from the server's `writes.message`; Sync now with its result.

### Folded in: Q92, Q93, Q94

See `review-decisions-8.md`. Q93: `rebaseOntoRemote` replays each unpushed commit with
`merge-tree --write-tree --merge-base` and `commit-tree` (falling back to the per-file merge in a
temporary index), then moves the branch: `refs/pocket/replay`, `read-tree -m -u`, `update-ref`
(old → new), delete the replay ref, then push. No `git rebase` remains. Settle accepts bytes at the
replay ref. Q94: the index, search and note reads come from HEAD while blocked; writes refused.

## Acceptance criteria

1. The status is exactly one of Saved, Saving, N queued, Conflict, Not synced everywhere; Saved
   is the dot only; plain saves do not toast. (10.1)
2. Changes are announced politely; Conflict and Not synced assertively, once. (10.1)
3. Conflict view: both modes; Keep mine, Keep other side with Undo, Merge by hand with the marker
   guard (client and server). (10.2)
4. Side labels: `#desktop:`, an unknown tag, no tag. (10.2)
5. Every resolution is a `#pocket:` commit through the fast-forward-only write path; an overtaken
   resolution is Conflict again. (10.2)
6. Undo of Keep other side returns the exact bytes of mine. (10.2)
7. Byte preservation for Keep mine, Keep other side, Undo and Merge by hand, as stored, CRLF and
   mixed. (10.2)
8. Not synced detail with the cause and Retry; unpushed saves survive reload with no silent
   retry; error toast with Retry; pull on open, foreground and every 60 s while visible, never
   while a write is out. Failing remote: rejected, unreachable, read-only. (10.3)
9. More: sync details, Sync now, "Writes disabled: …" from the server. (10.4)
10. Q92 wording; Q93 no rebase left by a kill at any step, no save lost; Q94 read-only while
    blocked, every write route refused, `/healthz` 503.
11. Review kit: Conflict and Not synced on demand against its temp remote only; allow-list
    extended narrowly; `review-mode.test.ts` updated.

## Test plan (all named tests exist and pass)

- 10.1: `apps/web/src/sync/model.test.ts`; `StatusIndicator.test.tsx` ("StatusAnnouncer (task
  10.1: Conflict and Not synced are assertive, once)", "spec: Saved is quiet…");
  `useSync.test.tsx` ("spec: Plain saves do not toast", pull tests, Not synced after reload).
- 10.2: `conflict-text.test.ts` ("spec: Emacs commit…", "spec: Unknown tag…", "spec: No tag…",
  diff and marker tests); `sync-screens.test.tsx` ("spec: Keep mine…", "spec: Keep the other
  side…", "spec: Merge by hand…", overtaken, failed resolution); `apps/api/test/sync-batch10.test.ts`
  "conflict resolution routes (task 10.2)"; `apps/web/test/byte-preservation.test.ts` "byte
  preservation through conflict resolution (batch 10)" (3 variants); `apps/web/test/sync-flow.test.tsx`
  "conflict view (task 10.2)"; `NoteScreen.edit.test.tsx` (Open the conflict in tab order).
- 10.3: `sync-batch10.test.ts` "a failing local bare remote (task 10.3)" (rejected, unreachable,
  read-only) and "sync details and the periodic pull"; `useSync.test.tsx` (pull on open, 60 s,
  foreground, not in the background, never while a write is out, Sync now and the toast report);
  `sync-screens.test.tsx` "spec: Error state on a screen…"; `sync-flow.test.tsx` "spec: Emacs edit
  appears…" and "spec: Error toast with retry…".
- 10.4: `sync-screens.test.tsx` "More: sync details (task 10.4)" and "spec: Key file too open…".
- Routes: `src/router.test.tsx` (path table and "batch 10: #/conflict/<id> and #/not-synced open
  on reload, on a hash change and on Back").
- Q92: `create-flow.test.tsx` "Q92: a note read while the server restarts" and the round 7 cases.
- Q93: `sync-batch10.test.ts` "Q93: unpushed saves are rebuilt beside the branch, never with git
  rebase" (replay, already on top, kill tests ×3, manual-abort case gone).
- Q94: `sync-batch10.test.ts` "Q94: a blocked server serves its notes read-only from HEAD";
  `create-api.test.ts` (index at HEAD while blocked); `sync-flow.test.tsx` "blocked (Q94)".
- Review kit: `review-mode.test.ts` "batch 10: Sync, a kit-made conflict resolved by Keep mine,
  and Not synced on demand…" and the extended reject list; `api-proxy.test.ts` (default proxy
  refuses the three new writes).
- Spec scenarios of sync-and-conflict from earlier batches (Remote moved, Push is rejected,
  Message format, Multi-file commit, Disjoint changes merge, Overlapping changes, Container
  restart, Two quick saves) stay covered by `apps/api/test/{git-repo,git-merge,api}.test.ts` under
  their batch 5 and 6 names.
- No test waits a fixed time on real git: app-level tests await `fx.settled()`; the hook tests use
  fake interval timers on a stub API.

## What was built, and deviations

- Server: `apps/api/src/git/repo.ts` (replay, `moveBranch`, `REPLAY_REF`, `resolve`, `sync({push})`,
  `unpushedCommits`, `remoteHead`, `lastChange`, `ConflictSink.list/get/remove`, last error kept
  through a pull), `apps/api/src/server.ts` (routes `GET/POST /api/sync`, `GET /api/conflicts`,
  `GET /api/conflicts/:id`, `POST /api/conflicts/:id/discard`, `GET /api/notes/:id/last-change`,
  `POST /api/notes/:id/resolve`; index from HEAD while blocked).
- Web: `sync/{model,useSync,conflict-text,ConflictScreen,MergeEditor,NotSyncedScreen}`, the
  announcer, `shell/AppFrame` (status from `useSync`, toast, banner, detail routes), router and
  `nav.ts` routes, More, Q92 wording, "Open the conflict" in the editor and Today.
- `createApp(api, clock, live)`: live sync only in `main.tsx`, so earlier tests make no new
  requests.
- Review kit: proxy allows exactly `POST /api/sync`, `POST /api/notes/<id>/resolve`,
  `POST /api/conflicts/<id>/discard` (JSON); `/__kit` page with Make a conflict, Refuse pushes,
  Accept pushes (temp remote only).
- Screenshots: `docs/screenshots/batch10/` (66, harness captures) via
  `apps/web/scripts/screenshots-sync.ts`, added to `npm run screenshots`.
- **Deviation (kill points):** the brief says "after rebuild, after push, before ref update". The
  branch moves before the push here (a push by sha before the move would leave the remote ahead of
  a branch that never moved on a kill, which settle handles but is a second recovery path), so the
  tested points are after the rebuild, after the worktree switch (before the ref update) and after
  the ref update (before the push).
- **Deviation (resolution failures):** a resolution that cannot be pushed leaves nothing
  committed ("Nothing was saved; both versions are kept."), rather than Not synced.
- **Deviation (N queued in screenshots):** captured from the story page, since nothing produces it
  until batch 11.
- Bundle: main chunk 225.71 kB → 250.92 kB (gzip 83.36 kB); `MergeEditor` is a 1.56 kB lazy chunk.

## Review round 1 fixes (2026-12-17)

One commit per item, each with a regression test (`#pocket: fix(review): … (batch 10 round 1, <item>)`).

- **JA** Keep other side, Undo and resolutions touch only the exact stored draft the view showed
  (`drafts.ts`: `isStoredDraft`, `deleteDraftIf`, `replaceDraftIf`, `restoreDraftIfAbsent`).
- **JB** Replay checks every path both sides changed against `merge-file --object-id` (no
  attributes, no decoding); a `merge=union` (or any driver) can no longer join overlapping hunks:
  the file-level path decides and overlap is a Conflict. `mergeText` (the save and fallback
  merge) already ran `merge-file` on temporary files, outside the repository's attributes.
- **JC** A conflict whose note the other side deleted opens by record id and stored path: Restore
  mine (`POST /api/conflicts/:id/restore`, the resolve write path, rechecks the path is absent and
  writable) and Accept deletion (discard after a confirmation). Wording: open item 149.
- **JD** A 202's commit is recorded (`draft.committed`); a sync reporting no unpushed commit makes
  every save flow at that commit with nothing typed since Saved, and drops stored drafts that only
  waited for it.
- **JE** Discard is a write: refused while blocked (503) or with writes disabled (403), and names
  its record by path and revision; resolve and discard verify the record (path, revision at or
  after its own) before removing exactly that record.
- **JF** An overtaken resolution retires the record it replaced once the replacement is stored, and
  refreshes the index after its pull.
- **JG** Keep other side keeps the draft in storage, hidden from the page, until the Undo window
  ends; a reload inside it shows the conflict again (the earlier known debt is gone).
- **JH** Resolutions and Sync now join the shared in-flight write state (`pending-saves`), released
  in `finally`; the periodic pull waits for it.
- **JI** A file-level rebuild killed after its capture and repeated at startup reuses its identical
  capture (`FileConflictStore.capture`): one actionable conflict.
- **JJ** The blocked read-only test queries search (committed hit, no dirty hit).
- **JK** The conflict diff's table is capped (`MAX_DIFF_CELLS`); above it one changed middle block.
- **Not changed (HA reading):** the brief's "a divergent note that isn't UTF-8 is never replayed"
  means "never decoded and replayed as text". A clean replay of a divergent non-UTF-8 note is git's
  own byte-level merge, which keeps the bytes exactly; round 3 HA refuses only the path that decodes
  text, and HA's third test ("without another conflict too") asserts the clean byte-level case.

## Review round 2 fixes (2026-12-17)

- **MA** Keep other side moves the shown draft to `orp-kept:<noteId>:<conflictId>` (not the note's
  draft slot) until the Undo window ends: typing in the note meanwhile cannot replace it; a reload
  offers it again through its conflict; Undo moves it back only when the note's slot is free,
  otherwise both stay. Test: sync-flow "round 2, MA".
- **MB** A replacement record stores the ids it replaces; `GET /api/conflicts/:id` for a replaced
  id answers the successor. The view moves a device draft with the same text to it, and keeps a
  different one as the device's own (`local:`) conflict. Tests: sync-batch10 and sync-screens
  "round 2, MB".
- **MC** `GET /api/conflicts/:id` checks the stored path at current HEAD; a record whose note is
  gone there is a deletion conflict against the current revision (`deleted: true`), with
  Restore mine and Accept deletion. Test: sync-batch10 "round 2, MC".
- **MD** A confirmed push reads the note for a 202 draft whose follow-up read failed; when it is
  that commit with exactly the text sent, nothing more is owed (Saved). Newer typing or a conflict
  stays. Tests: save-controller and useSync "round 2, MD".
- **ME** Restore mine is bound to the stored revision; the queued write checks on every attempt
  that the path is absent at the commit's parent (else Conflict, nothing overwritten). Test:
  sync-batch10 "round 2, ME".

## Review round 3 fix (final, 2026-12-17)

- **NA** A device draft whose note is deleted at HEAD is never stranded. One path covers every such
  draft (`deviceConflict` in `ConflictScreen.tsx`): when the note's id is not served (getNote 404)
  the view asks `GET /api/deletion?path=` for the draft's path; absent at HEAD, it shows the
  deletion view for that draft's version with no record. **Restore mine** posts `POST /api/restore`
  (path, text, the deletion revision shown): the server refuses a revision where the path exists
  (400) and writes through the same queued `resolve(..., { restore: true })` as ME, so absence is
  checked on every attempt and a note there now is Conflict (captured as a record; the draft moves
  to it). **Accept deletion** asks first, then deletes only the draft shown, exactly as stored
  (`deleteDraftIf`, the HB guard); nothing is written. A record route whose record and successor are
  both gone (404) falls back to the device draft that names it, so it works after the successor
  was closed elsewhere. MB is unchanged: a different text still becomes the device's `local:`
  conflict, which now opens through this path once the successor is closed. Once the draft is
  restored or discarded the status moves to the next conflict. The review proxy forwards exactly
  `POST /api/restore`. Tests: sync-flow "round 3, NA" (the reviewers' sequence with Restore mine
  and with Accept deletion, the successor closed elsewhere, a plain device draft deleted in Emacs),
  sync-batch10 "round 3, NA" (deletion lookup, exact bytes on restore, Conflict when the note is
  back, refusal of a revision holding the path, blocked refusal), review-mode and api-proxy.

## Known debt (out of scope by the threat model)

- The `/__kit` controls have no CSRF guard; they act on the kit's temporary remote only.
- A device draft whose note id is gone but whose path still exists at HEAD (the id changed in
  Emacs) still shows "This conflict is no longer open"; the note cannot be read by path. Rare, and
  the draft stays in storage (round 3, NA).

## OPEN ITEMS (product questions, not decided; also in the review doc, questions 123 to 149)

123. Status priority Conflict > Saving > Not synced > N queued > Saved.
124. A pull never pushes; startup still does.
125. Keep the other side during the Undo window and reloads: the draft is set aside in its own
     storage slot, so a reload inside the 4 seconds shows the conflict again (round 1, JG; round 2, MA); after
     the toast it is deleted only if still exactly the one shown, and the server record discarded.
126. Resolutions all or nothing (no Not synced).
127. Overtaken resolutions are Conflict again even for disjoint changes.
128. `#pocket:` labelled "Pocket".
129. Pushed time 24-hour, with the date on another day.
130. Merge by hand adds a line break after a last line without one.
131. Marker line definition (7 characters, then space, tab or end).
132. Two lines of context in Changed section.
133. Only the shell's indicator.
134. When the error toast shows (202, Sync now/Retry leaving saves unpushed; not offline saves).
135. Retry closes the toast at once.
136. Device-only drafts listed with Open, never resent by themselves.
137. The Not synced sentence order.
138. The last error kept through pulls.
139. More's rows (Remote head added, Queued 0, device date format).
140. Writes disabled shows the server's sentence.
141. The blocked banner on every screen; status Not synced while blocked.
142. Read mode follows a pull; Edit left to the save flow.
143. Where Undo's bytes live: the device draft in storage (hidden during the toast), plus the
     server record's `mine` for a server conflict until the toast ends; Undo never writes over a
     newer draft.
144. `/__kit` over `--lan`.
145. The editor stays read-only after a conflict, with "Open the conflict".
146. Kill points order (Q93).
147. Bundle size.
148. `#/conflict/note:<id>` for conflicts found on this device.
149. A conflict whose note the other side deleted (review round 1, JC): the wording "This note
     was deleted in <other side> while you were editing", **Restore mine** and **Accept
     deletion** (confirmed with "Your version will be discarded and the note stays deleted.",
     **Discard mine** / **Cancel**), Home afterwards.

Still open from batch 8: Q67 (goldens against Emacs templates), Q68 (`permanent/`).
Batch 8 open item 29 (manual abort) is closed.

## Decision log

| Date       | Who    | Verdict     | Notes                                                    |
| ---------- | ------ | ----------- | -------------------------------------------------------- |
| 2026-12-16 | Mason  | Decided     | Batch 8 questions (review-decisions-8.md), via the brief |
| 2026-12-16 | Worker | Implemented | Tasks 10.1 to 10.4, Q92, Q93, Q94                        |
| 2026-12-17 | Worker | Fixed       | Review round 1 items JA to JK (see above)                |
