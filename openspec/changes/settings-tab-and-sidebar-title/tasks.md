## 1. Settings tab

- [x] 1.1 Route key `settings`, label "Settings", gear icon in place of `more`; `MoreScreen` becomes `SettingsScreen`
- [x] 1.2 `#/more` opens Settings and the address becomes `#/settings` (in place)
- [x] 1.3 Tests and harness scripts follow the rename (unit, e2e, screenshot scripts, comments, docs)

## 2. Sidebar title

- [x] 2.1 `sidebar-title.ts`: key, default, normalize (trim, 40 characters), device copy, live hook, refresh and save against the server
- [x] 2.2 Sidebar renders the saved title as text, wrapping in the rail
- [x] 2.3 Settings "Sidebar title" field: save on blur or Enter, Reset
- [x] 2.4 Unit, component and e2e tests (set, reload, blank, cap, plain text, long wrap, shared across contexts, offline)

- [x] 2.5 Server: `settings.ts` store (atomic file under DATA_DIR), `GET`/`PUT /api/settings`, validation, API tests

## 3. Spec, docs, release

- [x] 3.1 Spec delta (app-shell, sync-and-conflict, deployment) validates with `openspec validate --all`
- [x] 3.2 Before/after captures under `docs/screenshots/settings-tab/`
- [x] 3.3 Version bump (minor)
- [ ] 3.4 After the PR merges: `openspec archive settings-tab-and-sidebar-title`
