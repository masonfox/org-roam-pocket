## Why

Mason asked for five more theme families on 2026-12-26: Flexoki, Kanagawa, Material, Dracula and OLED. Dracula and Material were deferred in `theme-families`; this lifts that.

## What Changes

- Add Flexoki (light, dark), Kanagawa (Lotus, Wave), Material (Lighter, default dark), Dracula (Alucard, Dracula) and OLED (dark only). The picker has 16 families.
- A family may be dark only. A family without the half in effect shows pocket's theme for that half (before: always pocket Dark).
- No new tokens, storage keys or dependencies. No version change (release-time versioning).

## Capabilities

### Modified Capabilities

- `theming-and-tokens`: the family list, and dark-only families.

## Impact

`palettes.json` and the generated theme files, `tokens.css` (`--on-error`), `check-contrast.py`, the generator, `theme.ts`, `prepaint.ts`, the picker label, the Settings note, tests, `docs/themes.md`.
