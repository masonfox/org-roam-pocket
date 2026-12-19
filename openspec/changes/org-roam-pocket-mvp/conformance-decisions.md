# UI conformance decisions (2026-12-17)

A UI conformance audit compared the shipped app (main at Batch 13) with the design document, page by page. The audit report and the design document are private and are not in this repository; finding ids C01 to C40 refer to that report. This file records, for the findings that change or confirm the specs, what was decided, which conformance batch carries any code, and which spec records it, so the change can be archived without the specs contradicting the app.

Batches B1 to B6 are the planned conformance pull requests that follow this one. "Spec only" means the shipped behaviour is kept and only the spec changes. The change MUST NOT be archived until batches B2 to B5 (the C01, C16, C24, C28 and C32 items) have merged, otherwise the archived specs would contradict the app. Design pages are cited by number (pNN). Cited decision lines were checked on this base (55ab55a).

## Kept as shipped (design superseded)

Each of these is a "Departures from the design" scenario in the spec named.

| Finding | Design page | Decision | Batch | Spec touched |
| --- | --- | --- | --- | --- |
| C06 | p01 | Keep the Today eyebrow naming the day (`TODAY` on today, `JOURNAL` on other days) instead of one journal label on every day. `batch9-decision.md:155-156` | Spec only | `specs/journal-today/spec.md` |
| C07 | p01, p02, p19 | Keep the segmented day stepper with 44px items, the calendar button and the quiet "Open as note" instead of an inline text stepper. `batch9-decision.md:260-266`, `:459` (Q122) | Spec only | `specs/journal-today/spec.md` |
| C09 | p01 | Keep a quiet edit pencil and add plus on every heading instead of one add action per top-level topic. `batch9-decision.md:249-259`; "Edit a heading in place" | Spec only | `specs/journal-today/spec.md` |
| C10 | p18, p19 | Keep the heading hierarchy that these pages propose, on Today and in the read view; the earlier heading style is superseded. `batch9-decision.md:218-234` | Spec only | `specs/journal-today/spec.md` |
| C11 | p01, p02 | Keep the "Recently edited" list under the day on Today. `batch9-decision.md:428` (Q110) | Spec only | `specs/journal-today/spec.md` |
| C15 | p03 | Keep the offline notice as plain muted text with no box or icon, plus "Editing needs a connection." `batch11-decision.md:71-74` | Spec only | `specs/offline-queue/spec.md` |
| C19 | p04 | Keep the shared segmented control for Titles and Full text instead of underline tabs. `batch5-decision.md:128` | Spec only | `specs/search/spec.md` |
| C23 | p05 | Keep `Sort: name` as a static label, since name is the only sort. `batch5-decision.md:85`, `review-decisions-4-7.md:34` (Q14) | Spec only | `specs/search/spec.md` |
| C27 | p07 | Keep `· linked from N` in the meta line under the title. `decision.md:117`, `review-decisions-4-7.md:21-22` | Spec only | `specs/read-view/spec.md` |
| C29 | p07, p08 | Keep the 20px body indent on phones so margin stars are not clipped. `batch9-decision.md:227-229` (the audit cited 226-227; the padding sentence is on 228-229) | Spec only | `specs/read-view/spec.md` |

## Mason's decisions (2026-12-17)

| Finding | Decision | Batch | Spec touched |
| --- | --- | --- | --- |
| C01 | Drop the phone title bar. The eyebrow and the display title name the screen, and the status indicator sits on the eyebrow row. `batch10-decision.md:27-28` ("indicator in the header") stays true, with the eyebrow row as the screen's header. | B3 | `specs/app-shell/spec.md` (Phone navigation) |
| C16 | Show each queued entry on Today as a card with a dashed 1px `--status-queued` border (existing token, no new colour); a queued topic's title uses the display serif like other titles. | B4 | `specs/offline-queue/spec.md` (Queue new journal text) |
| C24 | On a Find no-match, "Create note" is the primary action and "Search full text" the secondary one. | B2 | `specs/search/spec.md` (No results) |
| C28 | "Link to MOC" and "Choose a different MOC" move into a "…" overflow menu in the note header. "Add a note to this map" stays inline on MOCs as a quiet accent action (C30). | B3 | `specs/read-view/spec.md` (Note header, MOC read view) |
| C32 | In Edit, hide the read header; Done and the Read/Edit toggle stay. Folding the `:PROPERTIES:` drawer and abbreviating `id:` targets (4 characters plus "…", display only) is phase 2, task 15.4, specified first because it interacts with the ID lock. | B5 (read header); phase 2 (folding; editor link underline, 15.5) | `specs/note-editor/spec.md` (two new requirements); `tasks.md` 15.4, 15.5 |
| C36 | The conflict view keeps "Keep mine" as the primary action. This is a recorded exception to the design, which makes "Merge by hand" primary. B5 moves the actions into the design's bottom dock with "Keep mine" in the full-width primary place. | None (already shipped); B5 (dock layout) | `specs/sync-and-conflict/spec.md` (Conflict view) |
| C38 | Labels stay at 11px; no change. | None | `specs/theming-and-tokens/spec.md` (Type scale) |

## Other spec fix

- `specs/app-shell/spec.md` (Phone navigation) said Today had an "Add to today" floating action. It now names the "Add to today…" composer and its Add button pinned above the tab bar, matching `specs/journal-today/spec.md` (Today screen) and `batch9-decision.md:266-274`.
- `specs/sync-and-conflict/spec.md` (One status vocabulary) said Saved is the 6px dot only, the same everywhere. It now makes one exception for C37 (B6): in the desktop sidebar footer Saved also reads "All changes saved". The scenario "Saved is quiet" says the same. This amends `decision.md:98` (item 8), which is left as written.

The other audit findings (visual drift to fix in B1 to B6) need no spec change and are not listed here.

## Amendment: Saved is muted green (t_490eefee)

- `--status-saved` was warm gray (light #6B6862, sepia #6A5B42, dark #A09C94), which read as idle or disabled even when everything was synced. It is now a muted green in every theme: light #37704A, sepia #33663F, dark #7FB88B. `specs/sync-and-conflict/spec.md` (One status vocabulary, "Saved is quiet") and the token blocks in `design.md` say the same. Saved stays a 6px filled dot, so state still does not rest on colour alone, and the sidebar "All changes saved" exception (C37) is unchanged. Contrast is checked by `check-contrast.py` at 4.5:1 against surface, raised and sunken.
