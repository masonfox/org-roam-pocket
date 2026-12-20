## Why

Pocket has three themes (Light, Sepia, Dark) behind a four-way control. People who live in Emacs and Obsidian ask for color schemes by name (Gruvbox, Nord, Catppuccin, GitHub, Solarized). The token system already makes a theme one block of 22 custom properties, so adding palettes is cheap, but three things block it: the picker does not scale past four options, the contrast check assumes every theme must clear AA, and source blocks have no syntax colors at all.

Mason decided the shape on 2026-12-19, from the concept sheet `pocket-themes-concepts.html` (palettes mapped to pocket's token names, picker mock, syntax concept). This change turns that decision into a spec and a build plan. It contains no implementation.

## What changes

- **Theme families.** A family has a light half and a dark half. Launch set: Gruvbox, GitHub, Catppuccin (Latte, Mocha), Nord (Snow, dark) first; then Solarized, Tokyo Night, Rosé Pine, Everforest; Modus as the high-contrast slot. Pocket's own Light, Sepia and Dark stay as the "Pocket" and "Sepia" families and remain the default.
- **Two-axis picker.** More shows Appearance (System, Light, Dark) and a grid of Theme family tiles. System picks the family's light or dark half. Sepia is light-only and shows pocket Dark when Dark is chosen. Storage moves from `orp-theme` to `orp-appearance` plus `orp-theme-family`, with a one-time migration. The pre-paint script resolves both keys to a single `data-theme` such as `gruvbox-dark`.
- **Authentic palettes, two-tier contrast.** Themed palettes ship as published, with only a narrow floor: body ink at least 4.5:1 on surface, raised and sunken, saved, saving, queued, conflict and error at least 3:1, and on-accent over accent at least 3:1. Pocket's own three themes keep the full AA guarantee. The CI check enforces both tiers.
- **Syntax colors.** Six new tokens per theme (`--syn-keyword`, `--syn-string`, `--syn-function`, `--syn-number`, `--syn-type`, `--syn-comment`). Authentic for themed palettes (exempt from the floor), derived from org tokens and AA for pocket's three. Source blocks in the read view and the editor use them.
- **Browser chrome.** `theme-color` and `color-scheme` follow the resolved theme instead of one static value.
- **Token pipeline.** The 18 themed blocks are generated from one palette file (`palettes.json`, included in this change) into a generated CSS file; pocket's three stay hand-authored in `tokens.css`.

## Capabilities

Modified: `theming-and-tokens` (token file, color tokens, theme setting, contrast guarantee; new requirements for theme families, theme resolution and storage, syntax colors and browser chrome), `app-shell` (the More tab's theme control), `read-view` (source blocks), `note-editor` (source blocks in the editor).

## Non-goals

- Custom or user-imported themes (a token-JSON import). The palette file format is kept simple enough that this stays possible later, but nothing here builds it.
- Dracula and Material (deferred by Mason; Material Lighter is too pale, Dracula has no true light half). Their values are not in `palettes.json`.
- Layout themes (Minimal, Things, Border). Pocket's layout is fixed by design.
- Correcting authentic palettes toward AA beyond the stated floor.
- Per-language grammars beyond a short allow-list, a full tree-sitter stack, or highlighting of org syntax itself (org tokens already have their own colors).
- Changing the Margin design baseline, type scale, spacing or layout.

## Impact

- `apps/web/src/styles/` (tokens.css, a new generated file, palettes.json, check-contrast.py, tailwind-theme.css), `apps/web/src/theme/*`, `apps/web/index.html`, `apps/web/src/app.css` (color-scheme), More tab (`MoreScreen.tsx`, `ThemeSwitcher.tsx`), `read/OrgView.tsx`, `editor/org-language.ts`, `e2e` theme loops, docs and screenshots.
- No server, sync, data format or auth change. localStorage only, with a migration.
- New dev dependency on `@codemirror/legacy-modes` (lazy chunks) for highlighting; sized in the design.
- CI: the `contrast` job gains tiers; e2e keeps its 3-theme matrix and adds one themed-palette spec.

## Archive ordering

`openspec/specs` is empty: `theming-and-tokens`, `app-shell`, `read-view` and `note-editor` exist only in the unarchived `org-roam-pocket-mvp` change. The MODIFIED deltas here are written against that change's requirement text (as `docked-section-toolbar` did), so `openspec archive theme-families` will refuse until `org-roam-pocket-mvp` is archived first. `openspec validate --strict` passes. Nothing in this change's build depends on archiving.

## Open questions resolved here (dev's proposals, see design.md)

Phasing into seven PR-sized slices (D9), token naming (D1, D2), generating CSS from a palette file (D4), and `theme-color`/PWA handling (D6). Items that contradict or stretch Mason's five decisions are listed in `decision.md` under "Flags".
