# Tasks

## 1. Address and shell

- [x] 1.1 `#/find?q=<query>&mode=text`: `validateFindSearch`, the router's `/find` route, `routerPath`, `FindRouteScreen` (takes the query into Find's state and replaces the address)
- [x] 1.2 Sidebar: the search field is a button with the shortcut hint; Find leaves the sidebar's areas (the tab bar keeps it); `AppShell` passes `onOpenSearch`
- [x] 1.3 TabBar: tapping Find while on Find focuses its field

## 2. Quick search

- [x] 2.1 `quick-search.ts`: results (Recent, titles and aliases, cap, full-text row, Create only on no match), announcement text, shortcut rules by width
- [x] 2.2 `QuickSearch.tsx`: native modal `<dialog>`, combobox and listbox, wrap-around arrows, Enter, Esc and scrim with focus return, Tab trap, announcement, forced-colors outline, offline Create and From cache
- [x] 2.3 `SearchField`: `inputProps` for the combobox attributes
- [x] 2.4 `AppFrame`: the shortcut listener (overlay at 1024px and wider, Find at 768 to 1023px), the box and its hand-offs

## 3. Verification

- [x] 3.1 Unit and component tests (`QuickSearch.test.tsx`, `router.test.tsx`, `AppShell.test.tsx`, `links.test.tsx`)
- [x] 3.2 Playwright e2e: shortcut, editable fields, editor Mod-k, Enter, full-text hand-off, Create, widths, tab bar against sidebar, accessibility checks
- [x] 3.3 Specs (`search`, `app-shell`), docs, screenshots (`screenshots-cmdk.ts`) and QA captures
- [x] 3.4 Version bump above main and every open PR
