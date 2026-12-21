# Decision: cmdk-quick-search

Classification: `user-facing` (new overlay, shortcuts, sidebar change; Mason's request, card t_e92d0bcf)

## Context

Desktop users reach a note by leaving the page for Find. The sidebar's "Search notes…" field was a link to Find, and Find was also a sidebar entry. Mason approved variant A (a centered quick search box, 640px, over a dimmed page) from the mockup card t_793a560d on 2026-12-21, with five defaults, and asked for it to be built as drawn.

## Joint proposal review

- Reviewed baseline: this change's `proposal.md`, `tasks.md` and delta specs at the first commit of this branch (base `origin/main` 36dbfd4, 0.4.4), against the approved design (`~/.hermes/cache/qa/cmdk-search/decisions-v1.md`) and the card text.
- Author (dev bot, `dev`): proceed. The design gate was already passed by Mason, so scope, non-goals and acceptance criteria are taken from the card. Independent verdicts come from the Multi Review lenses (correctness, test quality, accessibility, conventions) pinned to the PR head; this build ran Orca-free (pilot ledger t_69f43e21), so there is no second coordinator. This is recorded as a departure from the "joint proposal verdict" step: the review of the proposal and the code happens together at Multi Review, and the card's chief of staff checks the result.
- Disposition: `proceed`.

## Decisions

1. **Native modal `<dialog>`** (as the link picker's Sheet) for the box: the page behind becomes inert, focus stays inside, Esc is the `cancel` event. Tab is also wrapped explicitly so the trap holds in every browser. The dialog is removed from the page on close instead of `close()`d, so a note, Find or New that took focus keeps it; a dismissal (Esc, scrim) returns focus to the opener after the dialog is gone (the page is inert while it is open).
2. **Combobox over one listbox**: the field has `role=combobox`, `aria-controls`, `aria-activedescendant`; every row, including the pinned "Search full text" and "Create note" rows, is an `option` of one listbox (the last row is `position: sticky` at the bottom of the scrolling list, so it stays visible and there is one `aria-controls` target). Rows are not buttons: focus stays in the field, and a mouse press does not move it.
3. **Rows**: Recent and title results are capped at eight (`QUICK_MAX_ROWS`); with more matches the header reads "Top 8 of N". The mouse does not move the highlight. The highlighted row has a sunken fill, a 3px accent bar and a ↵ mark, plus a 2px outline in forced colors.
4. **Find takes `#/find?q=<query>&mode=text`** (route search, validated, 1,000 characters). `FindRouteScreen` moves the query into Find's kept state and replaces the address with `#/find`, so Back and reload do not bring a stale query back; the query reaches Find as a new mount (it renders nothing for the one frame in which the query is taken in). The quick search's full-text row navigates to it.
5. **Shortcuts** live in `AppFrame` (one `keydown` listener) with the rules in `quick-search.ts` (`shortcutTarget`, unit-tested): Cmd/Ctrl-K without Alt or Shift, or `/` without Cmd, Ctrl or Alt; ignored when the target is an input, textarea, select or any `contenteditable` (the note editor), when an input method is composing, when the event was already prevented, or when another `<dialog open>` exists. Width comes from `matchMedia` at the key press (1024 and 768 as the app's breakpoints). At 768 to 1023px the key goes to Find (focus its field if Find is showing, else navigate; Find focuses its field as it opens). The open box closes if the window shrinks below 1024px.
6. **Sidebar**: the search field is a `<button>` (with `aria-haspopup="dialog"` and `aria-keyshortcuts`) and shows ⌘K on Apple platforms, Ctrl K elsewhere (`aria-hidden`, so its name stays "Search notes…"). `NAV_ITEMS` is unchanged; the sidebar filters out `find`, the tab bar keeps it.
7. **Tab bar**: tapping the current Find tab focuses Find's field and still runs the navigation (so a non-canonical address becomes `#/find` as before).
8. **Version 0.8.0.** The card says 0.7.0, but open PR #98 (settings tab, `0.7.0`) claims it as well as #92 (0.5.0), #94 (0.5.1) and #96 (0.6.0); main is 0.4.4. The next free minor is 0.8.0. Re-checked before handoff.
9. **Screenshots**: new `docs/screenshots/cmdk-search/` (1440 and 1024, Light and Dark, the committed states; `CMDK_ALL=1` for the QA set) and `docs/screenshots/batch5/` Find 1280px captures regenerated (they show the sidebar, which lost Find). Older per-batch captures that show the old sidebar (batch 3 shell, other 1280px frames) are historical and not regenerated. The prototype's `orp-cmdk` gate, variants B and C and the before/after-only frames are dropped; its fixtures became `fixtures/quick-search/`.
10. **Non-goals kept**: no type chips, no remembered query, no background-open chord, no second editor chord.

## Acceptance criteria

- AC1: At 1024px and wider Cmd-K, Ctrl-K or `/` (focus not in an editable field) and the sidebar's search field open a centered box about 640px wide near the top over a dimmed, inert page; it opens empty on Recent (the sidebar's Recent notes, at most eight) with the first row highlighted, with the field focused.
- AC2: The shortcut does not open the box from an editable field (Find's field, the note editor), and in the editor Mod-k is still Insert link. It does not open over another dialog.
- AC3: The box searches titles and aliases with `titleSearch`'s ranking, shows at most eight title rows ("Top 8 of N" over more), an alias row says "aka <alias>", the arrow keys wrap, Enter opens the highlighted note, a click opens a row, and the mouse does not move the highlight.
- AC4: The pinned last row "Search full text for “x”" opens Find on Full text with the query (Find accepts `#/find?q=&mode=text`) and the address ends as `#/find`.
- AC5: "Create note “x”" shows only when nothing matches, opens `#/new?title=x`, and is disabled with its reason offline; offline the box shows "From cache · updated …".
- AC6: Esc or a click on the dimmed page closes the box and returns focus to where it was; the box always opens empty; a footer lists ↑↓ Navigate, ↵ Open, Esc Close; there are no type chips.
- AC7: The sidebar field shows ⌘K or Ctrl K; Find is not in the sidebar's area list and is in the tab bar.
- AC8: At 768 to 1023px Cmd-K and `/` go to Find with its field focused and show no box; below 768px they do nothing; tapping the Find tab while on Find focuses the field.
- AC9: Accessibility: combobox and listbox with `aria-activedescendant`, a modal dialog with a focus trap, a polite result-count announcement, a forced-colors outline on the highlighted row, 44px targets (rows 56px), axe clean in Light and Dark.
- AC10: Specs `search` and `app-shell`, docs and committed screenshots are updated; version above main and every open PR; lint, typecheck, unit tests, e2e and hygiene pass on the PR head.

## Test plan

| AC | Verification |
|---|---|
| AC1 | `QuickSearch.test.tsx` › "Cmd-K opens a modal box with the field focused, empty, on Recent" and "Ctrl-K and "/" open it too"; `e2e/quick-search.spec.ts` › "Cmd/Ctrl-K opens the box, focused, empty, on Recent; Esc closes and focus returns" (640px, near the top) and "the box and the sidebar field work at 1024px / 1440px"; "the page behind is inert and Tab stays inside the box" (`:modal`). |
| AC2 | `QuickSearch.test.tsx` › "does not open from an editable field", "shortcutTarget: ignores an editor (contenteditable), a modifier it does not use and composition" (including another open dialog); `e2e/quick-search.spec.ts` › "Find's own field keeps Cmd-K and `/`" and "in the editor Mod-k is still Insert link and the box never opens". |
| AC3 | `QuickSearch.test.tsx` › "ranks with titleSearch; the first row is selected; Enter opens it", "finds a note by alias…", "arrow keys wrap…", "the mouse does not move the selection; a click opens the row", "at most eight title rows, headed "Top 8 of N"…"; `e2e/quick-search.spec.ts` › "Enter opens the highlighted note", "finds an alias, wraps with the arrows, and points at the row with aria-activedescendant", "more than eight matches…". |
| AC4 | `QuickSearch.test.tsx` › "Search full text opens Find on Full text with the query, and the address is a plain #/find"; `router.test.tsx` › "#/find?q=<query>&mode=text starts Find on that query in Full text, then leaves a plain #/find" and the `routerPath` rows for `#/find?q=…`; `e2e/quick-search.spec.ts` › "Search full text opens Find on Full text with the query". |
| AC5 | `QuickSearch.test.tsx` › "Create note shows only when nothing matches, and opens New with the query as title", "offline: Create note is disabled and says why; Enter on it does nothing; the cache is labelled"; `e2e/quick-search.spec.ts` › "Create note shows only with no match, and opens New with the title", "offline: Create note is disabled and says why; From cache is shown". |
| AC6 | `QuickSearch.test.tsx` › "Esc closes and returns focus to where it was", "a click on the scrim closes it and returns focus; a click inside does not", "always opens empty", "closes when the window shrinks below 1024px"; `e2e/quick-search.spec.ts` › "Cmd/Ctrl-K opens…; Esc closes and focus returns", "the sidebar field opens the box…; a click on the dimmed page closes it", "always opens empty". Footer and no chips: screenshots `docs/screenshots/cmdk-search/A-03-…` (reviewed against the approved frames, below). |
| AC7 | `AppShell.test.tsx` › "the sidebar links Today, New note, Tasks and More; Find is its search field, and the tab bar keeps Find", "C37: the sidebar search is a pill field that opens the quick search and shows the shortcut" (Ctrl K in jsdom); `e2e/quick-search.spec.ts` › "the tab bar has Find and the sidebar does not", "the sidebar field opens the box and shows the shortcut" (⌘K or Ctrl K); `links.test.tsx` (sidebar and tab bar link behaviour). Manual on a Mac: the hint reads ⌘K (captured in `A-01-rest-*`). |
| AC8 | `QuickSearch.test.tsx` › "768 to 1023px: Cmd-K and "/" go to Find…", "below 768px: nothing changes", "tapping the Find tab while on Find focuses the field"; `e2e/quick-search.spec.ts` › "at 800px Cmd-K and `/` go to Find…", "at 390px nothing happens, and the Find tab on Find focuses the field". |
| AC9 | `QuickSearch.test.tsx` › "is a combobox over one listbox, pointing at the selected option", "keeps Tab inside the box", "announces the result count in a polite status region…", "draws the selected row so it survives forced colors…"; `e2e/quick-search.spec.ts` › "axe and 44px targets in the open box (light, 1280) and (dark, 1280)", "forced colors: the highlighted row is outlined…" (Chromium `forcedColors: 'active'`), "a polite status line announces the count; reduced motion is respected". Manual screen-reader pass: not run (no screen reader in this environment); see Open items. |
| AC10 | CI jobs on the PR head (lint, typecheck, unit, e2e, contrast, hygiene); `openspec validate cmdk-quick-search --strict` (warnings only: long requirement text); the `package.json` version line (0.8.0). |

## Open items

- A real screen-reader pass (VoiceOver, NVDA) was not run: the ARIA pattern is checked by role queries, `aria-activedescendant` assertions, axe and the status text, not by a speech engine.
- PR #98 (settings tab and sidebar title, 0.7.0) edits `Sidebar.tsx`, `nav.ts`, `router.tsx`, `AppFrame.tsx` and their tests, as this change does; whichever merges second will need a rebase and a version re-check.
- The pre-existing historical screenshots that show Find in the sidebar (batch 3 shell, other 1280px frames) were not regenerated.
