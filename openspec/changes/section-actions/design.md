## Context

A **section** (`headingSections`) is a heading line and its own body, up to its first child. The new actions work on the **subtree**: the heading line up to the next heading of the same or a higher level, or the end of the file.

## Write layer (`packages/org/src/subtree.ts`, this pull request)

Every function takes the file's text and a `TopicTarget` (heading ordinal and line, as `findSection`) and returns null when the file has no such heading.

| Function | Result |
| --- | --- |
| `findSubtree` | the heading with its subtree's offsets `from` and `to` |
| `siblingPosition` | `index`, `count`, `canMoveUp`, `canMoveDown`, `parent` |
| `moveSubtree(text, target, steps)` | `{ text, target }` (the heading's new place); null past the first or last sibling |
| `deleteSubtree` | `{ before, after, subtopics }` |
| `undoDelete(text, edit)` | `before`, or null unless `text` equals `after` |
| `subtreeNodeIds` | the `:ID:` of every heading in the subtree, in file order |

## Decisions

1. **Follow org** (`org-move-subtree-down`, `org-cut-subtree`, org 9.7.11). A subtree includes the blank lines after it. A moved subtree that ended the file without a line break gets one, so after such a move the file ends with a line break.
2. **Siblings are what org calls siblings**: walking from the heading, deeper headings are skipped, a heading of the same level is a sibling and a higher one stops the walk. With uneven jumps (`** a`, `**** b`, `*** c`), `b` and `c` sit under `a` at different levels and are not siblings.
3. **A move is computed once from the loaded text** with the net number of steps, so Done writes one save and a net move of zero is the unchanged text.
4. **Undo compares the whole file.** The design refuses Undo when the file changed at all, so there is no partial re-application.
5. **Refuse rather than guess.** If the number of lines that look like headings differs from the headings the parser read (a heading holding U+2028 or U+2029), every function returns null: a heading the parser cannot see must not be deleted as part of another subtree.
6. **Node IDs are read as the indexer reads them** (drawer directly under the heading or its planning line), including `:ROAM_EXCLUDE:` headings, since an `id:` link can still point at them.

## Oracle

`packages/org/test/subtree-golden.json` holds what Emacs did for every heading of every case in `subtree-cases.ts` (delete, and every move from 3 places up to 3 down, refusals included), written by `write-subtree-golden.ts`. CI has no Emacs, so the test compares against the committed results and fails when the cases and results drift apart.

Two places where we deliberately differ from org, both pinned in `subtree-golden.test.ts`:

1. **A file whose first line is a heading deeper than the one moving up.** `org-get-previous-sibling` stops at the start of the buffer and takes it for a sibling, so the move gives it another parent. With any line before it, org refuses. We always refuse, as "a move never crosses into another parent" requires.
2. **A file ending in a line of only spaces or tabs, with no line break.** Moving a subtree down to the end, org appends it to that line, so it stops being a heading. We start it on its own line.

A further randomized comparison (2,400 generated files, 99,450 operations, run once and not committed) found no other difference.

## Notes for the UI pull request

- The server merges a save made against an older revision (`sync-and-conflict`, "Merge before conflict"). So a refusal of Undo "because the file changed" must be decided in the app by reading the current text and calling `undoDelete`, as task Undo does.
- Backlinks for a heading node come from the same place a note's do (`GET /api/notes/:id`).
- The editor's `:ID:` lock is client-side and applies to typing in the editor only, so it does not block these saves.
