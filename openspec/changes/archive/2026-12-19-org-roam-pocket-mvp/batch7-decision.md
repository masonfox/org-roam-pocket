# Batch 7 decision record: link picker (tasks 7.1 to 7.3)

Status: implemented, 2026-12-15. Branch `masonfox/batch7-link-picker` from freshly fetched
`origin/main` **a4e002eacd1210d51c449ad303871959a0f62c93** (batch 6 merge).
Classification: **user-facing** (a new sheet used while editing).

Sources read: `tasks.md` section 7, `specs/link-picker`, `specs/note-editor` ("Link insertion
triggers", "Insert link by shortcut"), `specs/moc-linking` (what `#+parent` is), `design.md` D8,
`batch5-decision.md` (client title search), `batch6-decision.md` (placeholder, ID lock, CRLF,
review kit), and the code: `editor/{EditorScreen,LinkPlaceholder,link-trigger,setup,commands,
id-lock,AccessoryBar}`, `components/Sheet.tsx`, `packages/org/src/title-search.ts`,
`read/recent.ts`, `read/NoteHeader.tsx` (`parentOf`), `packages/org` `indexFile`.

## Plan per task

### 7.1 Picker sheet (`editor/LinkPicker.tsx`, `editor/picker-model.ts`, `components/Sheet.tsx`)

- **Presentation.** The shared `Sheet` gains an `adaptive` mode: below 768 px (Tailwind `md`) the
  existing bottom sheet with grab handle; from 768 px a dialog without the handle, and when an
  `anchor` (the cursor's line box from CodeMirror `coordsAtPos`) is given, a **popover at the
  cursor**: below the line, or above it (bottom edge on the line) when there is more room there,
  clamped inside the viewport (`popoverPlacement`, pure and tested). Other sheets are unchanged.
- **On the keyboard.** The picker field takes focus, so on a phone the keyboard is up: the sheet
  gets `bottom` = keyboard height from `visualViewport` (batch 6's `useBarBottom`) through a
  `--kb` CSS variable, and its max height shrinks by the same amount.
- **Focus and selection.** `Sheet` focuses a control marked `data-autofocus` (the picker's field)
  instead of the first control (its Close button). CodeMirror keeps its selection in its state
  while focus is in the sheet; after the sheet closes the editor takes focus again (an effect that
  runs after the sheet's own focus restore).
- **Search field and chips.** One field (`role=combobox`, `aria-activedescendant` over a
  `listbox` of `option`s; ↑/↓ move, Enter picks), chips All, People, MOCs, Notes, Books, Journal.
- **Recent and related** (`recentAndRelated`, empty query and All): in the spec's order, recently
  opened notes on this device (the existing `orp-recent` store, newest first), the note's parent
  MOC (its `#+parent` id link, as the read view and `moc-linking` define it), the notes the editor
  text already links to (id links found with the indexer's own `indexFile`, so links in code,
  comments and blocks are skipped; read from the live editor text), and yesterday's journal day
  (device-local date → ID `YYYY-MM-DD`). Each note once, the edited note left out, unknown IDs
  skipped, at most 12 rows, each with a type label and title (heading nodes also "in <note>").
- **Typed results** (`pickerResults`) call batch 5's `titleSearch` from `packages/org`: the same
  normalisation, tiers and chip filtering as Find; no second ranker. A row matched through an
  alias shows `alias: <alias>`. Empty query with a chip lists that type A–Z (as Find). Results
  come in pages of 50 with "Show more".

### 7.2 Insert logic (`editor/link-insert.ts`)

- `orgIdLink({ id, description })` builds `[[id:<ID>][<description>]]` like Emacs'
  `org-link-make-string`: description trimmed, zero-width space after a trailing `]` and between
  `]]`; brackets (and backslashes before them) in the link part backslash-escaped; empty
  description → `[[id:<ID>]]`. Links are by ID only; a journal day's ID is its date, so
  `[[id:2026-12-09][December, 09 2026 (Wed)]]` needs no special case.
- Description: the title, or the matched alias when the match was through an alias.
- `linkInsertion(state, target, trigger)`: with a valid `[[` trigger range (starts with `[[`, one
  line, no `]]` inside) it **replaces the typed `[[` and any query typed with it**; otherwise it
  inserts at the cursor (end of a selection; the selected text is kept). Cursor after the link.
- `insertLink(view, …)` dispatches one ordinary transaction (`userEvent: input.link`), so the
  **ID lock** still filters it and the save flow sees a normal edit; returns false (document
  unchanged) when read-only or refused by the lock. No line break is ever written, so CRLF and
  every byte outside the replaced range survive.
- The `[[` trigger (`link-trigger.ts`) now reports the range `{ from, to }` of the typed `[[` and
  query; `EditorScreen` keeps it mapped through any later change (server text folded in while the
  picker is open). **Cancel** does nothing to the document: the typed `[[` stays.

### 7.3 Create from the picker (`editor/create-note.ts`)

- When a typed query has no rows under the current chip: "No titles or aliases match “q”" (plus
  "Other types have N matches: choose All." under a chip) and **Create note “q”**.
- Creation is an injectable `CreateNoteHandler(title) → Promise<created | cancelled |
  unavailable>` (prop on `EditorScreen` / `NoteScreen`). `created` inserts `[[id:<new id>][<new
  title>]]` through the same insert path; `cancelled` keeps the picker open; a rejection shows
  "Could not create the note. Nothing was inserted.". The **default stub** returns `unavailable`
  with "Creating notes from the link picker arrives in batch 8." and inserts nothing. Batch 8 only
  has to pass a real handler (template choice + create endpoint).
- **Offline**: the create row is disabled with "Creating notes needs a connection" (via
  `aria-describedby`), and Enter does not start it.

### Replacing the batch 6 placeholder

`LinkPlaceholder.tsx` is deleted. The Link button (accessory bar and inline toolbar), `Mod-k` and
`[[` open the picker; read-only (conflict) editors still refuse to open it, and it closes when the
editor turns read-only. `App` passes the index snapshot and the Recent store through `NoteScreen`
to `EditorScreen`.

## Acceptance criteria

- **AC1** Link button, `Mod-k` and `[[` open the picker; focus in its field; editor selection
  unchanged; after closing, focus is back in the editor.
- **AC2** Below 768 px a bottom sheet with grab handle sitting on the on-screen keyboard; from
  768 px a popover at the cursor (or a dialog without an anchor).
- **AC3** Empty query: "Recent and related", at most 12 rows (recent, parent MOC, linked notes,
  yesterday's journal day), each with type label and title.
- **AC4** Typed queries use batch 5's `titleSearch`; an alias-only match shows `alias: <alias>`.
- **AC5** Chips All/People/MOCs/Notes/Books/Journal narrow to that type; MOCs lists only mocs.
- **AC6** Insert by title / alias / journal: `[[id:<ID>][<desc>]]` at the cursor, cursor after.
- **AC7** `[[`-opened picks replace the typed `[[` and query; cancel leaves the document as typed.
- **AC8** The ID lock still applies; CRLF and all other bytes survive (every fixture × variant).
- **AC9** No match offers "Create note “q”"; the stub says batch 8; an injected handler's new note
  is inserted as an id link; offline the action is disabled with the spec sentence.
- **AC10** No new write route; review mode and `dev:fixtures` unchanged; the picker sends only GETs.
- **AC11** Screenshots 390/820/1280 × Light/Dark for empty, alias, MOC filter and no-match create.

## Test plan (all named tests exist and pass)

| AC | Test |
| --- | --- |
| AC1 | `EditorScreen.test.tsx` › "spec: Open from the accessory bar: link button opens the picker, focus in its field, selection kept", "shortcuts: Mod-k opens the link picker…", "typing [[ opens the picker with the query…"; `LinkPicker.test.tsx` › "spec: Open from the accessory bar…"; `NoteScreen.edit.test.tsx` (picker stays closed after a conflict) |
| AC2 | `LinkPicker.test.tsx` › "wide screens with an anchor: a popover at the cursor", "popover placement…", "phones: the sheet sits on the on-screen keyboard"; `components.test.tsx` sheet height; screenshots |
| AC3 | `picker-model.test.ts` › "spec: Empty query: recent, parent MOC, linked notes, yesterday, in that order", "each note once…", "at most 12 rows", "unknown IDs and the edited note itself are skipped…", "yesterday is the device-local previous day…", "links in the text are found with the indexer rules…"; `LinkPicker.test.tsx` › "spec: Empty query…" |
| AC4 | `picker-model.test.ts` › "spec: Match through an alias…"; `LinkPicker.test.tsx` › "spec: Match through an alias…", "starts from the query typed after [[", "arrow keys move through the rows and Enter picks" |
| AC5 | `picker-model.test.ts` › "spec: MOC filter: only moc notes"; `LinkPicker.test.tsx` › "spec: MOC filter…", "Journal chip: picking a day hands over its date ID" |
| AC6 | `link-insert.test.ts` › "spec: Insert by title", "spec: Insert by alias", "spec: Journal target", "links by ID only…", "a selection is kept…", "writes the link as org-link-make-string does" |
| AC7 | `link-insert.test.ts` › "spec: Picker opened by double brackets" (×2), "spec: Dismiss after typing brackets", "a trigger range that no longer holds `[[` falls back…"; `EditorScreen.test.tsx` › "spec: Dismiss after typing brackets: the typed [[ stays" |
| AC8 | `link-insert.test.ts` › "the ID lock still applies…", "a read-only editor (after a conflict) inserts nothing"; `byte-preservation.test.ts` › "<fixture> (<variant>): a picked link (task 7.2), by cursor and by `[[`, changes only that line" (every fixture × 5 variants) |
| AC9 | `LinkPicker.test.tsx` › "offers Create note…", "the default stub says creation arrives in batch 8…", "spec: Create from the picker…", "a cancelled creation keeps the picker open…", "spec: Offline creation…", "with a chip, other types' matches are pointed out"; `link-insert.test.ts` › "spec: Create from the picker (the new note is linked by its ID)" |
| AC10 | `review-mode.test.ts` and `api-proxy.test.ts` unchanged and passing; harness check "no write requests" |
| AC11 | `apps/web/scripts/screenshots-picker.ts` (part of `npm run screenshots`) → `docs/screenshots/batch7/` |

## What was built, and deviations

Built as planned. Deviations and technical calls:

1. **Keyboard inset for the sheet** was not in the task text: without it the iPhone keyboard (up
   because the field has focus) would cover the bottom sheet. Added through `Sheet`'s
   `keyboardInset` (`--kb`), used only by the picker; other sheets get the variable unset (0).
2. **Popover above the cursor** is bottom-anchored (`--pop-bottom`) so it touches the cursor line
   whatever its height (found in the first screenshot run).
3. **`data-autofocus`** in `Sheet`: native `showModal()` would focus the Close button first.
4. **Links already in the note** come from the live editor text, not the index snapshot, so links
   typed this session count and an index older than the text does not matter.
5. Picker results include heading nodes and the note being edited (Find does the same); only
   "Recent and related" leaves the edited note out.
6. The ID lock refusing an insertion closes the picker silently (document unchanged).

Review fixes (multi-review b7r1, one `fix(review):` commit each):

- Insertion: line breaks in a description (a quoted alias can decode `\n`) collapse to one space,
  so a link is always one line; `escapeLinkPath` is one linear pass (a long backslash run no
  longer stalls).
- Picker: a create result arriving after the picker closed or was replaced is ignored; Enter and
  the arrows are left alone during IME composition; keyboard navigation scrolls the active row
  into view; when the index snapshot failed it shows Find's failure sentences with Retry (index
  error and retry passed from `App` through `NoteScreen` and `EditorScreen`).
- Recent and related is worked out from the opening context (text, time, Recent store) and again
  when the index arrives or changes while the picker is open.
- The parent MOC comes from `parseOrgDocument(text).parent` (as the read view), so a
  `#+parent` line inside a block no longer counts; `linksOfText` dedupes with a Set.
- Tests added or tightened: cancelled creation keeps focus, created title differs from the query,
  Mod-k popover at stubbed cursor coordinates. The picker screenshot harness releases its temp
  remote if API start-up fails.
- New open items 13 (empty-query chips list the whole type) and 14 (failure wording).

Re-review fixes (multi-review b7r2): the picker results are their own scroll container
(`Sheet ownScroll`), so arrow keys (wrapping too) scroll only the results and the field and chips
stay in view; a new query or type returns the results to the top, where the active first row is.
Re-running the picker harness changed no layout; only `7-picker-moc-desktop-1280-light.png` was
replaced (the committed one had been captured before the MOCs chip showed as selected).

Round 3 (multi-review b7r3): every change of query or type (back to an earlier one, or clearing
the field) makes the first row active again. The results never shrink below 110 px (or their own
height, when less); past that the whole sheet scrolls. (Round 3 also opened the centred dialog
when neither side of the cursor had 300 px; round 4 removed that, see below.)

Round 4 (multi-review b7r4): as the note-editor spec says, Mod-k on a wide screen always opens a
popover anchored to the cursor, on the side with more room and as tall as that side (at most
560 px); in a very short window it is small and its content scrolls (open item 16). The 110 px
minimum is CSS only (`min-h-[110px]` with two rows or more, otherwise `shrink-0`), with no
measuring effect. Keyboard navigation reveals the active row in every scrolling box between it
and the sheet (the results, then the sheet or popover content when that overflows), so at
ordinary sizes the field never moves and in a very short window the active row is still seen
before Enter picks it. One mechanism resets the active row (the key stored with it).

Bundle (`vite build`, apps/web): `main` 75.99 kB (gzip 26.42); the lazy `EditorScreen` chunk,
which now carries the picker, 340.73 kB (gzip 112.13) (batch 6 record: 320.51 kB / gzip 105.52).
The read view's first paint does not load the picker.

Review kit: the picker is client-side (index snapshot already loaded with GET), so **no new write
route and no proxy change**; `npm run review` saves inserted links through the existing save path,
`npm run dev:fixtures` shows the picker read-only (saves are refused as before). The checklist is
section 4b of `docs/review-batches-4-6.md`, questions 49 to 64.

## OPEN ITEMS (product questions, not decided; also in the review doc, questions 49 to 64)

_Decided 2026-12-15: see `review-decisions-4-7.md` (review questions 49 to 64)._

1. What "recently opened" counts (now: any note opened in the app, the Recent store; edited note
   left out).
2. Parent MOC = the note's `#+parent` id link only (a MOC listing the note is not its parent).
3. Order inside "Recent and related" (now spec order: recent, parent, linked, yesterday; cap 12 can
   push the rest out).
4. Yesterday's journal day only when the file exists (no create, no fallback to the latest day).
5. Journal chip does not search by date text (`2026-12-10`, `dec 10`, `yesterday`).
6. Selection on insert: kept, link after it (Emacs replaces it and uses it as description).
7. Cursor in the locked ID line: silent no-op.
8. Create row only on no match (not below results).
9. Heading nodes and the edited note in typed results.
10. Dialog/popover from 768 px (spec's desktop layout is 1024 px).
11. Wording (title, headers, empty and error sentences; `alias:` vs Find's `aka`).
12. Bracket escaping as Emacs' `org-link-make-string` (zero-width space in descriptions).
13. A chip with an empty query lists the whole type A–Z (uncapped, pages of 50, as Find) rather
    than filtering the at most 12 "Recent and related" rows to that type (review finding spec-4).
14. Picker wording when the note list failed to load: Find's "Could not load the note list." /
    "Check the connection and try again." with Retry (review finding correctness-3).
15. Line breaks in a picked alias or title: each run of CR/LF is replaced by one space, so the link
    stays on one line (a quoted `ROAM_ALIASES` entry can decode `\n`); the description then
    differs from the alias as written. Test: "a quoted alias with escaped newlines is written on
    one line" in `apps/web/src/editor/link-insert.test.ts` (re-review finding spec-1).
16. In very short windows the popover is small and scrolls (it stays at the cursor, as the
    note-editor spec says: e.g. 1280 x 400 with the cursor mid-window gives a popover of about
    170 px, 820 x 320 about 130 px, its field, chips and rows scrolling inside); the alternative is
    the centred dialog when the room at the cursor is short (round 3 did that below 300 px; round
    4 removed it to follow the spec). Review finding b7r4 spec-1.

## Decision log

| Date | Who | Verdict | Notes |
| --- | --- | --- | --- |
| 2026-12-15 | Implementer | Proceed | No blocking product question; conservative readings above, recorded as open items. |
