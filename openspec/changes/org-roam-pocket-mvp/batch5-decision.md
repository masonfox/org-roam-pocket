# Batch 5 decision record: search (tasks 5.1 to 5.3)

Status: planned (Step A), 2026-12-14. Branch `batch5-search` from `main` b0dc1b2.
Classification: **user-facing** (new Find screen behaviour and a new read-only API endpoint).

Sources read: `tasks.md` section 5, `specs/search`, `specs/app-shell` (Find, empty state),
`design.md` D3 (index and search storage) and D7 (offline), `decision.md` batches 2 to 4, and the
batch 1 to 4 code (`packages/org` indexer and renderer, `apps/api` server, config, notes index,
`apps/web` shell, `FindScreen`, `read/recent.ts`, `SearchField`, `Chip`, `SegmentedControl`,
`scripts/dev-fixtures.ts`, `docs/run-read-view.md`).

## Full-text library: Node's built-in `node:sqlite` (SQLite FTS5)

- **Choice.** `DatabaseSync` from `node:sqlite`, built into Node 24 (the engine the repo already
  requires: `engines.node >=24`, `.nvmrc` 24, image `node:24-alpine`). No new npm dependency, no
  native addon, no build step, no network at runtime.
- **FTS5 verified compiled in**, not assumed:
  - Windows host, Node v24.20.0: SQLite 3.53.4, `pragma_compile_options` lists `ENABLE_FTS5`
    (and `ENABLE_FTS3`); a `fts5` table with `snippet()` and `bm25()` works.
  - The existing production image `org-roam-pocket:ci` (Alpine, Node v24.24.0): SQLite 3.54.1,
    `CREATE VIRTUAL TABLE t USING fts5(a)` succeeds.
  - macOS: same official Node build with the same bundled SQLite amalgamation; CI runs on Linux,
    so macOS is covered by Node's build config, not by a run here (open item to confirm by hand).
  - `require('node:sqlite')` prints no ExperimentalWarning on Node 24.
- **Why not alternatives.** `better-sqlite3` needs a native build per platform (Alpine musl,
  Windows, macOS) and would grow the image; a JS index (MiniSearch, FlexSearch) gives weaker
  ranking and snippets and design D3 names SQLite FTS5.
- **Guard.** A startup and test check fails loudly (`search: FTS5 unavailable`) if a future Node
  build drops FTS5; `/healthz` stays 200 (reading still works) and `/api/search` answers 503.
- **Bundling.** esbuild (`platform: 'node'`) leaves `node:` builtins external, so `server.mjs`
  imports `node:sqlite` from the runtime; the docker-build smoke test gains a `/api/search` call.
- **Image size.** No new files or packages, so the image should stay about 244 MB
  (`org-roam-pocket:ci`, 244,092,769 bytes). Before and after are measured with the same
  `docker build` and reported in the PR.

## FTS storage and lifecycle

- **Location.** `$DATA_DIR/cache/fts.sqlite` (`config.cacheDir`, already created at startup;
  design D3 "derived, deletable"). Never inside the notes clone (`$DATA_DIR/notes`). Tests assert
  the path is outside `notesDir`, and that the clone's `git status --porcelain` is empty and HEAD
  and the remote are unchanged after searches and rebuilds.
- **Schema.** `meta(key, value)` holding `schema` version and `rev`; FTS5 table
  `sections(title, body, file_id UNINDEXED, node_id UNINDEXED, heading_ix UNINDEXED)` with
  `tokenize = 'unicode61 remove_diacritics 2'`. One row per section: the file preamble and each
  heading's own text up to the next heading. Indexed text skips property drawers and `#+keyword`
  lines (spec "Full-text query handling"); org links are indexed as their description text.
- **Grouping key.** Every row carries its file node's ID (`file_id`), the nearest node with an
  ID (`node_id`) and the heading's ordinal in the file (`heading_ix`, -1 for the preamble).
- **When it is rebuilt.** Inside `refreshIndex` (already run after startup, every pull via
  `POST /api/sync`, and every save), on the same git queue lock, right after `index.rebuild(head)`
  and from the same file texts (the `ServedIndex` rebuild is changed to keep the `SourceFile[]`
  it read, so the FTS and the title index always describe the same commit). A full rebuild in one
  transaction (`DELETE` + `INSERT`, then `meta.rev = head`); readers never see a half-built table
  because `DatabaseSync` is synchronous on the single event loop. Expected cost for 1,000 notes is
  tens of ms; measured in a test with a generated 1,000-note corpus and reported.
- **Startup.** If `meta.schema` matches and `meta.rev` equals HEAD the file is reused; otherwise
  it is rebuilt. A corrupt or unopenable file is deleted and recreated; if the cache directory is
  not writable the index falls back to an in-memory database (logged once).
- **Responses carry `rev`** so the client can tell which commit the results describe.

## Plan per task

### 5.1 Client title and alias search (`packages/org/src/title-search.ts`, pure, shared)

Pure so the link picker (batch 7) reuses it; runs in the browser over the index snapshot already
loaded by the shell, so no network on a keystroke.

- **Normalisation.** NFKD, combining marks removed, lower case, whitespace collapsed.
- **Candidates.** Every node of the snapshot (file and heading nodes, as org-roam lists nodes),
  matched on its title and each alias. A node's best match wins; at the same tier a title match
  beats an alias match, and an alias match reports which alias (for an "aka" hint).
- **Tiers, in order** (spec: exact, prefix, word-start, then fuzzy):
  1. exact (whole normalised string equals the query);
  2. prefix (string starts with the query);
  3. word-start (the query starts at a later word boundary: after a space or punctuation);
  4. fuzzy (query characters in order as a subsequence; scored by fewer gaps, matches at word
     starts and earlier first match). Substrings that are not word starts fall in this tier with
     the best fuzzy score.
- **Ties.** Shorter matched string, then file node before heading node, then title A to Z
  (`localeCompare` with base sensitivity), then ID, so results are stable.
- **Type filters.** `All, People, MOCs, Notes, Books, Journal` (spec order) mapping to `person,
  moc, note, literature, journal`. Each chip's count is the number of nodes of that type that
  match the current query (with an empty query, all nodes of that type; All is the total).
- **Empty query.** With All: the Recent list (below). With a type: every node of that type A to Z,
  headed `<n> <noun> · A–Z` (people, maps, notes, books, journal entries) with `Sort: name`.
- **Result cap.** Title results show the first 50 with "Show more", like full text.
- **Speed.** A benchmark test over a generated 1,000-node corpus asserts one query (search, filter
  and count) runs under 100 ms (budget, median of several runs, to avoid CI flake).

#### Recent (spec "Recent notes by default")

The spec says "recently opened or edited". Last-edited dates from git are not in the snapshot, so
batch 4's behaviour is kept and extended: notes opened on this device, newest first, then file
nodes in index order (journal days left out), up to the existing row count. The stored list gains
the time each note was opened (`orp-recent` becomes `[{id, at}]`; the batch 4 string array is
still read). Each row's meta is `<relative date> · <n> backlinks` (a MOC shows `<n> notes`);
index-order rows have no date, so they show only the count. Relative dates: Today, Yesterday,
weekday within a week, else `Mon D`. **Open item:** whether recency should include last edit in
git.

### 5.2 Server full text (`apps/api/src/search/`)

- **Endpoint.** `GET /api/search?q=<text>&offset=<n>&limit=<n>` (GET only, so the dev proxy and
  read-only rule hold). Limit defaults to 50, max 50; offset is in groups.
- **Response.** `{ rev, query, total, offset, groups: [{ id, title, type, file, hits: [{ nodeId,
  heading, headingIx, snippet: [{ text, mark }] }] }] }`, groups ordered by their best `bm25`
  (title column weighted above body), up to three hits per group in rank order. `total` is the
  number of matching notes.
- **Snippets.** FTS5 `snippet()` with private-use sentinel characters as markers, split server-side
  into `{ text, mark }` segments, so the client renders `<mark>` from data and never injects HTML.
  Sentinels already present in note text are stripped before indexing.
- **Sanitation** (spec: plain words, never operators). The query is NFKC-normalised, cut to 200
  characters, split on anything that is not a letter or digit (`\p{L}\p{N}`), lower-cased, capped
  at 16 words, and each word is emitted as a double-quoted FTS5 string (the last one as a prefix
  term `"word"*` so typing finds partial words). Words are ANDed. So `"`, `*`, `-`, `:`, `(`, `^`,
  `NEAR`, `AND`, `OR`, `NOT` are literal or ignored, never syntax. A query whose words total fewer
  than two characters returns `200 { total: 0, groups: [], tooShort: true }`. The `q` parameter is
  limited to 1,000 characters by the route schema (400 beyond); over-long accepted queries are
  truncated, not rejected. Any SQLite error is logged without the query and answered 500 without
  details (tests assert none happens for the hostile set).
- **Read-only.** The search module reads only the file texts handed to it and writes only the
  cache database.

### 5.3 Find screen (`apps/web/src/search/` plus `shell/screens/FindScreen.tsx`)

- Search field focused when Find opens (tab bar, sidebar, or `#/find`), placeholder
  "Search titles and aliases" in Titles mode and "Search note text" in Full text mode.
- `Titles / Full text` segmented control under the field (existing `SegmentedControl`), default
  Titles. The query is kept when switching.
- Type chips in one sideways-scrolling row (no wrap) with counts, for example `People 12`.
- Titles mode: instant results from 5.1, each row with type label, title, `aka <alias>` when an
  alias matched, opening the note; Recent and the per-type A to Z list as above.
- Full-text mode: requests debounced (about 200 ms), stale requests aborted, at least two
  characters; result groups with type label, title and up to three snippets with `<mark>`; a group
  opens its note and a snippet opens the note scrolled to that heading (`#/note/<id>?h=<ordinal>`;
  the read view scrolls to its Nth heading anchor). Header `<total> notes`; "Show more" fetches the
  next 50. Type chips filter the shown groups (counts from the loaded groups; open item).
- No results (Titles): `No titles or aliases match “<query>”`, then "Search full text for
  “<query>”" (switches mode) and "Create note “<query>”". No results (Full text): `No notes
  mention “<query>”` with the create action. Create is a disabled stub with the reason "Creating
  notes arrives in a later build." until batch 8 (template chooser).
- Offline: title search keeps working from the loaded snapshot and shows `From cache · updated
  <relative time of the snapshot's builtAt>`; Full text offline shows the empty-state sentence
  "Full-text search needs a connection." until batch 11 adds the cached full text.
- Errors: a failed full-text request shows the empty state with a retry action; titles unaffected.

### Fixtures, dev and docs

- `fixtures/read-view/` gains invented text so both modes show something (for example "roadmap" in
  two notes, a heading match, an alias match, punctuation). Changed render snapshots are
  regenerated and reviewed. All content invented; `npm run hygiene` must pass.
- `npm run dev:fixtures` keeps working and serves search; `docs/run-read-view.md` gains a "Search"
  section with queries to try in both modes.
- Screenshots via a new harness `apps/web/scripts/screenshots-find.ts` (run by
  `npm run screenshots`) into `docs/screenshots/batch5/` with a README, matching the batch 4
  convention.
- Tick 5.1 to 5.3 in `tasks.md`. CI job names unchanged.

## Acceptance criteria

- **AC1** Query `sam` over `Sample Note` and `Seeing Amazing Moments` ranks `Sample Note` first.
- **AC2** Ranking order is exact > prefix > word-start > fuzzy, for titles and aliases; a title
  match beats an alias match at the same tier; ties are stable.
- **AC3** Matching ignores case and diacritics; non-matching nodes are excluded.
- **AC4** Type filters All, People, MOCs, Notes, Books, Journal narrow results and each shows its
  count for the current query.
- **AC5** MOCs with an empty query lists all MOCs A to Z headed `<n> maps · A–Z` with `Sort: name`.
- **AC6** Title search over 1,000 nodes takes under 100 ms and makes no network request.
- **AC7** Empty query with All shows "Recent": opened-on-device notes first (newest first) then
  index order, rows like `PERSON · <title> · Yesterday · 4 backlinks`; old stored format still read.
- **AC8** `GET /api/search` returns results grouped by note, ordered by relevance, with up to three
  snippets per note in which the matched words are marked.
- **AC9** Query `roadmap` matching two notes returns two groups, each with a snippet marking
  `roadmap`.
- **AC10** More than 50 matching notes: first 50 returned with `total`, next page via `offset`.
- **AC11** Hostile queries (`"`, `*`, `NEAR`, `-`, `:`, unbalanced quotes, `AND`/`OR`/`NOT`,
  parentheses, empty, whitespace-only, one character, 1,000-character, over-limit) never return
  500; operators are treated as literal words; too short returns `tooShort`; over-limit returns 400.
- **AC12** Property drawers and `#+` keyword lines are not searchable.
- **AC13** The FTS index is rebuilt after startup, after `POST /api/sync` brings new commits, and
  after a save; results reflect the new commit (`rev` matches the index).
- **AC14** Search is read-only: no note file changes, clean `git status`, HEAD and remote
  unchanged; the FTS file lives under `$DATA_DIR/cache`, never inside the clone.
- **AC15** FTS cache is reused when its `rev` matches HEAD, rebuilt when not, and recreated when
  corrupt.
- **AC16** FTS5 works in the production image: docker-build smoke test calls `/api/search`.
- **AC17** Find opens with the search field focused, Titles mode selected, chips in one scrolling
  row with counts.
- **AC18** Switching to Full text searches note bodies with the same query and shows grouped
  results with marked snippets; "Show more" loads more; tapping a snippet opens the note at that
  heading.
- **AC19** No title match shows `No titles or aliases match “q”` with "Search full text for “q”"
  (switches mode) and a disabled "Create note “q”" with its reason; no full-text match shows
  `No notes mention “q”` with the create action.
- **AC20** Offline: title search works and shows `From cache · updated …`; Full text shows its
  needs-a-connection sentence.
- **AC21** `npm run dev:fixtures` serves both search modes over the fixtures; the run doc says how.
- **AC22** Screenshots of Find (Recent, Titles results, Full-text results, no-result state) at
  390 px and 1280 px in Light and Dark are committed.
- **AC23** The 7 required CI checks keep their names and pass, docker-build included; hygiene
  passes (invented content only).

## Test plan

| AC   | Test or step                                                                                  |
| ---- | --------------------------------------------------------------------------------------------- |
| AC1  | `packages/org/test/title-search.test.ts` › "spec: Prefix ranks first — query `sam` ranks `Sample Note` above `Seeing Amazing Moments`" (spec example quoted verbatim) |
| AC2  | `title-search.test.ts` › "tiers: exact > prefix > word-start > fuzzy", "alias tier and title preference", "stable ties" |
| AC3  | `title-search.test.ts` › "case and diacritics", "no match excluded"                            |
| AC4  | `title-search.test.ts` › "type filter and counts"; `apps/web/src/search/FindScreen.test.tsx` › "chips show counts and filter" |
| AC5  | `FindScreen.test.tsx` › "spec: MOC filter lists all MOCs A–Z with header and Sort: name"        |
| AC6  | `title-search.test.ts` › "1,000 nodes under 100 ms"; `FindScreen.test.tsx` › "typing makes no request" |
| AC7  | `apps/web/src/read/recent.test.tsx` › "viewed first with relative date and backlink count", "reads the batch 4 format"; `FindScreen.test.tsx` › "spec: opening Find shows Recent" |
| AC8  | `apps/api/test/search-api.test.ts` › "groups by note, ordered, ≤3 marked snippets"               |
| AC9  | `search-api.test.ts` › "spec: roadmap matches two notes"                                       |
| AC10 | `search-api.test.ts` › "spec: more than 50 notes pages with total" (generated 60-note fixture) |
| AC11 | `apps/api/test/search-query.test.ts` (sanitiser unit) and `search-api.test.ts` › "hostile queries" (table-driven, one case per input) |
| AC12 | `search-api.test.ts` › "skips property drawers and keyword lines"                              |
| AC13 | `search-api.test.ts` › "rebuilt after sync", "rebuilt after save", "rev matches index"         |
| AC14 | `search-api.test.ts` › "read-only: tree clean, remote unchanged, cache under DATA_DIR"         |
| AC15 | `apps/api/test/fts-store.test.ts` › "reuses matching rev", "rebuilds on new rev", "recreates corrupt file", "falls back to memory" |
| AC16 | CI docker-build smoke step (`/api/search?q=…` returns 200); local `docker build` before/after size |
| AC17 | `FindScreen.test.tsx` › "field focused on open", "Titles default", "chips one row"              |
| AC18 | `FindScreen.test.tsx` › "full text mode shows groups and marks", "Show more", "snippet opens heading"; `NoteScreen.test.tsx` › "scrolls to heading from ?h=" |
| AC19 | `FindScreen.test.tsx` › "spec: no title results actions", "spec: full text also empty"         |
| AC20 | `FindScreen.test.tsx` › "offline: from cache line", "offline: full text needs a connection"    |
| AC21 | Manual: `npm run dev:fixtures`, follow the new "Search" steps in `docs/run-read-view.md`       |
| AC22 | `npm run screenshots` (new `screenshots-find.ts`) → `docs/screenshots/batch5/*.png` + README   |
| AC23 | CI on the PR; `npm run lint`, `typecheck`, `test`, `hygiene` locally                            |

## Open items / assumptions (product questions, not decided here)

_Decided 2026-12-15 (question 16, macOS FTS5, still open): see `review-decisions-4-7.md` (review questions 8 to 16)._

1. **Recent** keeps batch 4's meaning (opened on this device, then index order). Spec says "opened
   or edited"; last-edited-in-git is not in the snapshot. Index-order rows have no date.
2. **Chip counts** are counts of matches for the current query (totals when empty). The spec says
   "its note count" without saying whether it follows the query.
3. **Heading nodes** (headings with an ID) are searched and listed as results alongside file
   nodes, as org-roam does. In full text, results group by file note.
4. **Full-text chips** filter the loaded groups; counts cover only loaded groups (server-side type
   counts could be added).
5. **Prefix matching** on the last full-text word (as-you-type); other words must match whole.
6. **Offline full text** ("cached full text", "From cache") waits for batch 11's full-text cache;
   until then Full text offline shows a needs-a-connection sentence.
7. **Create note** from search is a disabled stub until batch 8.
8. **Sort: name** is a static label; no other sort is offered.
9. **Wording choices**: noun per type in the A–Z header (people, maps, notes, books, journal
   entries), the offline and error sentences, relative-date format.
10. **macOS** FTS5 availability is inferred from Node's official build (same SQLite config); to be
    confirmed by hand on a Mac.

## Decision log

| Date       | Who                   | Verdict | Notes |
| ---------- | --------------------- | ------- | ----- |
| 2026-12-14 | Implementer (Step A)  | Proceed | Plan, ACs and test plan above; no blocking product question. |
| 2026-12-14 | Coordinator (dev bot) | Proceed | Reviewed revision 0588c2e. Requirements: keep the AC17 focus test ("field focused on open"); ranking test titles quote the spec example `sam` verbatim (AC1 test title updated). |

Joint decision: **proceed** with Step B (implementation of 5.1 to 5.3), 2026-12-14.
