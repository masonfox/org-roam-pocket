# Themes

Pocket has two independent choices on the Settings tab:

- **Appearance**: System, Light or Dark. It picks which half of the theme family is in effect.
- **Theme**: the family. Each family has a light and a dark half, so one tile covers both.

## The picker

Sixteen families (30 theme blocks):

| Family      | Halves                           | Notes                                                                  |
| ----------- | -------------------------------- | ---------------------------------------------------------------------- |
| Pocket      | Light, Dark                      | The default. Hand-authored, held to the strict contrast tier (AA).     |
| Sepia       | Sepia (light only)               | Falls back to Pocket Dark when Appearance is Dark. The tile says so.   |
| Gruvbox     | Light, Dark                      | Tier 1                                                                 |
| GitHub      | Light, Dark                      | Tier 1                                                                 |
| Catppuccin  | Light (Latte), Dark (Mocha)      | Tier 1                                                                 |
| Nord        | Light (Snow), Dark               | Tier 1                                                                 |
| Solarized   | Light, Dark                      | Tier 2                                                                 |
| Tokyo Night | Light (Day), Dark                | Tier 2                                                                 |
| Rosé Pine   | Light (Dawn), Dark               | Tier 2                                                                 |
| Everforest  | Light, Dark                      | Tier 2                                                                 |
| Modus       | Operandi (light), Vivendi (dark) | **The high-contrast choice.** The tile is captioned "High contrast".   |
| Flexoki     | Light, Dark                      | Published values                                                       |
| Kanagawa    | Light (Lotus), Dark (Wave)       | Three Lotus status colors are lifted                                   |
| Material    | Light (Lighter), Dark            | Material Theme, not Material 3. Lighter is pale by design.             |
| Dracula     | Light (Alucard), Dark            | Published values                                                       |
| OLED        | OLED (dark only)                 | Falls back to Pocket Light when Appearance is Light. The tile says so. |

Theme and Appearance are remembered on the device and applied before first paint, so there is no flash.

## Modus, the high-contrast choice

Modus (Operandi and Vivendi, from Emacs) is designed around a 7:1 (WCAG AAA) ink on ground. Pocket takes the published palette as is: no token is lifted (`floorLifted` is empty for both halves), so what you see is the palette as its authors made it. If you want the most readable choice that is not Pocket itself, pick Modus.

## How contrast is checked

`npm run contrast` prints two tiers across all 30 theme blocks (3 strict, 27 floor):

- **Strict**: Pocket Light, Sepia and Dark, at WCAG AA (ink 7:1 on its ground, syntax colors at AA).
- **Floor**: the 27 halves of the fourteen themed families. Themed palettes are authentic, so only a narrow floor applies: ink 4.5:1, status colors 3:1, on-accent over accent 3:1. A token that missed the floor is nudged (`floorLifted` in `palettes.json`) and nothing more. Modus lifts nothing.

A theme block that is in neither tier fails the check.

## Palette sources

Each family added in phase 4 names its source in `palettes.json` (`source`).

- [Flexoki](https://stephango.com/flexoki) ([repository](https://github.com/kepano/flexoki))
- Kanagawa: [colors.lua](https://github.com/rebelot/kanagawa.nvim/blob/master/lua/kanagawa/colors.lua) and [themes.lua](https://github.com/rebelot/kanagawa.nvim/blob/master/lua/kanagawa/themes.lua)
- [Material Theme color palette](https://material-theme.com/docs/reference/color-palette/): the Oceanic (default dark) and Lighter themes. Its blue is used as the accent in both halves, and Lighter's on-accent is white.
- [Dracula specification](https://draculatheme.com/spec), Dracula Classic and Alucard Classic

## OLED

OLED paints a pure `#000000` surface with Pocket Dark's text, accent, status and syntax colors. Raised, sunken and border are near-black steps (`#0E0E0D`, `#181716`, `#262523`). It differs from Modus Vivendi, which is high-contrast: white ink, pale blue muted text and clearly gray panels.

## Adding or changing a palette

1. Edit `apps/web/src/styles/palettes.json`.
2. Run `npm run tokens` and commit `themes.generated.css` and `themes.generated.ts`.
3. Run `npm run contrast`.

See the README's design-token section for the rest. Screenshots of each half live in `docs/screenshots/theme-families-5/`, `-6/` and `-7/` (7 also has the full picker at phone and desktop widths). The five phase 4 families are in `docs/screenshots/theme-families-8/`.

## Future non-goals

Not in this change, and not planned for it:

- **Custom or imported themes.** The palette list is fixed at build time.
- **Material 3 or dynamic color.** Material here is the Material Theme editor palette.
