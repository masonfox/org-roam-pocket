## Notes for the implementer

Each numbered group is one PR, merged bottom-up one at a time (no stacked PRs). Every user-facing PR: Multi Review on its own diff, QA pass, root version bump per repo convention, docs updated, and no real note data in fixtures or screenshots (use the `ride-count` fixture block). `palettes.json` in this change folder is the starting palette file; move it, do not retype it. Design decisions D1 to D11 are in `design.md`.

## 1. Token pipeline (PR 1, no UI change)

- [x] 1.1 Move `palettes.json` to `apps/web/src/styles/palettes.json` and write `scripts/gen-themes.mjs` (no new dependencies) that emits `themes.generated.css` (one `[data-theme]` block per half: palette tokens, derived toast and `--pill-shadow` per D7, `color-scheme`) and `themes.generated.ts` (dependency-free registry: families, labels, half ids, `colorScheme`, surface hex). Add `npm run tokens`.
  Evidence: `palettes.json` moved (git mv) to `apps/web/src/styles/`; added one top-level key `enabledPhase` (0) that the registry reads, so no family is offered before PR 5 while the CSS holds all 18 halves. `scripts/gen-themes.mjs` (no deps) writes `themes.generated.css` (18 blocks of 30 tokens each) and `themes.generated.ts`; `npm run tokens`; `scripts/gen-themes.test.ts`.
- [x] 1.2 Pocket stays in `tokens.css`; add `@import` of the generated CSS; add the `--syn-*` aliases to Light, Sepia and Dark (D2) and the Tailwind `text-syn-*` / `bg-syn-*` mappings in `tailwind-theme.css`; move pocket's `color-scheme` into its blocks and delete the `app.css` theme list.
  Evidence: `tokens.css` `@import`s the generated CSS, has `color-scheme` and the six `--syn-*` aliases in Light, Sepia and Dark; `text-syn-*`/`bg-syn-*` in `tailwind-theme.css`; the `app.css` theme list is gone.
- [x] 1.3 Extend `no-color-literals` and `eslint.config.js` from one `TOKEN_FILE` to a list (`tokens.css` plus the two generated files). Add a hygiene check that regenerates in memory and fails on drift.
  Evidence: `TOKEN_FILES` (three files) in `eslint.config.js`, covered in `lint-colors.test.ts`; the `theme-drift` rule in `scripts/hygiene.ts` (`checkThemeDrift`), tested in `scripts/gen-themes.test.ts`.
- [x] 1.4 `check-contrast.py`: tier map (strict = light, sepia, dark; floor = every themed half), floor rules (ink 4.5:1; status 3:1; on-accent over accent 3:1), `info` lines for the rest (including on-accent between 3:1 and 4.5:1), toast pairs strict everywhere, syntax tokens strict for pocket, unclassified block fails, parse both CSS files. Extend `contrast.test.ts` with the cases in D5. `npm run contrast` and the CI `contrast` job keep their names.
  Evidence: `check-contrast.py` strict (3) and floor (18) tiers, unclassified and missing blocks fail, toast pairs strict everywhere; `npm run contrast` prints `3 strict and 18 floor theme(s) checked, 0 failure(s)`; D5 cases in `apps/web/test/contrast.test.ts`.
- [x] 1.5 Add the single `theme-color` meta to `index.html` and have the prepaint script set it from the registry; `applyTheme` keeps it in sync (D6). The registry holds pocket only until PR 5.
  Evidence: one `theme-color` meta in `index.html`; the pre-paint script sets it from the registry (or on arrival, via a MutationObserver, since the script runs before the parser reaches the meta); `applyTheme` keeps it in sync; tests in `prepaint.test.ts`. Registry holds pocket only (`enabledPhase` 0).
- [x] 1.6 Verify: contrast prints the strict pairs for pocket plus `syn-*` and exits 0; lint, typecheck, unit, hygiene, e2e and web-shell stay green; a one-line note in the PR that nothing visible changed.
  Evidence: see the PR (CI on the exact head) and `apps/web/e2e/pocket-themes-unchanged.spec.ts`, which compares the computed value of every pre-existing token, `color-scheme` and the page colors for Light, Sepia and Dark with a baseline captured from the pre-pipeline build. Nothing visible changed except the browser-chrome tint now following the theme (task 1.5).

## 2. Two-axis state and picker (PR 2)

- [x] 2.1 `theme.ts`: `Appearance`, `FamilyId`, `resolveTheme(appearance, family, prefersDark)`, `readAppearance/readFamily`, `writeAppearance/writeFamily`, legacy `orp-theme` migration (D3), Sepia fallback to `dark`. Keep the old exports only where other modules still import them, then remove.
  Evidence: `theme.ts` exports `Appearance`, `FamilyId`, `resolveTheme(appearance, family, prefersDark)`, `readPrefs`/`readAppearance`/`readFamily`, `writeAppearance`/`writeFamily` and the legacy migration; Sepia with Dark falls back to `dark`. The old `ThemeSetting` exports are removed (nothing else imported them); `THEME_STORAGE_KEY` became `LEGACY_THEME_KEY`. Tests: `theme.test.ts`.
- [x] 2.2 `prepaint.ts`: new ES5 script reading both keys, in-memory migration, family id whitelist from the registry, `theme-color`; extend `prepaint.test.ts` to compare it with `theme.ts` over the full family × appearance × OS table.
  Evidence: `prepaint.ts` is a new ES5 script reading both keys, migrating in memory (a pure read), with the family whitelist embedded from the registry, and setting `theme-color`. `prepaint.test.ts` runs it over every family x appearance x OS value against `resolveTheme`, plus every legacy value, bad values, throwing storage and an ES5 check.
- [x] 2.3 `ThemeProvider.tsx`: both settings, persists migrated keys on first mount, follows the OS only while Appearance is System, updates `data-theme` and `theme-color`.
  Evidence: `ThemeProvider.tsx` holds both settings, saves migrated keys on first mount (leaving `orp-theme` alone), follows the OS only while Appearance is System, and updates `data-theme` and `theme-color`; `previewTheme(family)` serves the tiles. Tests: `ThemeSwitcher.test.tsx` (provider section).
- [x] 2.4 `ThemeSwitcher.tsx` and `MoreScreen.tsx`: Appearance `SegmentedControl` and the family tile radio group (D11) with Pocket and Sepia tiles; tiles set `data-theme` on their preview and use tokens only; Sepia tile text "Sepia (light only)"; 44px targets; selected marker not color-only.
  Evidence: `ThemeSwitcher.tsx` renders the Appearance `SegmentedControl` and the tile radiogroup (native radios); `MoreScreen.tsx` shows both with the light-only note. Tiles preview through `data-theme`, use tokens only, are at least 44px, and mark the selected one with a checkmark and a 2px outline. The Sepia tile reads "Sepia (light only)".
- [x] 2.5 Tests: resolution table, migration table, bad stored values, storage throwing, tile preview follows Appearance, keyboard and radio semantics; e2e: More picker at phone width in the 3 pocket themes with axe clean, and a reload test per legacy value.
  Evidence: unit: `theme.test.ts` (resolution, migration table, bad values, throwing storage), `prepaint.test.ts`, `ThemeSwitcher.test.tsx` (previews follow Appearance, keyboard and radio semantics). e2e: `e2e/theme-picker.spec.ts` (More picker at 390px in Light, Sepia and Dark with axe clean, a reload per legacy value, no flash with every script blocked, System following the OS, the Sepia/Dark fallback).
- [x] 2.6 Update `app-shell` docs and the More-tab screenshots.
  Evidence: README feature line updated; before and after More-tab screenshots at 390 and 1280px in `docs/screenshots/theme-families-2/` (captured by `e2e/theme-picker-shots.spec.ts`, fixture data only). The `app-shell` spec delta already describes the picker; no other doc describes the old four-way switch.

## 3. Highlighting in the read view (PR 3)

- [ ] 3.1 Inventory and measure first: add `@codemirror/legacy-modes`, build, and record per-language gz sizes in the PR. Fix the allow-list (read-view spec) to what fits the budget in D8 (entry chunk plus under 2 KB; all modes under 30 KB gz); drop a language rather than raise the budget.
- [ ] 3.2 `src/highlight/`: allow-list loaders (lazy `import()`), `highlight(code, lang)` returning runs, tag-to-token map (D8), size cap, plain fallback on any failure.
- [ ] 3.3 `read/OrgView.tsx`: render plain text first, upgrade to token spans with `text-syn-*` classes; `textContent` unchanged; italic comments.
- [ ] 3.4 Tests: runs per language fixture (`emacs-lisp`, `sh`, `python` at least), text invariance, unknown language, `text`/`example`, over-cap block, loader failure, offline (service-worker precache contains the language chunks).
- [ ] 3.5 e2e and screenshots: an `emacs-lisp` fixture block in Light, Sepia, Dark; axe clean (pocket syntax is AA).

## 4. Highlighting in the editor (PR 4)

- [ ] 4.1 `editor/org-language.ts`: delegate the body of an allow-listed `src` block to the language's stream parser, keeping its state in `OrgLineState`; unknown language stays one `code` token. Update `orgHighlightStyle` to map tags to `var(--syn-*)`.
- [ ] 4.2 "Unworkable" means one of: the nested parser's state cannot be carried in `OrgLineState` across edits without corrupting the org tokenizer's own state (a failing tokenizer test that survives one fix attempt), or the 4.3 latency budget cannot be met at the size cap. Then stop, record the finding and the read-view-only fallback in `decision.md`, and shrink the note-editor spec delta and AC11 to match before merging.
- [ ] 4.3 Tests: tokenizer cases (state carries across lines, block end resets, nested `#+end_src` text), no change to text, selection or undo; a tokenizer benchmark at the 200-line / 20 KB cap with a median added cost under 8 ms per edited line, recorded in the PR; e2e: type in a block, theme switch while editing keeps the cursor.

## 5. Tier 1 palettes (PR 5): Gruvbox, GitHub, Catppuccin, Nord

- [ ] 5.1 Enable the four families in `palettes.json` (phase 1 entries) and regenerate; registry and picker show 4 new tiles (8 halves).
- [ ] 5.2 Contrast: every half passes the floor tier (ink, status and on-accent over accent); the lifted tokens match `floorLifted` (Gruvbox Light queued; Nord Snow saved, queued, conflict; Nord error; Catppuccin Latte saved, queued, conflict).
- [ ] 5.3 `e2e/theme-families.spec.ts`: for every themed half, Today with a source block, read view with an `emacs-lisp` block, and More with the picker; assert `data-theme`, `color-scheme`, `theme-color`; one screenshot per half; axe with `color-contrast` off for themed halves (D10).
- [ ] 5.4 Device check list for Mason (iPhone, installed app): status bar on a dark half, tile labels, System switching at dusk.

## 6. Tier 2 palettes (PR 6): Solarized, Tokyo Night, Rosé Pine, Everforest

- [ ] 6.1 Enable the four families and regenerate. Floor-lifted tokens per the sheet: Solarized Light ink, saved, queued; Solarized Dark ink, saving, conflict, error; Tokyo Night Day saving, error; Rosé Pine Dawn saved, queued, conflict; Everforest Light saved, saving, queued, conflict, error.
- [ ] 6.2 Contrast passes; extend `theme-families.spec.ts` to the new halves; screenshots.

## 7. Modus and wrap-up (PR 7)

- [ ] 7.1 Enable Modus (Operandi, Vivendi): no lifted tokens; position it as the high-contrast choice in the tile caption or docs.
- [ ] 7.2 Refresh docs and screenshots for the full picker; list the future non-goals (custom themes, Dracula, Material) in the docs.
- [ ] 7.3 Final check: contrast prints both tiers across all 21 blocks, and the full e2e matrix plus `theme-families.spec.ts` are green.
