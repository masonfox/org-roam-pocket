## Context

State of the code at `d5a0de8` (0.2.5), read for this change:

- `apps/web/src/styles/tokens.css`: one block per theme (`:root, [data-theme="light"]`, `sepia`, `dark`) with 8 surface/ink tokens, 5 status, 7 org, 3 toast, one `--pill-shadow`. `tailwind-theme.css` maps utilities to them. `app.css` sets `color-scheme` per theme.
- `src/theme/`: `theme.ts` (setting `system|light|sepia|dark`, key `orp-theme`), `prepaint.ts` (ES5 inline script injected first in `<head>` by Vite, mirrors `theme.ts`), `ThemeProvider.tsx`, `ThemeSwitcher.tsx` (one `SegmentedControl`, used in More).
- `styles/check-contrast.py` parses `tokens.css`, hard-codes `THEMES = (light, sepia, dark)` and one minimum per token; `npm run contrast` is the CI `contrast` job; `apps/web/test/contrast.test.ts` tests the script.
- ESLint `no-color-literals` allows hex only in the single `TOKEN_FILE` (`eslint.config.js`).
- Source blocks today: the read view (`read/OrgView.tsx`, `case 'src'`) renders `<pre data-lang=…><code>{text}</code></pre>` in `text-ink` on `bg-sunken`. No highlighting. The editor (`editor/org-language.ts`) is a line tokenizer over `StreamLanguage`; the body of a `src` block is one `code` token with no per-language colors. Dependencies already present: `@codemirror/language`, `@lezer/highlight`.
- `#+begin_src` languages seen in fixtures: `text` (11), `emacs-lisp` (4), `org` (3), `sh` (2), `python` (2), `elisp` (1). Real notes will add more; the long tail is expected.
- Browser chrome: `index.html` has no `theme-color` meta; `manifest.webmanifest` has a static `theme_color` and `background_color` of `#F8F7F4`; `apple-mobile-web-app-status-bar-style` is `default`.
- The service worker precaches every file the build emits (`sw-plugin.ts`), so lazy chunks are available offline with no extra work.

Mason's five decisions (2026-12-19) are fixed inputs; this design records what dev proposes for the open items and flags where the facts stretch a decision.

## Goals / Non-goals

Goals: ship 18 themed halves in three phases without regressing pocket's AA guarantee for its own themes; keep one `data-theme` attribute and one token block per theme; keep first paint flash-free; make the contrast check enforce something real for both tiers.

Non-goals: see proposal (custom themes, Dracula, Material, layout themes, extra grammars).

## Decisions

### D1. Theme ids and `data-theme` values

Pocket keeps its current ids: `light`, `sepia`, `dark`. This avoids churn in e2e specs, tests, `color-scheme` rules and every `data-theme="…"` selector that exists today. New halves use `<family>-<half>` with half `light` or `dark`: `gruvbox-dark`, `catppuccin-light` (Latte), `catppuccin-dark` (Mocha), `nord-light` (Snow), `nord-dark`, `tokyo-night-light` (Day), `rose-pine-light` (Dawn), `modus-light` (Operandi), and so on. The id is uniform even where the palette has its own half name (Latte, Mocha, Snow, Day, Dawn, Operandi, Vivendi); the picker label shows the family name, and the tile caption may show the half name.

Families: `pocket` (halves `light`, `dark`), `sepia` (light `sepia`; no dark half, falls back to `dark`), `gruvbox`, `github`, `catppuccin`, `nord`, `solarized`, `tokyo-night`, `rose-pine`, `everforest`, `modus`. Default family is `pocket`.

Alternative considered: rename pocket's to `pocket-light`/`pocket-dark`. Rejected: no gain, wide churn, and the contrast script's tier list would still need a mapping.

### D2. Token naming

No renames. The concept sheet used short names (`--saved`, `--todo`); the implementation maps them to pocket's real names (`--status-saved`, `--org-todo`, …). `palettes.json` already uses the real names. New tokens are exactly the six from decision 4: `--syn-keyword`, `--syn-string`, `--syn-function`, `--syn-number`, `--syn-type`, `--syn-comment`, plus Tailwind mappings (`text-syn-keyword`, …) in `tailwind-theme.css`. `--org-star` stays an alias of `--org-meta` for pocket's three (unchanged) and takes its own published value in themed blocks, as in the sheet.

Each themed block also declares `color-scheme: light|dark` itself (generated), and the `app.css` rule that lists themes is deleted. Pocket's blocks keep theirs via `app.css` until the migration task moves them into the block too, so no theme is ever without one.

Pocket's derived syntax tokens are aliases of org tokens (decision 4): keyword = `--org-todo`, string = `--org-date`, function = `--org-link`, number = `--status-conflict`, type = `--status-queued`, comment = `--muted`. The check script already resolves `var()` aliases, so they are covered by the strict tier with no new values to maintain.

### D3. Resolution, storage and migration

Two keys: `orp-appearance` (`system|light|dark`, default `system`) and `orp-theme-family` (default `pocket`). Resolution, shared by `theme.ts` and the prepaint script:

```
half  = appearance === 'system' ? (prefersDark ? 'dark' : 'light') : appearance
theme = family.halves[half] ?? 'dark'    // only sepia lacks a half; 'dark' is pocket's dark id
```

`sepia` has the single half `light → sepia`; its `dark` lookup is missing and falls back to the literal id `dark` (pocket Dark). An unknown family id resolves to `pocket`; an unknown appearance resolves to `system`.

Migration from `orp-theme`, evaluated only when neither new key exists: `light|dark` → family `pocket` + that appearance; `sepia` → family `sepia` + appearance `light`; `system` or anything else → defaults. The prepaint script evaluates this in memory on every load without writing (it must stay a pure read); `ThemeProvider` persists the new keys on first mount and then leaves `orp-theme` alone. Leaving the old key is deliberate: it makes a rollback to the previous build read the setting it expects, and costs a few bytes. New keys win whenever present.

Behavior change, intentional and covered by decision 3: Sepia + System now follows the OS (Sepia by day, pocket Dark at night). Before, an explicit Sepia stayed Sepia. A migrated `sepia` user keeps constant Sepia because migration writes appearance `light`, not `system`.

The shared registry (family ids, half ids) lives in a dependency-free module so `vite.config.ts` can load it natively to build the ES5 prepaint script, as today. The script may embed a small id table (about 11 families); it must not import.

### D4. Palette source and generated CSS (recommendation: generate)

`palettes.json` (in this change; moves to `apps/web/src/styles/palettes.json`) holds the 18 themed halves with real token names. A node script `scripts/gen-themes.mjs` (no new deps) writes, from it:

- `apps/web/src/styles/themes.generated.css`: one `[data-theme="<id>"]` block per half, every token including derived toast and shadow tokens (D7) and `color-scheme`.
- `apps/web/src/styles/themes.generated.ts`: a dependency-free registry (families, labels, half ids, `colorScheme`, and the `surface` hex per theme for `theme-color`, D6).

`tokens.css` keeps pocket's three blocks hand-authored (they carry design provenance comments, `[PDF]`/`[PROPOSED]`) and `@import`s the generated CSS. Both generated files are committed. A `hygiene` assertion regenerates into memory and fails on drift, so the JSON stays the single source and the generated files can't be hand-edited. `no-color-literals` is extended from one `TOKEN_FILE` to a list of three files (`tokens.css` and the two generated ones); nothing else may hold a literal.

Why generate rather than hand-write 18 more blocks: 18 blocks × about 30 tokens is 500+ hex values to keep consistent by hand, and the same data is needed in TS (registry, `theme-color`). Why not generate pocket's three too: they are the AA baseline with written provenance; churning them gains nothing and risks the strict tier. The cost is one more build step; `npm run tokens` runs it and the `typecheck`/`lint` jobs run it first.

Alternative considered: hand-written blocks in `tokens.css` plus a hex table in TS. Rejected for the duplicate-data drift risk.

Custom/imported themes remain a non-goal; the JSON shape (id → token map) is the same shape such an import would need.

### D5. Contrast: two tiers

`check-contrast.py` gains an explicit tier map, read from the same parse of `tokens.css` plus `themes.generated.css`:

- **Strict tier**: exactly `light`, `sepia`, `dark`. Today's rules unchanged (ink 7:1, muted/accent/status/org 4.5:1, org meta and star 3:1, on-accent 4.5:1, toast pairs), plus `syn-*` ≥ 4.5:1 on `sunken` (code blocks paint on `sunken`) and on `surface`/`raised`.
- **Floor tier**: every other theme. Fails when `ink` < 4.5:1 on `surface`, `raised` or `sunken`, or when any of `status-saved|saving|queued|conflict|error` < 3:1 on any of the three, or when `on-accent` over `accent` < 3:1. Everything else is printed as `info` with its ratio and never fails (so a regression in a published color is visible in the CI log, but not blocking). Pocket-authored derived tokens that are not part of any published palette (`toast-*`, D7) stay strict in every theme, because we wrote them and they are cheap to get right.
- **Unclassified themes fail**: a `data-theme` block in either file that is in neither tier is an error, so adding a palette cannot silently skip the check. The strict list is asserted in `contrast.test.ts`, so a pocket theme can't be demoted to the floor.
- **Self-test**: `contrast.test.ts` gains cases for a floor theme with ink at 4.49 (fails), a status color at 2.99 (fails), an `on-accent` over `accent` at 2.99 (fails) and at 3.41 (passes, printed `info`), a low-contrast org color in a floor theme (passes, printed `info`), and an unclassified block (fails).

Verified on the concept sheet's values (`palettes.json`, script in the t_b2f3dbab run): all 18 halves pass the floor as listed, including `on-accent` over `accent` at 3:1 (lowest Everforest Light 3.13; recomputed in t_d23e2f66, 0 failures); the lifted tokens are the ones the sheet names.

### D6. `theme-color`, `color-scheme`, PWA

- `color-scheme`: declared inside each generated block (D2), so form controls and scrollbars follow the half.
- `<meta name="theme-color">`: one element, added to `index.html` with pocket Light's surface. The prepaint script sets its `content` from the registry's per-theme `surface` hex, and `applyTheme` keeps it in sync. That covers Safari's tab/address-bar tint and Android Chrome. No second `media`-attributed meta: with seven families and a manual override, `prefers-color-scheme` media tags would disagree with the chosen theme.
- `manifest.webmanifest` `theme_color`/`background_color`: stay `#F8F7F4`. A manifest is static and read at install, so it cannot follow a runtime theme. It only affects the install splash and some Android task-switcher chrome; this is accepted and listed in Risks.
- iOS standalone status bar: `apple-mobile-web-app-status-bar-style` stays `default`. Following dark themes there would need `black-translucent` plus top safe-area padding on every screen, which is a layout change outside this change. Recorded as a known limitation: on a dark theme in the installed app, the iOS status bar can be a light strip. A device check in the tier-1 task decides whether a follow-up card is needed.

### D7. Derived tokens the sheet does not cover

The sheet maps 26 tokens per half. Pocket also has `--toast-surface/ink/accent` and `--pill-shadow`. Proposal, applied by the generator so each themed block is complete:

- Toasts stay dark in every theme (existing requirement). Light halves reuse pocket Light's toast triple (`#1F1F1E`, `#F4F2ED`, `#8DA9F0`); dark halves reuse pocket Dark's (`#383734`, `#F4F2ED`, `#A9BEF5`). They are neutral, already pass the strict toast pairs (ink 7:1, accent 4.5:1), and need no per-palette work. Tinting toasts from each palette was checked and rejected: using the half's `border` as the toast surface fails the strict pairs in 8 of 9 dark halves (toast ink 4.0 to 6.4 against the 7:1 minimum, toast accent 2.5 to 4.3 against 4.5), so each would need a hand override. `palettes.json` may carry an optional per-half `toast` override later; none is needed now. The check holds the toast pairs strict in every theme.
- `--pill-shadow`: dark halves use pocket Dark's value; light halves use pocket Light's. Shadows are black-based, so no per-palette tint.

### D8. Syntax highlighting approach

Decision 4 asked dev to inspect how source blocks render and pick an approach. Findings are in Context: the read view paints plain text and the editor has no per-language colors, so this is net-new in both.

Candidates:

1. **Shiki / highlight.js / Prism.** Largest grammar coverage, but whole-language bundles (hundreds of KB for Shiki's engine and grammars; highlight.js core ≈ 25 KB gz plus languages) for a long-tail feature, and none integrate with CodeMirror's editor.
2. **`@codemirror/legacy-modes` (recommended).** Each language is a small standalone stream-parser module (commonlisp, shell, python, javascript, json, yaml, clojure, sql, … ) loaded lazily with dynamic `import()`. They are the same parsers CodeMirror uses, so one allow-list serves the read view and the editor. Colors come from `@lezer/highlight` tags, which the project already ships.
3. **Own tokenizer.** Smallest and no dependency, but each language is hand-maintained and Emacs Lisp (the most common non-text block) needs real handling anyway.

Choice: option 2, behind one module `src/highlight/` with: an allow-list mapping org language names to a loader (`emacs-lisp`, `elisp`, `lisp`, `scheme`, `clojure` → a Lisp-family mode; `sh`, `bash`, `shell`, `zsh` → shell; `python`; `js`/`javascript`/`ts`/`typescript`; `json`; `yaml`; `css`; `html`/`xml`; `sql`; others added by one line), a `highlight(code, lang)` that returns `[{text, tag}]` runs, and a tag → token map:

| Token | lezer tags |
| --- | --- |
| `--syn-keyword` | keyword, controlKeyword, definitionKeyword, modifier, operatorKeyword |
| `--syn-string` | string, regexp, special(string) |
| `--syn-function` | function(variableName), function(propertyName), definition(function(variableName)) |
| `--syn-number` | number, bool, null, atom |
| `--syn-type` | typeName, className, namespace |
| `--syn-comment` | comment, lineComment, blockComment (italic) |
| default | `--ink` |

Rules: an unknown, empty or `text`/`example` language renders exactly as today (plain ink; no loader runs); a load failure (offline before the chunk is cached cannot happen, since the SW precaches every emitted file) falls back to plain ink; a block over a size cap (200 lines, 20 KB) is not highlighted; the plain text is always rendered first and highlighting upgrades it, so the first paint and the copy/select text never change; highlighting never alters text, only adds `<span class>` wrappers (a test compares `textContent` before and after).

Bundle: the entry chunk takes only the small `highlight()` wrapper and tag map (target < 2 KB gz); each language chunk is lazy. Target for all allow-listed modes together is under 30 KB gz in the precache and nothing else in the entry. The first task measures (`vite build` size report) and records the real numbers in `tasks.md`/the PR; if a language blows the budget it is dropped from the allow-list rather than the budget raised. Figures here are estimates, not measurements; no dependency was installed to produce them.

Read view: `<pre><code>` content becomes token spans with classes (`text-syn-*` utilities). Editor: the org line tokenizer's `code` token for the body of a `src` block delegates each line to the language's stream parser, with that parser's state kept in `OrgLineState`. A block with an unknown language stays one `code` token. If delegating inside the existing `StreamLanguage` proves unworkable in the editor task, the fallback is read-view-only highlighting and the editor's `src` bodies stay ink; that decision is made and logged in `decision.md` by the task, not left implicit. The editor's `HighlightStyle` maps the same tags to `var(--syn-*)`.

Colors are per theme through the tokens; there is no runtime color computation.

### D9. Phasing into PR-sized tasks

Palettes are data once the pipeline exists, so the visible launch slices are small. Merge order is bottom-up, one PR at a time (stacked PRs fail the gate).

| PR | Slice | Visible change |
| --- | --- | --- |
| 1 | Token pipeline: `palettes.json`, generator, generated CSS/TS (empty family set, or pocket-only registry), `syn-*` tokens for pocket's three, two-tier contrast and tests, lint exemption, `theme-color` meta, `color-scheme` in blocks | Source-block colors do not appear yet; no UI change |
| 2 | Two-axis state and picker: `orp-appearance` + `orp-theme-family`, migration, prepaint, `ThemeProvider`, Appearance control + family tiles with Pocket and Sepia, More tab, tests, docs | Picker changes; same three themes |
| 3 | Highlighting in the read view (`src/highlight/`, allow-list, size budget) | Source blocks gain color in all three pocket themes |
| 4 | Highlighting in the editor | Editor `src` bodies gain color |
| 5 | Tier 1 palettes: Gruvbox, GitHub, Catppuccin, Nord + `theme-families.spec.ts` e2e + screenshots | 4 families (8 halves) |
| 6 | Tier 2 palettes: Solarized, Tokyo Night, Rosé Pine, Everforest | 4 more families |
| 7 | Modus (high-contrast slot) + docs and screenshots refresh | 1 more family |

PRs 3 and 4 only need the pipeline (PR 1) and can merge before or after PR 2; they are ordered here so users see colors in the three existing themes before new palettes arrive. PR 5 needs PRs 1, 2 and 3 (so a new theme's code blocks are never uncolored). If Mason wants themes sooner, PRs 3 and 4 slide after PR 5/6 without touching the rest.

Each user-facing PR bumps the root version per repo convention and carries its own Multi Review and QA pass.

### D10. Test shape

Unit: resolution table (every family × appearance × OS preference), migration table (every old value), prepaint parity with `theme.ts` (the existing `prepaint.test.ts` pattern, extended), generator output and drift, highlight runs and `textContent` invariance, tag → token map, the two-tier script cases (D5).

E2E: the existing 3-theme × 3-device matrix stays as is for pocket (it is expensive and pocket is the design baseline). One new `theme-families.spec.ts` runs every themed half through: Today with a source block, read view with an `emacs-lisp` block, More with the picker; it asserts `data-theme`, `color-scheme`, the `theme-color` meta, and takes one screenshot per half. axe runs on themed halves with the `color-contrast` rule disabled, because authentic palettes fail it by design (decision 1); the unit-level floor and the strict tier replace it. axe's other rules stay on. The on-accent floor row (3:1) does not let the rule come back for buttons: axe `color-contrast` enforces 4.5:1 for normal-size text (3:1 only for large text, 18.66px bold or 24px), and 7 halves sit under 4.5:1 on `on-accent` over `accent`, so it would fail those by design. A scoped re-enable on primary buttons only for the 11 halves at or above 4.5:1 is possible but is not specified: it adds a per-half exception list that drifts, for a pair the unit floor already guards at 3:1. Primary buttons are therefore checked by the contrast script, not axe. Pocket keeps full axe including contrast.

### D11. Picker design

`ThemeSwitcher` becomes two controls in More: an `Appearance` `SegmentedControl` (System, Light, Dark) and a `Theme` group of tiles. Each tile is a `radio` in a `radiogroup` (name = family label, `aria-checked`), at least 44px, and previews the half currently in effect by setting `data-theme` on the tile's preview element so it reads the real tokens (surface, ink, muted bar, accent bar, border) with no color literals. The Sepia tile is labelled "Sepia (light only)"; with Dark in effect it previews pocket Dark. Applying is instant. The tile grid reflows with width (2 columns at phone width) and the selected tile is marked by more than color (checkmark plus a 2px accent outline).

## Risks and flags

- **Authentic palettes fail axe `color-contrast` by design.** Handled by D10 (rule off for themed halves only).
- **`on-accent` over `accent` is floored at 3:1 for themed halves** (Mason, 2026-12-19, resolving F1; pocket's own themes stay at 4.5:1). Several authentic halves are still under 4.5:1: Everforest Light 3.13, Solarized Light 3.41, Rosé Pine Dawn 3.47, the rest of the launch set that falls short is between 4.0 and 4.4 (Tokyo Night Day 4.02, Nord Snow 4.03, Solarized Dark 4.08, Catppuccin Latte 4.34); the lowest in the set is 3.13. Primary buttons (`Save`, `Add entry`) use that pair. The docked-section-toolbar acceptance criterion (Save ≥ 4.5:1) was written for pocket Dark and stays true for pocket's themes only. `decision.md` flag F1 is resolved: the floor row was added, and the whole launch set already passes it (all 18 halves), so no palette change was needed. Between 3:1 and 4.5:1 the pair prints as `info`.
- **Weak authentic `org-date`/`org-meta`** (e.g. Nord Snow `org-date` 1.8:1, Rosé Pine Dawn 2.1:1, Everforest Light 2.7:1 on surface). Decision 1 allows it; flagged because dates are meaningful text, not chrome.
- **Static manifest and iOS standalone status bar** cannot follow the theme (D6).
- **First paint on migration**: a user with a legacy key paints the same theme as before (the prepaint evaluates migration in memory), so no flash is introduced.
- **Highlighting a note while editing** adds per-line parser work; the 200 line / 20 KB cap bounds it, and the editor task measures typing latency on a long block.
- **Fixtures and screenshots**: docs screenshots must use the fixture code block (`(defun ride-count …)`), never real note content.
