# Decision: settings-tab-and-sidebar-title

Classification: `user-facing` (navigation label and icon, a new setting; Mason's request 2026-12-21, card t_a88a80d6)

## Context

The fifth tab is "More" with a three-line icon. The sidebar header is the fixed word "Notes" (C37). Mason wants the tab called "Settings" and the sidebar title editable from it.

## Decisions

Fixed by the chief of staff in the card body (reversible; a contradiction is flagged, not reopened). The dev bot checked each against the code and spec and found no contradiction: the proposal artifacts and this record were committed together, so both read the same revision. (Orca is not in this flow: the pilot's Orca-free path has no second coordinator agent, so the "joint" verdict is the card's decisions plus the dev bot's check against code, spec and tests. Disposition: `proceed`.)

1. Label "Settings", gear icon replacing the `more` icon. Route key `settings`; `#/more` redirects to `#/settings` (address rewritten in place, no history entry), so bookmarks and installed-PWA links keep working. Screen heading "Settings".
2. **Scope change (Mason via CoS, 2026-12-21, mid-build): the title is shared across devices and kept by the server.** This supersedes the card's "per-device localStorage, no API change". Server: `<DATA_DIR>/settings.json` (not the notes repo or notesDir), temp file plus rename, `GET /api/settings` and `PUT /api/settings` with `{ sidebarTitle: string | null }`; server validation trims, cuts at 40 whole characters, maps blank to null, answers 400 for non-strings, extra fields or a body over 1,000 characters. Fastify's own schema validation coerces types, so the body is checked by hand. The existing mutating routes have no origin or CSRF check of their own; this route follows the same convention and additionally takes only a JSON body (a cross-site form post is refused with 415, and a cross-origin JSON post needs a preflight). It works while notes writes are disabled (it is not a git write). Web: the device keeps the last known title in `localStorage` (`orp-sidebar-title`) as a read cache; the server's value wins on open, back online and return to the app; a save is applied at once, then sent, and rolled back with a message if it fails. Offline the field is disabled with "Connect to change" and the edit is not queued.
3. No pre-paint script. The theme needs one because `data-theme` styles the page before React runs. The sidebar exists only after React renders, and the cached title is read synchronously on its first render (`useSyncExternalStore`), so a device that has seen the title paints it at once. A device that has never seen it (a fresh browser) paints "Notes" until the server's answer arrives, usually within the first request; that one-time swap is the price of not blocking first paint on the network.
4. Edit UI: a "Sidebar title" field in a new Settings "Sidebar" section; save on blur or Enter; Reset button (disabled at the default). No inline editing in the sidebar. `maxLength` on the field is 40; the saved value is normalised again on read, so a hand-edited or over-long stored value is safe.
5. Spec: C37 amended (title is the user's title; "Notes" by default, never the app's name by default). Because the tab name changes, "More" in the app-shell, sync-and-conflict and deployment requirements moves to "Settings"; the scenario named "Theme from More" keeps its name, since the validator requires a MODIFIED requirement to carry the existing scenario names.
6. Earlier per-slice screenshot sets (batch3 to batch13 and the theme-family sets) are dated records of those slices and show the old tab. They are not regenerated; the harness scripts and `e2e/screens.ts` now use `#/settings`, and `docs/screenshots/settings-tab/` holds the before and after captures for this change.
7. Two older decision-only changes (`fix-done-list-checkbox`, `unify-today-note-styling`) failed `openspec validate --all` on main (no delta specs). They get `.openspec.yaml` with `skip_specs: true` so the command is green. No spec content changes.
8. Version 0.7.0 (minor): main is 0.4.4 and open PRs hold 0.5.0, 0.5.1 and 0.6.0.

## Acceptance criteria

- AC1: The phone tab bar and the sidebar both show "Settings" with a gear icon (never "More"); the Settings screen heading is "Settings".
- AC2: `#/more` (with or without a query) opens Settings and the address becomes `#/settings`, with no extra history entry; other addresses starting `#/more` (for example `#/morex`) are not rewritten.
- AC3: Saving a title in Settings (blur or Enter) changes the sidebar header at once, and it is still there after a reload.
- AC4: A blank or whitespace-only value, or Reset, restores "Notes" and removes the stored key.
- AC5: A title is trimmed, capped at 40 characters, shown as plain text (markup not parsed), and a long title wraps inside the 17rem sidebar with no horizontal overflow.
- AC6: With no saved title the sidebar reads "Notes" and never the app's name (C37 default).
- AC7: `openspec validate --all` passes and the change amends C37 and the nav-label requirements.
- AC9: The title is shared: set in one browser context, a fresh context with empty storage shows the same title; the server stores it in a file under the data directory and nothing in the notes repository; it validates (string or null only, trim, 40 characters, blank is the default) and works with notes writes disabled.
- AC10: Offline, the sidebar still shows the last known title and the field and Reset are disabled with "Connect to change"; a refused or unreachable save restores the previous title with a message.
- AC8: CI is green on the PR head (lint, typecheck, unit, e2e, conformance, hygiene, contrast, docker-build, web-shell); version bumped to 0.7.0.

## Test plan

| AC | Verification |
|---|---|
| AC1 | `AppShell.test.tsx` "has a tab bar with Today, Find, New, Tasks and Settings", "draws the Settings tab as a gear in the tab bar and the sidebar", "the sidebar links ... Settings"; `nav` tests on `ROUTES`, `SCREEN_TITLES`; `e2e/shell-header.spec.ts` "C04: the Settings tab is a gear"; `e2e/tasks-tab.spec.ts` tab names; `e2e/a11y.spec.ts` tab order including Settings. |
| AC2 | `router.test.tsx` "old More link ... opens Settings and the address becomes ..." (both forms), "only the exact #/more address is rewritten", `parseRoute('#/more?x=1')`, `routerPath` table rows; `e2e/sidebar-rail.spec.ts` "the old #/more address opens Settings with the address rewritten" at 1024 and 1280. |
| AC3 | `AppShell.test.tsx` "the sidebar title is the one set on Settings: it changes at once, survives a remount ..."; `e2e/sidebar-rail.spec.ts` "a title set on Settings heads the sidebar at once, survives a reload ...". |
| AC4 | The same two tests (blank and Reset steps); `sidebar-title.test.ts` "removes the key when blank or the default is saved". |
| AC5 | `sidebar-title.test.ts` (trim, 40 whole characters, markup untouched, hand-edited and throwing storage); `AppShell.test.tsx` "a title is plain text" and "trimmed and cut at 40 characters"; e2e long-title wrap check (title inside the rail, no horizontal scroll). |
| AC6 | `AppShell.test.tsx` "C37: the sidebar is titled "Notes", not the app name"; `e2e/sidebar-rail.spec.ts` same title at 1024 and 1280. |
| AC7 | `openspec validate --all` output on the PR head (19 of 19). |
| AC9 | `apps/api/test/settings-api.test.ts` (GET/PUT, file under the data dir, shared by a second server reading the file, 400 table, form post refused, notes repo untouched, writes disabled, atomic write, hand-edited file); `e2e/sidebar-rail.spec.ts` "the title is the server's: set in one browser context, a fresh one (empty storage) shows it"; capture `docs/screenshots/settings-tab/after/sidebar-1280-custom.png` taken in a fresh context. |
| AC10 | `sidebar-title.test.ts` "shared with the server" (refresh keeps the copy when unreachable, save rolls back offline and refused, refresh during a save); `SettingsScreen.test.tsx` "Sidebar title (shared with the server)"; the same e2e (browser offline: field disabled, hint, title still shown). |
| AC8 | `gh pr checks` on the exact head; the version line in `package.json`. |

Classification `user-facing`: QA pass is the e2e walk above plus the before and after captures in `docs/screenshots/settings-tab/` (tab bar at 390px, sidebar at 1280px with a custom title).

## Multi Review, round 1 (head d5e1df2, five Claude lenses, then Moderator tiering by the dev bot)

- Correctness: PASS. Test quality: one surviving mutant (the pre-slice `trim`): fixed with a padded-input case on both the web and API normalizers. A11y/UX: (1) a natively disabled input is skipped by Tab: declined, because the card's decision is "disable the field with a short hint" and the reason is also plain text on the screen, so it is not hidden; (2) "Settings" is the longest tab label: checked, `tasks-tab.spec.ts` "the 5 tabs fit at 320px, 375px, 390px" passes. Conventions: two stale "More" comments fixed; the renamed requirements also have rewritten bodies (the RENAMED entries are the titles, the MODIFIED blocks carry the new text), noted here for the archive reader. Security: the temp file was `.settings.<pid>.tmp` written with plain `w`, so a pre-planted symlink would be followed. Fixed: a random name and the exclusive `wx` flag, with a regression test that plants a symlink at the old name.
- Also from the full e2e run: `bundle-size.spec.ts` allows the entry chunk 2 KB over a sum of per-feature allowances; this change adds ~1.4 KB gz, so it gets its own `SETTINGS_TAB_GZ` allowance (1,500 B) like the Tasks tab did. `smoke.spec.ts` "End-to-end smoke" fails the same way on main on this machine (checked on an untouched main build), so it is not from this change.
