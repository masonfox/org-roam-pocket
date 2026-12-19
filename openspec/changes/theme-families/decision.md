# Decision: theme-families

Classification: `user-facing`

## Context

Mason approved a theme-family design on 2026-12-19 from the concept sheet `pocket-themes-concepts.html` (card "org-roam-pocket: draft OpenSpec change for theme families (spec only, no code) (t_b2f3dbab)"). This record carries his five decisions, what dev proposed for the open items, the flags where the facts stretch a decision, and the acceptance criteria and test plan the build cards will use.

## Decisions by Mason (2026-12-19)

1. Themed palettes ship authentic, not AA-corrected; pocket's Light, Sepia and Dark stay AA-guaranteed.
2. Narrow floor for themed palettes: ink at least 4.5:1 on surface, raised and sunken; saved, saving, queued, conflict and error at least 3:1. Amended 2026-12-19 (F1, t_d23e2f66): plus on-accent over accent at least 3:1. Everything else untouched. The contrast check has two tiers.
3. Two-axis picker (Appearance plus Theme family tiles); System picks the family's half; Sepia is light-only and shows pocket Dark; keys `orp-appearance` + `orp-theme-family` with migration from `orp-theme`; the pre-paint script resolves both to one `data-theme`.
4. Six `--syn-*` tokens per theme: authentic for themed palettes, derived AA for pocket; exempt from the floor; dev chooses the highlighting approach.
5. Launch set: Gruvbox, GitHub, Catppuccin, Nord; then Solarized, Tokyo Night, Rosé Pine, Everforest; Modus as the high-contrast slot. Dracula and Material deferred; custom or imported themes are a future non-goal.

## Proposals by dev (reversible; reasons in design.md)

| Item | Proposal |
| --- | --- |
| Phasing | 7 PRs: pipeline, two-axis picker, read-view highlighting, editor highlighting, tier 1 palettes, tier 2 palettes, Modus (D9) |
| Token naming | No renames; `--syn-*` as decided; pocket keeps `light`/`sepia`/`dark` ids, themed halves are `<family>-light|dark` (D1, D2) |
| `tokens.css` generation | Generate the 18 themed blocks and a registry from `palettes.json`; pocket's three stay hand-authored (D4) |
| `theme-color` and PWA | One `theme-color` meta set pre-paint and on change; `color-scheme` in each block; manifest colors stay static; iOS standalone status bar unchanged (D6) |
| Highlighting | Lazy `@codemirror/legacy-modes` behind an allow-list, shared by the read view and the editor (D8) |

## Flags: where the facts stretch or contradict a decision

- **F1 (RESOLVED 2026-12-19, Mason, t_d23e2f66): `on-accent` over `accent` gets a 3:1 floor row for every themed half.** Before: the pair was outside the floor and 7 authentic halves are under 4.5:1 (lowest Everforest Light 3.13, Solarized Light 3.41, Rosé Pine Dawn 3.47). Now: it fails under 3:1 and prints `info` between 3:1 and 4.5:1; pocket's Light, Sepia and Dark stay at 4.5:1. All 18 halves pass (recomputed; lowest 3.13), so no palette change. Still true: the docked toolbar's "Save at least 4.5:1" holds for pocket's themes only. axe `color-contrast` stays off for themed halves: it enforces 4.5:1 for normal text, so the 7 halves under 4.5:1 would fail it (design D10).
- **F2: weak authentic text, by design.** Examples on surface: Nord Snow `org-date` 1.8:1, Rosé Pine Dawn `org-date` 2.1:1, Everforest Light `org-date` 2.7:1; syntax comments as low as 1.7:1 (Nord) and strings 1.7:1 (Nord Snow). Allowed by decisions 1 and 4. Flagged because dates are content, not chrome.
- **F3: the sheet omits toast and pill-shadow tokens.** Dev proposes neutral reuse of pocket's toast triples and shadows per half (D7); tinting toasts from the palette fails the strict toast pairs in 8 of 9 dark halves.
- **F4: Sepia + System behavior changes.** An explicit Sepia was constant before; now Sepia + System follows the OS (pocket Dark at night). Migration keeps old Sepia users constant (appearance `light`). This is decision 3 working as written; stated so it is not a surprise.
- **F5: the editor highlighting may fall back.** Delegating a language parser inside the editor's `StreamLanguage` is unproven; task 4.2 gives the read-view-only fallback and requires the spec delta to be shrunk with it.
- **F6: bundle numbers are estimates.** No dependency was installed for this change. Task 3.1 measures first and holds the budget.
- Nothing else contradicts decisions 1 to 5. Verified: all 18 halves in `palettes.json` pass the floor as listed (script run in this card); lifted tokens match the sheet.

## Disposition

`proceed` for the spec only. This change is planning-only: no implementation is authorized by this card. Build cards are created per PR (D9) after this change merges. Independent review of this proposal is recorded below.

## Acceptance criteria

- AC1: Pocket's Light, Sepia and Dark keep the strict tier unchanged, now including the six `--syn-*` aliases at least 4.5:1.
- AC2: Every themed half passes the floor tier (ink 4.5:1; saved, saving, queued, conflict, error 3:1 on surface, raised and sunken; on-accent over accent 3:1); other pairs print `info` and do not fail; toast pairs stay strict everywhere.
- AC3: An unclassified theme block fails the check, and a pocket theme cannot be demoted to the floor tier.
- AC4: More shows Appearance (System, Light, Dark) and family tiles that preview the half in effect; selection applies immediately and survives restart; tiles are a keyboard-operable radio group with 44px targets and a non-color selected marker.
- AC5: System follows the OS by choosing the family's light or dark half; Sepia with Dark or OS-dark shows pocket Dark.
- AC6: Legacy `orp-theme` values migrate (`light`/`dark` to pocket, `sepia` to sepia + light, `system` to defaults); new keys win; bad values and unavailable storage fall back to Pocket + System; no flash on load.
- AC7: The pre-paint script and the app resolve every family, appearance and OS preference to the same `data-theme`.
- AC8: The generated theme files match a fresh generation from `palettes.json`; hex literals exist only in `tokens.css` and the generated files.
- AC9: `theme-color` meta and `color-scheme` follow the resolved theme before first paint and on change.
- AC10: Read-view `src` blocks in allow-listed languages are colored with `--syn-*`, text unchanged, unknown or oversize blocks plain, working offline.
- AC11: Editor `src` bodies are colored the same way without cursor, selection or undo disturbance (or the spec is shrunk per F5).
- AC12: The launch set (11 families, 18 themed halves) is selectable, with the floor-lifted tokens exactly as in `palettes.json`.
- AC13: Entry chunk growth from highlighting is under 2 KB gz and all language chunks together under 30 KB gz, measured in the PR.
- AC14: On a real iPhone (Mason): installed-app status bar on a dark half, tile legibility, System switching.

## Test plan

| AC | Verification |
| --- | --- |
| AC1 | `apps/web/test/contrast.test.ts` › strict tier cases over `tokens.css`; `npm run contrast` exit 0 with `syn-*` rows printed |
| AC2 | `contrast.test.ts` › floor cases (ink 4.49 fails, status 2.99 fails, on-accent 2.99 fails and 3.41 passes as `info`, dim org passes as `info`, toast pairs strict); `npm run contrast` over all blocks |
| AC3 | `contrast.test.ts` › "unclassified block fails" and "strict list is exactly light, sepia, dark" |
| AC4 | `src/theme/ThemeSwitcher.test.tsx` (radio group, checked state, preview follows Appearance); e2e `theme-picker.spec.ts` at phone width, axe clean in the 3 pocket themes; manual: none |
| AC5 | `theme.test.ts` › resolution table over family × appearance × OS; e2e emulating `prefers-color-scheme` |
| AC6 | `theme.test.ts` › migration table and bad-value and throwing-storage cases; e2e reload per legacy value; e2e no-flash check on first paint |
| AC7 | `prepaint.test.ts` › parity over the full table |
| AC8 | `scripts/hygiene` drift check; eslint `no-color-literals` test with the extended file list |
| AC9 | `prepaint.test.ts` (meta set), `ThemeProvider` test (meta updated), e2e `theme-families.spec.ts` asserts `theme-color` and `color-scheme` per half |
| AC10 | `src/highlight/highlight.test.ts` (runs per language, text invariance, unknown, oversize, loader failure), `OrgView` test; e2e precache check for language chunks; screenshots in 3 pocket themes |
| AC11 | `org-language.test.ts` (state across lines, block end, text unchanged); tokenizer benchmark at the cap, median under 8 ms per edited line; e2e type-in-block and theme-switch-while-editing |
| AC12 | `theme-families.spec.ts` over every half with one screenshot each; `palettes.json` `floorLifted` compared with the contrast output in a unit test |
| AC13 | `vite build` size report pasted in the PR, asserted by a bundle-size test |
| AC14 | Manual, Mason on an installed iPhone: open More on each dark family, check the status bar strip and tile labels, then flip OS appearance at System; report any theme where text is unreadable |

## Independent review

Reviewer: subagent `sa-0-14bf7201` (read-only, separate from the author), run on the working tree of this revision before the first commit. Verdict: proceed. Blocking: none. Verified: `openspec validate theme-families --strict` passes; the design's claims about the code (single `TOKEN_FILE`, hard-coded `THEMES`, plain `src` rendering, `OrgLineState` shape) hold; all 18 halves in `palettes.json` pass the floor on an independent recomputation; the `floorLifted` lists and the on-accent numbers match.

Non-blocking findings, all applied in this revision:

1. The D3 fallback pseudocode did not actually reach pocket's `dark` id for Sepia. Fixed to `?? 'dark'`.
2. Archive ordering was undocumented (`openspec/specs` is empty, so MODIFIED deltas archive only after `org-roam-pocket-mvp`). Added to proposal.md.
3. "Unworkable" in task 4.2 had no criterion. Defined (state corruption surviving one fix attempt, or the latency budget missed).
4. The typing-latency criterion had no number. Set to a median added cost under 8 ms per edited line at the size cap, measured in a tokenizer benchmark (AC11 and task 4.3).

Dev concurs with the reviewer: both verdicts are `proceed` for the spec. Nothing is outstanding, and no Mason decision is needed to merge this change. F1 (on-accent floor row) was approved by Mason on 2026-12-19 and applied in t_d23e2f66; dev recomputed all 18 halves against it (0 failures) and re-ran `openspec validate theme-families --strict`. The row is a small, evidence-backed addition to the already-reviewed revision.

## Slice 2 implementation notes (t_e4bc0b11)

- **F4 as built.** Migration writes appearance `light` for a legacy `sepia`, so a migrated Sepia user stays constant Sepia, also with a dark OS (unit, jsdom and e2e tests). A user who then picks Appearance System with the Sepia family follows the OS: Sepia by day, pocket Dark at night. The More tab says so: "Sepia is light only: with Dark in effect it shows Pocket Dark."
- **Migration is persisted only when a legacy value actually migrates** (`light`, `dark`, `sepia`). A legacy `system`, an unknown value or no key writes nothing; the defaults (Pocket + System) are the same either way. The legacy key is never written or removed.
- **One new key present is enough to skip migration** ("neither new key exists", D3): a lone `orp-appearance` or `orp-theme-family` is read with the other defaulted, and the legacy key is ignored.
- **Picker markup.** Tiles are native radio inputs inside a `radiogroup` named Theme (arrow keys and checked state come from the platform), each tile 44px or taller, the selected one with a checkmark icon and a 2px accent outline. Tile previews set `data-theme` from `previewTheme(family)`, so Sepia previews pocket Dark while Dark is in effect, and everything uses tokens only.
- **Version.** 0.2.8 to 0.3.0 (minor): the picker is a user-visible change and Sepia + System behaves differently.
- **Harness note.** `e2e/audit.ts` `themeInit` now seeds the two new keys (and the legacy key with `themeInit(theme, true)`); the `scripts/screenshots*.ts` harnesses still seed the legacy key, which the migration reads, so they keep working unchanged.

## Slice 4 implementation notes (t_ba7f57b1)

- **F5 resolved: delegation inside the org `StreamLanguage` works.** The nested parser state rides in `OrgLineState` (`lang`, `inner`, `lines`, `bytes`) and is deep-copied by the language-defined `copyState`, using the parser own `copyState` (or CodeMirror default). Task 4.2 "unworkable" was not hit, so the read-view-only fallback was NOT used and the note-editor spec delta and AC11 stand as written.
- **Limits, stated.** (1) The editor tokenizer cannot look ahead to the end of a block, so the size cap colours the first 200 lines / 20 KB of a block and leaves the rest plain; the read view drops a whole over-cap block. (2) CodeMirror parsers cannot await, so a language chunk loads on first sight of its `#+begin_src` line; until then the block is plain ink and a Compartment reconfigure re-parses once it arrives (no text, selection or undo change). A chunk that cannot load leaves plain ink with no error.
- **Measured:** worst-case re-parse of a capped block adds 1.35 ms per edit (0.0067 ms per line) against the 8 ms per-line budget (jsdom). See task 4.3.
- **Version.** 0.3.1 to 0.3.2 (patch), then rebased onto main 7b6d933 (slice 5 merged, 0.3.2) and bumped to 0.3.4 (slice 6, PR 63, takes 0.3.3; merge order is 63 then 61). Not stacked.
