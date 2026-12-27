# Design

## Context

See `proposal.md` for the motivation and audit. All code references are to `origin/main` (2b395617). What shapes the approach:

- `noteQuery` (`api/queries.ts`) has `gcTime: 0`. `NoteScreen` turns its first data into `arrived` and `serverNote`; `TodayScreen` passes it to `useSectionEdit`. Draft classification, `baseRev` and section offsets all start there, so anything put in that cache can become an editing base.
- That cache also holds optimistic text with an old `rev` (`exitEditor`, `useSectionEdit.close`, `useSectionActions`).
- `withOfflineCache` marks device copies `fromCache`; `getNote` stays network-only for saves.
- The queue's replay uses the route context's `api`, not the shell's wrapped one, so a hook on writes belongs in `createApp`.
- The browser restores scroll by itself, and the router's own scroll listener is removed. A short loading page defeats the browser's restoration.
- `tasksQuery` already keeps its list for Query's default five minutes and refetches on mount. Only its first load has the double fallback.
- There is no error boundary, and `React.lazy` remembers a failed import.

## Goals / Non-Goals

**Goals:** make previews unable to reach an edit by construction, not by checks at each call site; use one timing implementation; leave saves, drafts, the queue and the offline cache untouched.

**Non-Goals:** a general cache layer, router loaders, moving full-text search to Query, previews of conflicts (`useConflict` keeps `gcTime: 0`).

## Decisions

### 1. A separate preview memory, not a longer `gcTime`

A new `PreviewMemory` (one per app, made in `createApp`) holds `{ note, scroll, leftAt }` by view: `note:<id>` or `day:<date>`. The `['note', id]` query keeps `gcTime: 0`.

This supersedes one line of the archived `refactor-query-router-decision.md` and D14, "no cached note shown first", for display only. "A note opened again loads again" still holds.

*Alternative:* `gcTime` of five minutes with `refetchOnMount: 'always'`. Less code, but the stale or optimistic entry would arrive as `noteLoad.data` and become `serverNote`, a draft comparison and a `baseRev`. Every present and future reader would need to check `isFetchedAfterMount`.

### 2. What is recorded, and when

- Only responses from a server GET are recorded, never `fromCache` copies and never `setQueryData` text.
- The entry is offered to the memory when the response arrives and finalised with scroll and `leftAt` when the screen is left. The five minutes count from leaving, so a long read does not use them up.
- Age uses the wall clock and is checked when read, since timers stop while iOS sleeps. A negative age counts as expired.
- Limits: 20 entries and 2,000,000 characters, least recently used dropped first; a single larger note is not kept.

### 3. Writes drop previews in the API wrapper

`withPreviewEviction(api, memory)` wraps the outermost API in `createApp`, so screens, Tasks and queue replay all pass through it. A write to a known note (save) drops the entries of every view with that note's file. Any other write (journal, create, link, undo, move, delete, resolve, restore, discard) clears everything. Clearing too much only costs a cold load.

Each write raises a generation number when it starts and again when it settles. A GET remembers the generation it started under and is not recorded if it changed. This covers reads that overlap a write, whichever answers last.

### 4. Rendering: `verified` or `preview`

Each screen derives `shown = verified ?? preview`. `verified` is today's query data, on today's paths. `preview` goes only to the renderers. Edit, section, move, delete, link, draft and `onLoaded` code keeps taking `verified`, and `preview` has its own type without the fields a save needs (`rev`), so passing it there fails to compile.

- The read body is one component with the same keys in both states, so an identical answer causes no remount.
- Until verified, note-writing controls keep their look for 200 ms, then show as waiting (`aria-disabled`). Used early, they do nothing but show "Checking for changes…". Intent is not queued: a heading may have moved.
- "Create from a missing link" rewrites the source note, so it waits too.

**No preview at all** when any of these holds, looked up before the first render: a stored or shell-held draft of the note or its file, a conflict, a save still out, an open subtopic composer with text for the day, `openInEdit` or `editOnOpen`. The cold path then runs exactly as today, including "never Read first when a draft waits". Quick Add's text does not count: it does not depend on the day's text.

**Today** looks up `day:<date>` on every render from the shown day, and needs `dayNodeOf(index)` to give the same note ID. With no index yet there is no preview. Queued cards always come from live queue state; a replay is a write, so it has already cleared the day's preview.

### 5. Outcome of the check

| Answer | Result |
| --- | --- |
| Same text and metadata | Verified in place, nothing moves |
| Different | Replaced, reading position kept (decision 6) |
| `fromCache` | Device copy shown with its indication, editing disabled, as today |
| 404 | Preview dropped, not-found state |
| Any other failure | Preview stays, "Could not check for changes." and Retry |

A preview already on screen does not vanish at five minutes; the limit applies when it is chosen. Requests are keyed by note ID and aborted on leave, so a late answer cannot reach another screen.

### 6. Scroll

- The position is followed from scroll events and frozen when navigation starts. Reading `scrollY` on unmount is too late: on Back, WebKit may already have applied the next entry's position.
- It is stored as the first visible heading plus an offset, with raw `scrollY` as fallback, because Safari has no dependable scroll anchoring.
- It is applied in a layout effect before paint, and checked once on the next frame in case the browser's own restoration ran after it.
- Any user scroll, touch or key cancels later adjustments. `?h=` and focus from Find take precedence, and the heading scroll runs once per navigation, not again when the answer arrives.
- `history.scrollRestoration` stays `auto`. The `never scrolls the window` test is narrowed to "the router never scrolls; only a restored preview does".

### 7. Find

The shell already keeps `FindState`. It gains a results snapshot: exact query, mode, chip, full-text groups with their `rev`, title rows shown, opened result, scroll, `leftAt`. `useFullText` accepts it as its starting state, skipping the debounce and "Searching…".

The check asks for the first page. Same `rev`: done. Different: load as many pages as were shown at the new `rev`, then swap them together. If `rev` changes again during that, start over once, then report a failed refresh. A new query, mode or address query discards the snapshot. The snapshot is outside `PreviewMemory` and there is only one.

### 8. Tasks

A small `TasksFrame` in the main chunk draws the header and owns `useQuery(tasksQuery(api))`, so code and list load in parallel. The lazy screen gets the result as a prop. Using a second observer instead would fetch twice, because of `refetchOnMount: 'always'`. The view and filters still reset on each visit, as `tasks` requires.

### 9. One wait clock

`useWait(active, key)` returns `quiet`, `placeholder` or `status` at 0, 200 and 2,000 ms from the start of `key`. The owner sits above any `Suspense`, so a fallback being swapped does not restart it. `Suspense` fallbacks render nothing themselves.

`Placeholder` variants (note, day, tasks, results, rows) are plain blocks in `bg-sunken` with a `border-border` edge that remains in forced colors. They are `aria-hidden`; the region carries `aria-busy`. One status element is always mounted and filled at 2 s, since a live region added with its text is often not read.

There is no minimum time, so content at 210 ms means a brief placeholder. This is accepted: delaying ready content is worse.

### 10. Lazy code that can fail and retry

`lazyWithRetry` wraps the existing dynamic imports with a local error boundary; Retry makes a new import. The caller keeps its content mounted until the code is ready: Read text under Edit, the section's own text under its pencil, both versions under Merge by hand. If a new deploy removed the chunk, the existing "new version" reload applies, with its hold on unsaved text.

### 11. Sync details

`useSync` also exposes the details query's state (`checking`, `failed`, `known`). Settings and `NotSyncedScreen` use it for their text. `deriveStatus` and the status chip do not change.

## Risks / Trade-offs

- [Old text is visible briefly] → It is read-only, always checked, at most five minutes old, and labelled when the check fails.
- [Controls ignore a tap in the first moments] → The reason is shown at once; today there is no control at all during that time.
- [Scroll differs between WebKit and Chromium] → E2E on both, for Back and for reopening, with a changed and an unchanged answer.
- [A new write method forgets to drop previews] → A test lists the write methods of `NotesApi` and fails on one that is not classified.
- [Main chunk grows] → Placeholders are a few elements each; the bundle budget check applies, with an allowance file only if needed.
- [Clash with changes in flight in the same files] → Implement from fresh `origin/main`, in the phases of `tasks.md`.

## Migration Plan

No stored data changes, so there is nothing to migrate. Rolling back is a plain revert. Phases can ship separately: the wait clock and Tasks, local feedback and sync, previews, then Find.
