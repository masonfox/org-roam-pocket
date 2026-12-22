# Proposal

## Why

On a desktop the way to a note is: leave the page, open Find, type, pick. A quick search box that opens over the current page (Cmd or Ctrl-K, or the sidebar's search field) jumps to a note without leaving the page. The sidebar's search field already looks like that box; today it is a link to Find, and Find is also a sidebar entry, so the same thing is offered twice.

## What Changes

- At 1024px and above, Cmd or Ctrl-K, or `/` (when focus is not in an editable field), opens a centered quick search box over a dimmed page. The sidebar's "Search notes…" field opens it too and shows the shortcut (⌘K on Apple platforms, Ctrl K elsewhere).
- The box searches titles and aliases with the same ranking as Find, shows Recent for an empty query, up to eight rows, a pinned "Search full text for “x”" row, and "Create note “x”" only when nothing matches (disabled offline). Enter opens the highlighted row; Esc or a click on the dimmed page closes the box and returns focus.
- Find accepts a query and a mode in its address (`#/find?q=<query>&mode=text`), so the full-text row lands on Find's Full text with the query.
- At 768 to 1023px the same keys go to Find and focus its field (no box). Below 768px nothing changes, except that tapping the Find tab while already on Find focuses its field.
- Find leaves the sidebar's area list (the search field replaces it). The tab bar keeps Find.
- In the editor Mod-k stays Insert link; the box never takes a key from an editable field.
- Accessibility: a combobox over one listbox (`aria-activedescendant`), a native modal `<dialog>` (focus trap, inert page), a polite result-count announcement, a forced-colors outline on the highlighted row, 44px controls.

## Capabilities

### Modified Capabilities
- `app-shell`: Wide navigation (sidebar areas and its search field); new Search shortcut requirement.
- `search`: new Quick search and Find address query requirements.

## Impact

- `apps/web/src/shell/` (`QuickSearch.tsx`, `quick-search.ts`, `find-field.ts`, `Sidebar.tsx`, `TabBar.tsx`, `AppShell.tsx`, `AppFrame.tsx`, `nav.ts`), `apps/web/src/router.tsx`, `apps/web/src/components/SearchField.tsx`, tests, e2e, screenshots and docs.
- Non-goals: a type filter in the box (decided no), Cmd/Ctrl-Enter to open in the background, a second chord for the editor, remembering the last query, any change to Find's own screen or to the index and API.
- Design: variant A of `t_793a560d`, approved by Mason on 2026-12-21.
