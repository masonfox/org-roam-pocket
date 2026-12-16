# Review decisions for batches 4 to 7 (questions 1 to 64)

Status: decided by Mason on **2026-12-15**, implemented in this PR. Branch
`masonfox/review-decisions-4-7` from freshly fetched `origin/main`
**f506705a558edeb32b4ff9f6fe09f715c6ab3516** (batch 7 merge).
Classification: **user-facing** (read view, editor, link picker, review kit).

The questions are section 7 of `docs/review-batches-4-6.md` (numbers unchanged); each now has its
decision under it. Mason accepted the coordinator's proposal as a whole, then settled two points
the same day: question 20 (his `config.el` has no custom TODO keywords, so it moved from open to
keep) and question 22 (option B, below). The earlier decision records point here from their open
items lists.

## Decisions

Keep = current behaviour stays, no code change. Change now = built in this PR. Later = recorded
for the batch named, no code here. Open = waiting on Mason.

| #   | Question                                     | Decision                                                                                                   |
| --- | -------------------------------------------- | ---------------------------------------------------------------------------------------------------------- |
| 1   | Header date format                           | Keep                                                                                                       |
| 2   | "linked from N" in the header                | Keep                                                                                                       |
| 3   | Duplicate MOC rows                           | **Change now**: shown once, first place wins (by target ID); file untouched                                |
| 4   | Hidden property drawers                      | Keep                                                                                                       |
| 5   | Comment lines in Read                        | **Change now**: `# …` comment lines hidden in Read (as org export); Edit unchanged                          |
| 6   | Meaning of Recent                            | Keep (opened on this device)                                                                               |
| 7   | Empty MOC wording                            | Keep                                                                                                       |
| 8   | Chip counts follow the query                 | Keep                                                                                                       |
| 9   | Heading nodes in results                     | Keep                                                                                                       |
| 10  | Full-text chip counts                        | Keep                                                                                                       |
| 11  | Prefix matching (last word only)             | Keep                                                                                                       |
| 12  | Offline full text                            | Keep (until batch 11)                                                                                      |
| 13  | Create from search                           | **Later, batch 8**: wired to real note creation                                                            |
| 14  | "Sort: name" only                            | Keep                                                                                                       |
| 15  | Find wording                                 | Keep                                                                                                       |
| 16  | macOS FTS5                                   | **Open**: Mason runs Full text `roadmap` on the Mac mini, expects 2 notes                                  |
| 17  | H+ / H− on a non-heading line                | Keep                                                                                                       |
| 18  | New sibling heading position                 | Keep (after the subtree)                                                                                   |
| 19  | List item button rules                       | Keep                                                                                                       |
| 20  | TODO keywords                                | Keep: only TODO/DONE cycle; Mason's `config.el` has no custom TODO keywords, so this matches his Emacs     |
| 21  | Tags (one space, `#+filetags:`)              | Keep                                                                                                       |
| 22  | Heading-level IDs                            | **Change now**: locked with the file-level rules; option B (see below)                                    |
| 23  | Shortcuts                                    | Keep                                                                                                       |
| 24  | Restored draft                               | Keep                                                                                                       |
| 25  | Upstream text merged silently                | **Later, batch 10**: notice "Updated with changes from elsewhere"                                          |
| 26  | Read-only after a conflict                   | Keep                                                                                                       |
| 27  | Drafts in localStorage                       | Keep                                                                                                       |
| 28  | Large notes on leave                         | Keep                                                                                                       |
| 29  | Wording (editor)                             | **Change now** with 59: alias hints read `aka <alias>` everywhere; the wordings listed stay                |
| 30  | Linked from while editing on a phone         | Keep                                                                                                       |
| 31  | Review mode limits                           | Keep                                                                                                       |
| 32  | No service worker over `--lan`               | Keep                                                                                                       |
| 33  | Bundle size                                  | Keep                                                                                                       |
| 34  | Editing inside the file drawer               | Keep                                                                                                       |
| 35  | Select all, then paste                       | **Change now**: the pasted text goes below the file's ID drawer (locked lines stay)                        |
| 36  | Empty `:ID:`                                 | Keep                                                                                                       |
| 37  | `-` on a heading, numbered, checkbox         | Keep                                                                                                       |
| 38  | H+ / H− on an indented line                  | Keep                                                                                                       |
| 39  | `#+filetags:` placement                      | Keep                                                                                                       |
| 40  | TODO on a bare `*`, DONE removal, tags       | Keep                                                                                                       |
| 41  | Untouched restored draft                     | Keep                                                                                                       |
| 42  | New wording (offline save, storage full)     | Keep                                                                                                       |
| 43  | LAN address list                             | **Change now**: link-local and virtual adapters left out; all listed if nothing is left (never none)        |
| 44  | Inline toolbar on narrow desktop windows     | Keep                                                                                                       |
| 45  | What counts as an overlap                    | Keep                                                                                                       |
| 46  | Placeholder after an overlap found in app    | **Later, batch 10**: "Your saved text is on the server. What you typed after it is kept on this device." |
| 47  | Retrying after a failed save                 | Keep                                                                                                       |
| 48  | "This change has not synced yet…"            | Keep                                                                                                       |
| 49  | What "recently opened" counts                | Keep                                                                                                       |
| 50  | Parent MOC = own `#+parent`                  | Keep                                                                                                       |
| 51  | Order inside "Recent and related"            | **Change now**: parent MOC and yesterday reserved; order parent, recent, linked, yesterday                 |
| 52  | Yesterday only when its file exists          | Keep                                                                                                       |
| 53  | Journal chip and date text                   | **Change now**: ISO date and prefixes, `today`, `yesterday` (device-local)                                 |
| 54  | A selection when inserting                   | **Change now**: as Emacs, the selection is replaced and becomes the description                            |
| 55  | Cursor in the locked ID line                 | **Change now**: toast "Links can't go in the ID line"                                                      |
| 56  | Create row placement                         | **Change now**: also below the results, unless a result's title equals the query (case ignored)            |
| 57  | The note itself in typed results             | **Change now**: left out; heading nodes stay (its own included)                                            |
| 58  | Popover vs sheet breakpoint                  | Keep (768 px)                                                                                              |
| 59  | Wording (picker)                             | **Change now**: `aka <alias>` instead of `alias: <alias>`; other wordings stay                             |
| 60  | Brackets in titles (Emacs escaping)          | Keep                                                                                                       |
| 61  | A chip with an empty search                  | Keep (whole type A–Z)                                                                                      |
| 62  | Note list failed to load, in the picker      | Keep                                                                                                       |
| 63  | Line breaks in an alias or title             | Keep                                                                                                       |
| 64  | Very short windows                           | Keep                                                                                                       |

Extra decision (Mason, 2026-12-15, added to this PR): **local run simplified**: `npm run dev`
runs the full app over the fixtures (what `npm run review` did); `npm run review` stays as an
alias; `dev:fixtures` is removed. See "Local run" below.

## What was built (change now)

### 3: MOC entries once each

`mocEntries` (`packages/org/src/render.ts`) keeps the first entry per target ID. A later item
linking the same note is still an entry item, so it leaves the body as before (nothing is shown
twice) and its trailing text is not shown. Read changes nothing in the file.

### 5: comment lines hidden in Read

`OrgBlock` renders a `comment` block (consecutive `# ` lines) as nothing. Edit shows the raw text
as before. Comment blocks (`#+begin_comment`) are not comment lines and are unchanged (still
shown muted); that was not part of the question. Render snapshots
`fixtures/render-snapshots/edge-notes/{aliases,parent,constructs/blocks}.html` lose exactly
their comment lines.

### 22: heading-level IDs locked (option B)

`findHeadingIdDrawers` (`packages/org/src/indexer.ts`) reads heading drawers as `indexFile`
does: the drawer on the line after the heading, or after its planning line, with every line up to
`:END:` a property line and a non-empty `:ID:`. The editor lock (`apps/web/src/editor/id-lock.ts`)
now protects every such drawer's `:PROPERTIES:`, `:ID:` and `:END:` lines with the file-level
rules: the value, drawer validity (after an edit each locked drawer must still be there, byte for
byte, as the same kind of drawer: the file's, or directly under a heading line or its planning
line), `REMOTE` server text bypasses it, undo/redo are guarded, and each ID line carries the
"ID locked" label. New drawers (a heading ID typed or pasted) are allowed and lock once they have a
value.

**Option B** (asked as a visible side effect, Mason chose it on 2026-12-15): one change that
removes the whole heading line together with its whole drawer (from the heading line's start to
the end of its `:END:` text) releases that drawer, so the heading and its node go, as when the
section is deleted in Emacs. Links elsewhere to that ID are left as they are (dangling, as in
Emacs; no warning). So select all then delete or paste removes heading sections and keeps only
the file drawer. Option A (strict) would have made deleting an ID heading impossible. Adjacent
pure deletions are joined by CodeMirror into one deletion before the lock sees them, so
deleting the heading line and then its whole drawer in one transaction is that same permitted
case (the heading and its ID go; the ID never passes to another heading), while adjacent
deletions of only the heading line, or of it and part of its drawer, are refused.

Consequences of "the drawer stays directly under its heading" (same rule as the file drawer, no
new decision): removing a locked heading's stars, emptying its heading line, joining the heading
line and its drawer, and Enter at the end of the heading line (a line between the heading and its
drawer) are refused; so is the `-` button on such a heading line. Editing the title, tags,
TODO keyword and level stays possible. Before this change those edits silently cut the ID off the
heading.

### 35: select all then paste

`pasteBelowDrawer` (`id-lock.ts`) runs on the browser `paste` event (keyboard, menu, iOS
callout), ahead of CodeMirror's own paste. When a plain paste would lose its text and the
selection covers the file drawer's `:END:` line (select all), the selection is deleted as usual
(the lock keeps the locked lines; other properties in the drawer go) and the pasted text goes
right after the `:END:` line's break; a drawer that ends the file gets the drawer's own line break
(`\n` or `\r\n`) first. Other pastes are CodeMirror's ordinary paste. A plain replacement
transaction that is not a paste event (drag and drop, scripted) behaves as before.

### 43: `--lan` address list

`lanUrls` (`apps/web/scripts/fixture-server.ts`) leaves out `169.254.x.y` and interfaces whose
names mark virtual adapters (`vEthernet (…)` from Hyper-V / WSL / Docker Desktop, VirtualBox,
VMware, `vmnet`, `vboxnet`, `docker`, `br-`, `veth`, `virbr`, `bridgeN`, `utun`). If that leaves
nothing, every non-internal IPv4 address is listed, so the banner never lists none while the
machine has one.

### 51: "Recent and related" order

`recentAndRelated` (`apps/web/src/editor/picker-model.ts`): the parent MOC (from `#+parent`) and
yesterday's journal day are reserved places, listed whenever they exist; recently opened notes
(newest first) and then the notes the text links to (text order) fill the other places, 12 rows
in all. Order: **parent MOC, recent, linked, yesterday**. Each note once; a reserved note is not
repeated as recent or linked.

### 53: date text finds journal days

In the shared title search (`titleSearch` in `packages/org/src/title-search.ts`, option `now`),
a journal node whose ID is a date matches an ISO date `YYYY-MM-DD` (exact tier) or a prefix of
one that has the full year, such as `2026`, `2026-12`, `2026-12-1` (prefix tier), and `today` /
`yesterday` (whole words, any case) match the device-local day (`localDayId`, which the picker's
`yesterdayId` now reuses). The picker and Find both use it, under All and under the Journal chip
(the decision names the Journal chip, and Find has the same chip and search). `dec 10` and other
free date text are not matched (not in the decision). A date match describes the link with the
day's title as before.

### 54: a selection becomes the description

Checked against org-roam's `org-roam-node-insert`: with an active region it takes
`(org-link-display-format (buffer-substring-no-properties beg end))` as the region text, calls
`(org-roam-node-read region-text …)` (the region text is the completion's **initial input**),
deletes the region and inserts `(org-link-make-string (concat "id:" id) description)` with the
region text as description, whatever node was picked. The app does the same: Mod-k or the link
button with text selected opens the picker with the selected text as its query (line breaks as
spaces), and the pick replaces the selection with `[[id:<ID>][<selected text>]]` (the selection
read as `org-link-display-format` reads it: a link inside it becomes its description; brackets
escaped as `org-link-make-string` does). An alias match also uses the selected text, as Emacs.
A selection whose description is blank (only whitespace, or a selected link with a blank
description such as `[[id:old][ ]]`) is replaced by `[[id:<ID>]]` without a description, as
Emacs does (`org-link-make-string` leaves out a blank description). Insertion is now all or
nothing: if the ID lock would keep only part of it (a selection reaching into locked lines),
nothing changes.

### 55: toast in the ID line

When a pick is refused by the ID lock (cursor in a locked line, file or heading; or a selection
reaching into one), the picker closes and the existing toast says **"Links can't go in the ID
line"** (`LINK_IN_ID_LINE`, `EditorScreen.tsx`).

### 56: create row below the results

"Create note “<query>”" is offered when nothing matches (as before) and below the results when
something matches, unless a result's **title** equals the query, compared trimmed and ignoring
case (an alias equal to the query does not count; heading node titles do). Enter still picks the
highlighted result; the create row is a button below the list. Still the batch 8 stub; offline it
is disabled with "Creating notes needs a connection" as before.

### 57: the edited note left out

`pickerNodes` drops the edited note's own file node before searching, so typed results, the
"Other types have N matches" count and a chip's A–Z list leave it out. Heading nodes stay,
including the edited note's own headings ("in <note>").

### 29 / 59: `aka <alias>`

The picker's alias hint reads `aka <alias>`, as in Find and the note header.

## Local run (extra decision)

Local run simplified: `npm run dev`; `dev:fixtures` removed.

- Root `npm run dev` runs `apps/web/scripts/review.ts`, the same script as `npm run review`
  (kept as an alias); `npm run dev -- --lan` works as `npm run review -- --lan` did. The banner
  now starts `Local app (npm run dev): invented fixture notes (fixtures/read-view), SAVING ENABLED.`
- The safety guarantees are unchanged: the script reads no environment variable except `PORT`,
  accepts no option except `--lan` (anything else stops it before it starts anything), and saves
  are pushed only to a temporary bare remote built from `fixtures/read-view/`, deleted on Ctrl+C.
- `dev:fixtures` (root and `apps/web`) and `apps/web/scripts/dev-fixtures.ts` are gone. The
  fixture server lost its read-only mode, which only `dev:fixtures` used; the dev proxy still
  refuses everything but reads and saves (405). `apps/web`'s bare `npm run dev -w
  @org-roam-pocket/web` (Vite only, no API) stays for component work.
- README "Run it locally", `docs/run-read-view.md` and section 1 of `docs/review-batches-4-6.md`
  say `npm run dev`. Older decision files keep their history as written.

## Spec edits

- `specs/link-picker/spec.md`: "Default results" gains the reserved places and order, scenario
  "Reserved places" (51); "Fuzzy search" says typed results leave out the edited note, scenario
  "The note being edited is not offered" (57); "Match through an alias" reads `aka <alias>`
  (29/59); "Type filters" gains scenario "Journal days by date text" (53); "Insert a link" gains
  the selection rule and the toast, scenarios "Selection becomes the description" (54) and
  "Cursor in the ID line" (55); "No match offers creation" also below results, scenarios "Create
  below the results" and "Exact title, no create" (56).
- `specs/read-view/spec.md`: scenario "Comment lines" under "Rendered org body" (5); "MOC read
  view" shows a note listed twice once, scenario "A note listed twice" (3).
- `specs/note-editor/spec.md`: "ID is locked" covers heading-level IDs and option B, scenarios
  "Attempt to edit a heading ID", "Delete a heading with its ID" (22) and "Select all and paste"
  (35).
- `specs/search/spec.md`: scenario "Journal days by date text" under "Type filters with counts"
  (53, Find uses the same title search).

## Tests (named tests exist and pass)

| Decision | Tests |
| --- | --- |
| 3 | `packages/org/test/render.test.ts` › "decision 3: lists the id-link items under * Notes once each (first wins), with trailing text"; `apps/web/test/read-view.test.tsx` › "MOC: entries as written, a note listed twice shown once (decision 3), trailing text as detail"; `apps/web/src/read/NoteScreen.test.tsx` › "entries from mixed and split lists become rows; other items stay in the body", "an entry with nested content becomes a row; its nested content stays in the body" |
| 5 | `apps/web/test/org-render.test.tsx` › "drawers, keywords, rules and fixed-width lines are shown; comment lines are hidden (decision 5)"; snapshots "edge-notes/aliases.org", "edge-notes/parent.org", "edge-notes/constructs/blocks.org" |
| 22 | `apps/web/src/editor/id-lock.test.ts` › "decision 22: heading-level IDs are locked too (value, Backspace, Enter)", "decision 22: the heading stays a heading directly above its drawer", "decision 22: a planning line may sit between the heading and its drawer", "decision 22 (option B): one change removing the heading line and its whole drawer is allowed", "decision 22: an empty heading :ID: locks nothing until it has a value; remote text bypasses", "shows ID locked label", "locks the drawer of a CRLF file (lines end in \r)"; `id-lock-history.test.ts` › "decision 22: a heading ID filled in cannot be undone; a deleted ID heading comes back with undo" |
| 35 | `id-lock.test.ts` › "decision 35: select all then paste goes below the file drawer" (4 tests: "select all then paste keeps the locked lines and puts the text below them", "a drawer that ends the file gets a line break before the pasted text", "with comment lines above the drawer and a CRLF file", "other pastes are the ordinary paste"); `apps/web/test/byte-preservation.test.ts` › "<fixture> (<variant>): select all then paste (decision 35) keeps the locked lines byte for byte, text below" (every fixture × 5 variants) |
| 43 | `apps/web/test/review-mode.test.ts` › "lanUrls leaves out link-local and virtual-adapter addresses, but never lists none (decision 43)", "lanUrls lists non-internal IPv4 addresses of the given interfaces" |
| Local run | `apps/web/test/review-mode.test.ts` › "npm run dev and npm run review start the same script; dev:fixtures is gone", "npm run dev refuses any argument but --lan, before starting anything", "save lands in the temp remote", "proxy rejects every other write", "temp root deleted on stop", "review sources read no env or argv beyond PORT and --lan" |
| 51 | `apps/web/src/editor/picker-model.test.ts` › "decision 51: Empty query: parent MOC, recent, linked notes, yesterday, in that order", "each note once (a recent note that is also linked keeps its recent place)", "at most 12 rows"; `LinkPicker.test.tsx` › "spec: Empty query: \"Recent and related\", each row with a type label and title" |
| 53 | `packages/org/test/title-search.test.ts` › "date text finds journal days (review decision 53)" (3 tests); `picker-model.test.ts` › "decision 53: journal days match ISO dates and their prefixes, today and yesterday"; `LinkPicker.test.tsx` › "decision 53: the Journal chip finds days by ISO date, a prefix of one, and yesterday"; `apps/web/src/search/FindScreen.test.tsx` › "decision 53: date text finds journal days (ISO date and its prefixes)" |
| 54 | `apps/web/src/editor/link-insert.test.ts` › "decision 54: a selection is replaced by the link and becomes its description", "decision 54: the selection is read as org-link-display-format reads the region", "decision 54: a selection that reaches into the locked ID lines inserts nothing (all or nothing)"; `EditorScreen.test.tsx` › "decision 54: with text selected, the picker starts from it and the link replaces it"; `byte-preservation.test.ts` › "<fixture> (<variant>): a link replacing a selection (decision 54) changes only the selected bytes" |
| 55 | `EditorScreen.test.tsx` › "decision 55: a link picked with the cursor in the ID line shows why nothing was inserted"; `link-insert.test.ts` › "the ID lock still applies: a cursor in the :ID: line inserts nothing" |
| 56 | `LinkPicker.test.tsx` › "decision 56: \"Create note\" is offered below the results too", "decision 56: no create row when a result has exactly the query as its title (case ignored)", "decision 56: offline, the create row below the results is disabled with the same sentence"; `picker-model.test.ts` › "decision 56: exactTitle when a result has the query as its title (case ignored)" |
| 57 | `picker-model.test.ts` › "decision 57: the edited note is left out; its headings and other notes stay"; `LinkPicker.test.tsx` › "decision 57: typed results leave out the note being edited, not its headings" |
| 29 / 59 | `LinkPicker.test.tsx` › "spec: Match through an alias: title with \"aka <alias>\" beneath (decision 29/59)"; `EditorScreen.test.tsx` › "spec: Open from the accessory bar: link button opens the picker, focus in its field, selection kept" |

## Screenshots

Recaptured with the existing picker harness (`apps/web/scripts/screenshots-picker.ts`, part of
`npm run screenshots`; harness captures, not device captures): `docs/screenshots/batch7/`
`7-picker-empty-*` (parent MOC first, decision 51) and `7-picker-alias-*` (`aka Pat S.` and the
create row below the results, decisions 59 and 56), 390/820/1280 × light/dark, and the README.
The MOC-chip and no-match shots were captured again but differed only by rendering noise, so the
committed ones were kept. Batch 4 shots are unchanged (the read-view fixtures have no comment
lines and no duplicate MOC entries).

## Interpretations (recorded, no further question)

1. 5: comment blocks are left as they are (the question was about `# …` lines).
2. 22: option B was asked and chosen; the refused edits listed above follow from the same drawer
   rule as the file drawer.
3. 35: implemented for paste events, the way the question was asked; only when the selection
   covers the file drawer's `:END:` line.
4. 51: the suggested order (parent, recent, linked, yesterday).
5. 53: applied in the shared search, so Find's Journal chip and All match date text too; only ISO
   dates with a full year, `today` and `yesterday`.
6. 54: Emacs starts the search from the region, so the picker does too.
7. 55: the toast also covers a selection reaching into locked lines and heading ID lines.
8. 56: "a result's title" means the title of any result under the current chip (aliases do not
   count).
9. 57: the edited note is also left out of a chip's A–Z list and the other-types count.

## Decision log

| Date | Who | Verdict | Notes |
| --- | --- | --- | --- |
| 2026-12-15 | Mason | Accept proposal | Keep / change now / later as in the table; 16 and 20 open. |
| 2026-12-15 | Mason | Q20 keep | No custom TODO keywords in his `config.el`; only 16 stays open. |
| 2026-12-15 | Mason | Q22 option B | Deleting a heading line with its whole drawer is allowed; links left dangling. |
| 2026-12-15 | Mason | Extra scope | `npm run dev` for the full local app; `dev:fixtures` removed. |
