# Quick search screenshots (`cmdk-quick-search`)

These are **harness captures, not device captures**: Playwright Chromium against the built app
served by `vite preview`, with `/api` proxied to the real API (`buildApp`, `NotesRepo`,
`ServedIndex`, an in-memory SQLite FTS5 store) over a local bare remote seeded from
`fixtures/quick-search/` (invented garden notes only). Regenerate with `npm run screenshots` (script:
`apps/web/scripts/screenshots-cmdk.ts`; `CMDK_ALL=1` captures every state, `CMDK_OUT=<dir>` writes
elsewhere). Keyboard states are real key presses (Cmd-K, typing, arrows, Enter). The clock is fixed at
2026-12-14 09:30, reduced motion is on, the theme is the saved setting. Offline frames set the browser
offline with the clock two hours past the index build ("updated 2 hours ago").

Files are `A-<state>-<width>-<theme>.png` at 1440 and 1024px, Light and Dark:

| State                        | Shows                                                                                                           |
| ---------------------------- | --------------------------------------------------------------------------------------------------------------- |
| `01-rest`                    | Sidebar at rest: the "Search notes…" field with ⌘K, no Find in the area list                                    |
| `02-empty-recent`            | The box opened empty: Recent, first row highlighted                                                             |
| `03-results-mix`             | `garden`: eight title rows (types, an alias, a truncated long title), the pinned "Search full text" row, footer |
| `07-no-match`                | `worm bin`: no title matches, "Search full text" and "Create note"                                              |
| `08b-offline-no-match`       | Offline: Create note disabled with "Creating notes needs a connection."                                         |
| `10-before-full-text`        | `garden`, ↑ wrapped to the pinned "Search full text" row                                                        |
| `11-after-full-text-in-find` | After Enter: Find on Full text with `garden`                                                                    |

Also: `A-01-rest-ctrl-hint-1440-light.png` (Ctrl K off Apple platforms), `tablet-800-cmdk-goes-to-find-light.png`
(Cmd-K at 800px goes to Find with its field focused, no box) and `mobile-390-find-focused-{light,dark}.png`
(tapping Find while on Find focuses the field).
