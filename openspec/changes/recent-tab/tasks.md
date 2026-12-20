# Tasks

## 1. Shell

- [x] 1.1 `nav.ts`: `recent` route and a `tabOnly` flag on its metadata; Sidebar skips `tabOnly` entries.
- [x] 1.2 `RecentList.tsx` extracted from the Sidebar; the sidebar draws it.
- [x] 1.3 `RecentScreen.tsx` and the `recent` case in `AreaScreen`; `area('recent')` in the router; clock icon.

## 2. Today

- [x] 2.1 Remove the "Recently edited" section and the `recent` prop from `TodayScreen`/`TodayArea`.

## 3. Tests and docs

- [x] 3.1 Unit: tab bar, sidebar, Recent screen, empty state (`AppShell.test.tsx`); `#/recent` route (`router.test.tsx`).
- [x] 3.2 e2e: `recent-tab.spec.ts` (5 tabs fit at 320/375/390, same rows as the sidebar, Today has none, desktop unchanged); `recent` screen in `screens.ts`.
- [x] 3.3 Spec deltas; before/after screenshots in the PR.
