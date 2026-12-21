# Design

## Decisions

1. **Same "…" menu, last item, destructive style.** `OverflowMenu` already holds the MOC actions (C28). `MenuAction` gains an optional `destructive` flag (text in the danger colour). Menu items otherwise unchanged.
2. **Confirm dialog, not a menu-only action.** A modal naming the title and backlink count (from the note's `backlinks`). Focus starts on Cancel; Escape cancels; the Delete button is the only destructive target.
3. **Server removes the file in a git commit, no trash folder.** Recovery is git history plus the toast's Undo. A trash folder would put new files in the user's org-roam directory, which Emacs would index.
4. **`baseRev` guard.** The client sends the revision it displayed. If the file differs between `baseRev` and HEAD (someone synced an edit), the server returns 409 `changed` and the client says "This note changed since you opened it" and reloads. Mirrors save's conflict stance: never discard unseen work.
5. **Online only.** A queued delete would need delete-versus-edit conflict handling the sync spec already covers only for remote deletes. Skipping it keeps the scope small. Disabled item plus menu note "Deleting needs a connection."
6. **Undo reuses the restore path.** `POST /api/restore` (path, text, theirsRev) already re-creates a deleted path while checking it is still absent. Undo sends the text the screen showed. No new server code.
7. **Root note and non-file nodes.** The root note (`ROOT_NOTE_PATH`) is not deletable: the item is absent. Only file-level notes are deletable; heading nodes are not shown a note screen of their own.
8. **Local state.** On success the note's offline copy, draft and any queued saves for it are dropped. A queued save that is already in flight server-side lands as the existing deleted-note conflict (Restore mine).
9. **Dangling links.** Not rewritten. The next index shows them as missing links, which the app already handles. The MOC entry for the note stays and shows as missing.

## Risks

- A user deletes a note others link to: mitigated by the link count in the confirmation and Undo.
- Push fails after the local commit: handled like any commit, by the Not synced flow.

## Open questions

None blocking; defaults above are reversible (Undo window, offline queue could be added later).
