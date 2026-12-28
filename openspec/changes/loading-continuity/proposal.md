# Proposal

## Why

Going back to something just read shows a loading line instead of the content. Today and Note drop their data when they close, Tasks shows two loading lines in a row with no header under the first, and Find searches again and loses its pages and scroll position. Elsewhere, bare "Loading…" text appears at once, moves the layout, and does not tell a slow request from a failed one.

Audit of `origin/main` (2b395617):

| Where | Today |
| --- | --- |
| Note, Today | The note query has `gcTime: 0`, so every return starts at "Loading note…" or "Loading…". Intentional: `refactor-query-router-decision.md`, "no stale note first". |
| Tasks | "Loading tasks…" (code) without a header, then "Loading…" (data) under one. |
| Find | Query, mode and chip are kept. Full-text results, "Show more" pages and scroll are not. |
| Editor, pickers, move, queue, conflict | Text replaces the content, or nothing shows at all while code loads. |
| Sync details | "Not loaded yet" and "could not be loaded" look the same (dashes, or "could not reach the server"). |

## What Changes

- Returning to the same note or the same journal day within five minutes shows the last server copy at once, at its scroll position, read-only. Every return still asks the server.
- Editing, drafts and saves never start from that preview. It is never used for a note with unsettled local text, or for another day.
- Previews live in bounded memory for the session only. The app's own writes drop them.
- **Supersedes one archived decision, for previews only**: "no cached note is shown first". `gcTime: 0` on the note query stays, and so does the rule that only a fresh read is an editing base.
- Find returns to the exact query, mode, chip, loaded pages and scroll position.
- The Tasks header stays in place from the first frame, with one wait below it instead of two.
- One timing rule for waits: nothing visible under 200 ms, then a static themed placeholder in the shape of the content, then a specific status after 2 s, with no minimum display time.
- Feedback stays next to what is waiting in the editor, pickers, move sheet, queue, conflict view and "Show more".
- Sync details tell "checking" from "could not check".

Out of scope: previews across reloads, prefetching, offline cache changes, keeping Tasks' view or filters after leaving, new sync states, server changes.

## Capabilities

### New Capabilities

- `session-preview`: read-only previews of recently viewed notes and journal days, with their limits, revalidation, scroll and safety rules.
- `loading-feedback`: when and how a wait is shown, placeholders, local feedback, failure and accessibility.

### Modified Capabilities

- `search`: Find restores its results, pages and scroll on return.
- `tasks`: the Tasks header is stable while code and data load.
- `sync-and-conflict`: sync details separate checking from a failed check.

## Impact

- Web app only (`apps/web/src`): `api/queries.ts`, `shell/AppFrame.tsx`, `journal/`, `read/`, `search/`, `tasks/`, `editor/`, `move/`, `moc/`, `offline/QueueScreen.tsx`, `sync/`.
- Tests: Vitest, and Playwright in WebKit and Chromium with fast, slow and failing responses.
- No new dependency, no API change, no change to stored drafts, the queue or IndexedDB.
