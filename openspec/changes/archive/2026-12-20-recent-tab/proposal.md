# Proposal: recent-tab

## Why

Today's "Recently edited" list (the last 3 notes) duplicates the sidebar's Recent list on desktop and feels out of place there. On a phone the sidebar does not exist, so Recent has no home except that list. Mason's call (card t_d33df9c8): the sidebar's list stays as is, Today drops its list everywhere, and phones get a Recent tab.

## What Changes

- Today no longer shows a "Recently edited" section, on any screen width.
- The bottom tab bar goes from 4 to 5 tabs: Today, Find, New, Recent, More. The Recent tab opens `#/recent`, a screen that lists the same notes, in the same order, as the sidebar's Recent list (one list, `recentNotes`, drawn by one shared `RecentList` component).
- The sidebar (1024px and above) is unchanged: same Recent list, same four area links. It does not gain a "Recent" area link, because it already shows the list.
- Recent has an empty state ("Nothing opened yet") for a device with no notes to list.
- Version bump is a separate card (this repo bumps in its own PR).

## Capabilities

### Modified Capabilities

- `app-shell`: "Phone navigation" (five tabs, 44px targets, fits 320px) and "Wide navigation" (the sidebar does not get the tab).
- `journal-today`: "Departures from the design on Today": the C11 scenario (Recently edited under the day) is replaced by its removal.

## Impact

- `apps/web/src/shell/{nav.ts,RecentList.tsx,RecentScreen.tsx,Sidebar.tsx,AppFrame.tsx}`, `apps/web/src/router.tsx`, `apps/web/src/components/icons.tsx` (a clock icon), `apps/web/src/journal/TodayScreen.tsx` (section and the `recent` prop removed).
- Tests: `AppShell.test.tsx`, `router.test.tsx`, new `e2e/recent-tab.spec.ts`; `e2e/screens.ts` gets a `recent` screen, which the shared a11y and header specs then cover; `e2e/list-rows.spec.ts` loses its Today row check.
- No API, data or token changes. `#/recent` typed on a wide screen shows the list in the main column (harmless; not linked there).
