# Proposal: settings-reorg

## Why

Settings grew one section at a time. Appearance comes first, and its eleven tall theme tiles (two columns, six rows) push Sync below the fold on a 390px phone. What people come for (sync status and Sync now) should come first, the theme picker should be one tap away on phones, and the whole screen should be compact on a desktop. Mason approved the redesign mockup on 2026-12-22.

## What Changes

Built as three stacked layers.

- **L1, compact theme tiles.** Three columns on phones, four at 1024px and above, a smaller preview, equal tile heights, the checkmark on the preview so it never narrows the label. The radio group, names, preview test ids and previews are unchanged. The Settings screen is otherwise unchanged.
- **L2, phone root and sub-screens.** Below 1024px Settings opens on a status card (status, last synced, Sync now) and grouped rows (Display, Data, About). Appearance, Sidebar title, Sync details and Offline copy are sub-screens at `#/settings/appearance`, `#/settings/sidebar`, `#/settings/sync` and `#/settings/offline`, each with a "Settings" back link.
- **L3, desktop single page.** At 1024px and above Settings is one page with a sticky section nav (Sync, Appearance, Sidebar, Offline, About); `#/settings/<section>` scrolls to and focuses that section.

Out of scope: sync behaviour, the settings API, theme tokens and palettes, the tab bar and sidebar navigation, and any new setting.

## Capabilities

### Modified Capabilities

- `app-shell`: "Settings tab" (where the settings live); added "Compact theme tiles", "Settings on phones" and "Settings on wide screens".

`theming-and-tokens` names the families the picker offers and their order, not the tile grid, so it does not change.

## Impact

- `apps/web/src/theme/ThemeSwitcher.tsx`, `apps/web/src/app.css` (L1); `shell/screens/SettingsScreen.tsx`, `router.tsx` (L2, L3).
- Tests: `ThemeSwitcher.test.tsx`, `SettingsScreen.test.tsx`, router tests, `e2e/theme-picker.spec.ts`, a new `e2e/settings-reorg-shots.spec.ts`.
- Screenshots: `docs/screenshots/settings-reorg/<layer>/`.
- Ordering: `app-shell`'s "Settings tab" requirement reaches the main specs when `settings-tab-and-sidebar-title` is archived; that archive must land before this change is archived.
