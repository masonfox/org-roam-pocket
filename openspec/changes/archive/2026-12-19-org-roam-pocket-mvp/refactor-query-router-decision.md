# Refactor decision record: TanStack Query and TanStack Router (before batch 8)

Status: implemented, 2026-12-15. Branch `masonfox/refactor-query-router` from freshly fetched
`origin/main` **8f2feccde32b2a5896ba56ef8bbc86c07c04a220** (review decisions 4 to 7, `npm run
dev`). Classification: **behaviour-neutral refactor** (no visible change intended; decided by
Mason on 2026-12-15). The general decision and the rules for later batches are design.md **D14**.

Sources read: `App.tsx`, `shell/useHashRoute.ts`, `shell/nav.ts`, `read/NoteScreen.tsx`,
`search/useFullText.ts`, `search/FindScreen.tsx`, `api/client.ts`, the tests that render the
whole app, the screenshot harnesses, and the TanStack sources in `node_modules`
(`@tanstack/history` hash history, `@tanstack/router-core` scroll restoration and
`commitLocation`).

## Plan

### Query (`api/queries.ts`, `shell/AppFrame.tsx`, `read/NoteScreen.tsx`)

- One `QueryClient` per app instance (`createApp()` in `App.tsx`; `main.tsx` makes one).
- Keys: `['index']` (`GET /api/index`) and `['note', id]` (`GET /api/notes/:id`), in
  `queryKeys`.
- Defaults that keep today's behaviour: `retry: false` (no automatic retry, as before),
  `staleTime: Infinity` and `refetchOnMount/WindowFocus/Reconnect: false` (nothing refetches
  unless the app asks; batch 10 decides focus and interval refetch), `networkMode: 'always'`
  (Query's default would pause requests while `navigator.onLine` is false and show Loading; the
  app has always sent them and shown the failure with Retry).
- Index (in the root route, `AppFrame`): the snapshot shown is the query's data only while the
  query is `success`; a failed request shows no snapshot and the failure (Find and the picker
  offer Retry), as the hand-written state did even when an earlier request had loaded. A refetch
  keeps the previous snapshot visible (Query keeps data while fetching). Retry resets the query
  (no snapshot, Loading, then the answer). The "refetch when a loaded note's rev differs from the
  snapshot, at most once per note load" rule is unchanged; it asks for the refetch from an
  effect (`refetch({ cancelRefetch: false })`, joining a request already in flight).
- Note (in `NoteScreen`): `useQuery(noteQuery(api, id))` with `gcTime: 0`, so the entry is
  dropped when the screen closes and a note opened again loads again ("Loading note…" first, as
  before; no cached copy is shown). Each load (first, or after Retry) is handled while rendering:
  a stored draft opens the note in Edit with no Read frame first, and the shell hears
  `onLoaded` in a layout effect (before paint). Retry resets the query.
- Save flow: unchanged (drafts in localStorage, keepalive on leave, Conflict, Not synced). Its
  one cache touch: on leaving the editor the Read text is set in the `['note', id]` entry
  (`setQueryData`, the optimistic text, as before) and, once the save settles, the server's note
  replaces it, which is the reload the screen already did. Round 1: that reload is its own GET
  (`api.getNote`, never `fetchQuery`, which could join a request made before the save), written
  to the cache together with the screen's verified note, and only while the screen that exited is
  still open and no later exit has started its own reload; an exit arriving after the screen
  closed does nothing (it could otherwise write over the same note opened again). A failed reload
  leaves the note as it was (as before). Saves do not touch `['index']` (they did not before
  either).
- Full-text search stays hand-written: debounce, abort-on-type and "Show more starts over when
  the index revision changed" are not a clean fit for a query (they would need an infinite query
  with a custom reset rule). Follow-up if batch 11 caches full text.

### Router (`router.tsx`, `shell/AppFrame.tsx`, `shell/history.ts`, `shell/nav.ts`)

- `createRouter` with the hash history, typed routes `/`, `/today`, `/find`, `/new`, `/more`,
  `/note/$id` (typed `id`) with `validateSearch` giving `{ h?: number }` (1 to 6 digits, as
  before). `caseSensitive: true` (`#/Find` was Today). Search strings are parsed as plain strings,
  first value wins (`URLSearchParams.get`, as before), not the router's JSON parsing.
- Each route declares in `staticData` what the shell shows for it (`{ area }` for the four areas and
  `/`, `{ note: true }` for a note); the shell reads it from the active match (round 1), so the
  area list lives only on the routes and `ROUTES`.
- The root route (`AppFrame`) holds the shell and the shared state (index query, recent notes,
  status, Find's state, focus-on-open); screens render through `<Outlet />` and read that state
  from a context. The shell element stays the same `AppShell` in the same place, so switching
  screens keeps its DOM (focus on a tab survives, as before).
- Every hash is read by the old parser (`parseLocation`) before the router matches it (see "How"
  under the URL table), so `#/find/extra` is Find, `#/note/a/b` is note `a/b`, and unknown areas
  are Today, all as before. The root route's `notFoundComponent` (the old parser again) is only a
  safety net.
- Navigation: tabs and opening a note use `navigate` with typed `to`/`params`/`search` and
  `state: (prev) => prev`, so tapping the tab already open adds no history entry (as the old
  `location.hash = …` did not). At a non-canonical form of the same address the hash is assigned
  directly instead, adding an entry as before (see under the URL table). Links in note text and Recent keep their plain `href`s
  (`noteHref`), which the router follows through `popstate`.
- Back rule (ported from `useHashRoute`): each entry stores its in-app depth in `history.state`
  (`orpDepth`, merged with the router's own keys); entries made by the router's pushes are
  numbered from its history subscription (after flushing its queued `pushState`), entries made by
  plain hash changes from `hashchange`, and `popstate` restores an entry's own depth. Header Back
  calls `history.back()` only when the entry has an in-app predecessor, else goes to `#/today`
  as a new entry.
- Scroll: the router scrolls the window to the top after every navigation even with scroll
  restoration off. The app never did (the browser keeps the position, and restores it on Back),
  so `createAppRouter` drops that one `onRendered` listener. `history.scrollRestoration` is left
  at the browser's `auto`. A test fails if any navigation calls `scrollTo`.
- First paint: the router matches the URL after mounting (its initial state has no matches).
  `main.tsx` awaits `router.load()` before the first render, so the first paint is the screen.

### Find state in the URL

Left in component state (follow-up). Putting query, chip and mode in typed search params would
make each keystroke (or chip) a history entry or a replace; either changes what Back does from a
note opened from Find, or adds entries. Not strictly better without a visible change, so not done.

## URL table (every URL the hash routing accepted; `router.test.tsx` checks each)

| URL (hash)                                       | Opens (before and after)     | Address after opening                 |
| ------------------------------------------------ | ---------------------------- | ------------------------------------- |
| (none), `#`, `#/`                                | Today                        | unchanged                             |
| `#/today`, `#/find`, `#/new`, `#/more`           | that area                    | unchanged                             |
| `#/more?x=1`                                     | More                         | unchanged                             |
| `#/?q=abc`                                       | Today                        | unchanged                             |
| `#/find/extra`                                   | Find                         | unchanged                             |
| `#/nowhere`, `#/Find`                            | Today                        | unchanged                             |
| `#/note/abc`, `#/note/2026-12-10`                | that note                    | unchanged                             |
| `#/note/abc%20def`, `#/note/%C3%A9t%C3%A9`       | note `abc def`, note `été`   | unchanged                             |
| `#/note/a%2Fb`, `#/note/a/b`                     | note `a/b`                   | unchanged                             |
| `#/note/abc?h=2`                                 | note at heading 2            | unchanged                             |
| `#/note/abc?h=1&h=2`                             | note at heading 1            | unchanged                             |
| `#/note/abc?h=x`, `#/note/abc?h=1234567`         | note, no heading             | unchanged                             |
| `#/note/`, `#/note/%E0%A4%A` (malformed)         | Today                        | unchanged                             |
| `#find`, `#note/abc` (no slash)                 | Find, note `abc`             | unchanged                             |
| `#/note/abc?h=002`                               | note at heading 2            | unchanged                             |
| `#/note/abc/`, `#/note/abc/?h=1`                 | note `abc/` (at heading 1)   | unchanged                             |
| `#/note/abc#xyz`, `#/note/a%23b`                 | note `abc#xyz`, note `a#b`   | unchanged                             |
| `#/note//abc`, `#/note/a//b`                     | note `/abc`, note `a//b`     | unchanged                             |
| `#/note/abc%2F`, `#/note/a%3Fb?h=1`              | note `abc/`, note `a?b` at 1 | unchanged                             |
| `#/note/a+b`, `#/note/%20`, `#/note/50%25`       | note `a+b`, ` `, `50%`       | unchanged                             |
| `#/note/abc?h=1#x`                               | note `abc`, no heading       | unchanged                             |
| `#//note/abc`                                    | Today                        | unchanged                             |
| `#/find?h=1`                                     | Find                         | unchanged                             |

How (review rounds 1 and 2): the history (`shell/history.ts`) reads each hash with the old
parser (`routerPath` in `nav.ts`). A hash already in the router's own form passes through
unchanged, search included: its path is the one the old parser reads, it has no second `#`, and
the router's `parseSearch`/`stringifySearch` (and, for a note, `validateNoteSearch` with the same
heading) give back the search as typed, so the router does not rewrite the address on mount
(`#/find?q=abc` reaches it as `/find?q=abc`, `#/?q=abc` as `/?q=abc` on the index route). Any other form is handed over in canonical form
(`/note/<encodeURIComponent(id)>?h=<n>` with `h` only when valid, `/<area>`, or `/` for an
empty hash). So the router, the shell and the note screen all use the
old parser's note ID, including forms the router's own matching reads differently (a trailing or
doubled slash, a second `#`, `#//note/…`), and the address bar keeps the hash as typed (round 0
rewrote `#find`, `#note/abc` and `?h=002` in place; no longer). The page's `?query` before the
`#` is ignored, as before. The app makes exactly the URLs it made before (`#/today` …
`#/note/<encodeURIComponent(id)>?h=<n>`), checked by tests.

Tapping the tab of the area a non-canonical hash opened (`#find`, `#/find/extra`,
`#/more?x=1`, `#/nowhere` for Today) adds the canonical hash as a new entry, as before, so Back
returns to the form typed (review round 2). The router sees no change there, so `AppFrame`'s
`go` assigns the hash itself when the address differs from the target but reads as the same
location; opening a note at another form of its own address does the same.

## Acceptance criteria

- Every legacy URL opens the same screen (table above).
- Back rule unchanged, for router pushes and plain hash changes; deep link then Back goes to Today.
- Index: refetch on a newer note rev at most once per note load; failed index shows the failure
  and Retry in Find and in the picker; a refetch keeps the previous snapshot visible.
- No refetch on focus, reconnect or remount; no automatic retry; offline requests fail, not wait.
- A note opened again loads again; Retry on a failed note loads it again.
- After Done, the server's note replaces the cached one.
- No navigation scrolls the window.
- All existing tests pass (only setup changed: Query provider for screens rendered alone, waiting
  for the app's first screen); every screenshot harness produces the same images as before the
  change (see "Screenshots").

## Test plan (all exist and pass)

- `src/router.test.tsx`: `every legacy URL opens the same screen` (42 URLs, each also checked
  against the old parser); `tabs and notes keep the URLs the app made before`; `tapping the
  current tab at the canonical address adds no entry`; `tapping the current tab at %s adds the
  canonical address as an entry; Back returns to the form typed` (five hand-typed forms);
  `never scrolls the window`; `after tab pushes, Back steps back within the app, then goes to
  Today`; `the history adapter (routerPath)` (23 hashes: passed through or rewritten); `a search
  the router reads as typed reaches it; the screen and address stay as before` (opened, a hash
  change, and Back); `the index route takes its search as typed too: #/?q=abc opens Today, on
  reload and Back`.
- `src/shell/history.test.tsx` (ported `useHashRoute.test.tsx`): `goes back within the app, then
  to Today from the deep-linked entry`.
- `src/api/queries.test.tsx`: `a failed index shows the failure and Retry on Find; Retry loads
  it`; `offline, a failed index still shows the failure and Retry (no waiting for a connection)` (drives
  Query's `onlineManager`); `is not refetched when the window regains focus`; `is not refetched
  when the device reconnects` (both on a failed index, which the default policy would refetch;
  each fails with `networkMode: 'online'`, `refetchOnWindowFocus: true`, `refetchOnReconnect: true`); `a note
  opened again is loaded again (no cached copy shown first)`; `after Done, the save flow reload
  puts the server note in the cache`; `each Done reloads with its own request: a later save is not
  answered by an earlier reload`; `a save that settles after the note was closed and reopened
  leaves the reopened note alone`; `a reload started before the note was closed leaves the note
  opened again alone` (the last two reopen only after the closed note's cache entry is gone, so
  the reopen is a fresh GET of a newer revision; each of the three fails when its guard in
  `exitEditor` is removed: the later-exit check, the closed-screen check before the exit, and the
  closed-screen check on the reload).
- Existing, unchanged in intent and passing on Query: `src/read/index-refresh.test.tsx` (index
  refetch on a newer note rev exactly once; refetch after a failed index; nothing labelled
  missing while a stale index refreshes, the previous snapshot still resolving links),
  `src/editor/LinkPicker.test.tsx` (`when the index failed it says so and offers Retry`).

## What was built, and deviations

- New: `api/queries.ts`, `router.tsx`, `shell/AppFrame.tsx`, `shell/history.ts`; removed
  `shell/useHashRoute.ts` (its test moved to `history.test.tsx`). `App.tsx` is now providers only.
- Test setup changes (no assertion changed in intent): `test-utils.ts` gains `renderWithQuery`
  (screens rendered without the app get a Query client) and `appReady` (wait for the app's first
  screen); `renderApp` helpers in `AppShell.test`, `recent.test`, `FindScreen.test` await it;
  `AppShell.test` "follows the URL hash" waits for the Find heading (the router matches the new
  URL just after the change) instead of reading it synchronously.
- Deviation: the router library's scroll-to-top listener is removed by reaching into
  `router.subscribers` (public on the router type, but not a documented option). Guarded by the
  `never scrolls the window` test so an upgrade that changes it fails loudly.
- Bundle (gzip): main chunk 27.07 kB → 63.59 kB (+36.5 kB: Query and Router); the lazy editor
  chunk 113.62 → 113.63 kB; theme chunk 73.32 → 73.59 kB; CSS unchanged (8.06 kB).

## Screenshots

All five harnesses (`npm run screenshots`: batches 3 to 7, 83 PNGs) were run on the base commit
and again after the change, on the same machine, and compared pixel by pixel (Chromium canvas
decode). 82 were byte-identical. One, `batch7/7-picker-empty-desktop-1280-light.png`, had the
popover at another x position (the cursor at a soft line wrap is drawn at the end of one visual
line or the start of the next); two more runs of the picker harness after the change gave all 24
batch 7 PNGs byte-identical to the base run, so it is the harness's own flake, not a change. No
PNG is recaptured or committed (no UI changed). Note: on this machine the base run itself already
differs from the committed PNGs in 13 files (batch3 `3.2-shell-*`, four batch7 `7-picker-moc-*`):
environment, not this change.

## OPEN ITEMS

None (no product behaviour changed). Technical follow-ups: Find state in search params (above);
full-text search on Query if batch 11 caches it.

## Decision log

- Query and Router rather than hand-written: design.md D14.
- `networkMode: 'always'`: keeps offline failures visible (Query would wait and show Loading).
- `gcTime: 0` for notes: keeps "opening a note loads it" (no stale note first).
- Hash history: TanStack's `createBrowserHistory` configured as a hash history (as
  `createHashHistory` does) with its location read through the old parser (round 1), which also
  ignores the page's `?query` as before.
- History adapter (review round 2): hashes already in the router's form pass through unchanged
  (search included), other forms are canonicalised. Chosen over only documenting the
  constraint because search params on existing routes then need no adapter change, and the
  check is small (same path, no second `#`, search read back as typed). A new nested path
  (`/today/$date`) cannot pass through on its own: the old parser reads it as an area, so it
  is a disagreement by definition and the batch that gives it a meaning extends `routerPath`
  (rule 2 in D14, tested through the browser's history on reload, hash change and Back).
- Back depth kept in `history.state` rather than the router's own `__TSR_index`: the router does
  not number entries made by plain hash changes (links in note text), and entries recorded by the
  previous build keep working.
