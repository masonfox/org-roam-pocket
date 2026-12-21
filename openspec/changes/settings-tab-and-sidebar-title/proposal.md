# Proposal: settings-tab-and-sidebar-title

## Why

Mason's ask (2026-12-21, card t_a88a80d6): the fifth tab should read "Settings" instead of "More", and the sidebar's header, today the fixed word "Notes", should be something he can change, from the Settings screen.

## What Changes

- The fifth phone tab and the sidebar entry read "Settings" and draw a gear (replacing the three-line "More" icon). The route is `settings` (`#/settings`); the screen heading is "Settings". `#/more` keeps working: it opens Settings and the address bar is rewritten to `#/settings`, so bookmarks and installed-PWA links survive.
- A "Sidebar title" text field on Settings (new "Sidebar" section) sets the sidebar header. Shared across devices: the server keeps it (scope change from Mason, 2026-12-21; the card first said per-device). A new small settings store, `<DATA_DIR>/settings.json`, written atomically and never in the notes repo; `GET /api/settings` and `PUT /api/settings` (`{ sidebarTitle: string | null }`, validated on the server too). Unset or blank means "Notes". Trimmed, at most 40 characters, plain text, wraps in the rail. Saves on blur or Enter; Reset restores "Notes". The app reads the server's value on open, when back online and on returning to it (the server wins). Each device keeps a copy of the last title in `localStorage` (`orp-sidebar-title`), read on the sidebar's first render, so there is no "Notes" flash and it still shows offline. The sidebar changes at once on save. Offline, the field and Reset are disabled ("Connect to change"); the edit is not queued.
- No inline editing in the sidebar.
- Spec wording that said "More" moves to "Settings" (app-shell, sync-and-conflict, deployment). The C37 title is now "Notes" by default and user-configurable; still never the app's name by default.

## Capabilities

### New Capabilities

- `app-shell`: "Sidebar title setting".

### Modified Capabilities

- `app-shell`: "Phone navigation", "Wide navigation" (Sidebar C37 scenario), "More tab" renamed "Settings tab", "Build identity in More" renamed "Build identity in Settings".
- `sync-and-conflict`: "Credentials stay out of sight" names Settings, not More.
- `deployment`: "Read-only fallback" names Settings, not More.

## Impact

- `apps/web/src/shell/{nav.ts,Sidebar.tsx,AppFrame.tsx,sidebar-title.ts}`, `shell/screens/MoreScreen.tsx` renamed `SettingsScreen.tsx`, `router.tsx`, `components/icons.tsx` (a gear replaces `more`).
- Tests: `AppShell.test.tsx`, `router.test.tsx`, `sidebar-title.test.ts`, `SettingsScreen.test.tsx`, `sync-screens.test.tsx`, `test/{offline-queue,sync-flow}.test.tsx`; e2e `sidebar-rail`, `shell-header`, `a11y`, `screens`, `tasks-tab`, `smoke`, `theme-*`.
- Docs and screenshots: new `docs/screenshots/settings-tab/` (before and after, tab bar at 390px, sidebar at 1280px); the harness scripts point at `#/settings`. Earlier per-slice screenshot sets are dated records of those slices and are not regenerated.
- Version: minor bump (changed behaviour).
- API: `apps/api/src/settings.ts` (new), `server.ts` (two routes, `settings` dep), `main.ts` (file under DATA_DIR), `index.ts`; web `api/client.ts` (`getSettings`, `saveSidebarTitle`).
- Deployment: the title lives in the data volume next to `cache/` and `conflicts/`; a data volume without write access means a save answers 500 and the app shows "nothing changed".
- Out of scope: editing it from the sidebar, queueing an offline edit, other settings, renaming the app, a document-title change, a push to open tabs (another device sees a change on its next open, return or reconnect).
