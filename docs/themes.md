# Themes

Pocket has two independent choices on the Settings tab:

- **Appearance**: System, Light or Dark. It picks which half of the theme family is in effect.
- **Theme**: the family. Each family has a light and a dark half, so one tile covers both.

## The picker

Eleven families (21 theme blocks):

| Family      | Halves                           | Notes                                                                |
| ----------- | -------------------------------- | -------------------------------------------------------------------- |
| Pocket      | Light, Dark                      | The default. Hand-authored, held to the strict contrast tier (AA).   |
| Sepia       | Sepia (light only)               | Falls back to Pocket Dark when Appearance is Dark. The tile says so. |
| Gruvbox     | Light, Dark                      | Tier 1                                                               |
| GitHub      | Light, Dark                      | Tier 1                                                               |
| Catppuccin  | Light (Latte), Dark (Mocha)      | Tier 1                                                               |
| Nord        | Light (Snow), Dark               | Tier 1                                                               |
| Solarized   | Light, Dark                      | Tier 2                                                               |
| Tokyo Night | Light (Day), Dark                | Tier 2                                                               |
| Rosé Pine   | Light (Dawn), Dark               | Tier 2                                                               |
| Everforest  | Light, Dark                      | Tier 2                                                               |
| Modus       | Operandi (light), Vivendi (dark) | **The high-contrast choice.** The tile is captioned "High contrast". |

Theme and Appearance are remembered on the device and applied before first paint, so there is no flash.

## Modus, the high-contrast choice

Modus (Operandi and Vivendi, from Emacs) is designed around a 7:1 (WCAG AAA) ink on ground. Pocket takes the published palette as is: no token is lifted (`floorLifted` is empty for both halves), so what you see is the palette as its authors made it. If you want the most readable choice that is not Pocket itself, pick Modus.

## How contrast is checked

`npm run contrast` prints two tiers across all 21 theme blocks (3 strict, 18 floor):

- **Strict**: Pocket Light, Sepia and Dark, at WCAG AA (ink 7:1 on its ground, syntax colors at AA).
- **Floor**: the 18 halves of the nine themed families. Themed palettes are authentic, so only a narrow floor applies: ink 4.5:1, status colors 3:1, on-accent over accent 3:1. A token that missed the floor is nudged (`floorLifted` in `palettes.json`) and nothing more. Modus lifts nothing.

A theme block that is in neither tier fails the check.

## Adding or changing a palette

1. Edit `apps/web/src/styles/palettes.json`.
2. Run `npm run tokens` and commit `themes.generated.css` and `themes.generated.ts`.
3. Run `npm run contrast`.

See the README's design-token section for the rest. Screenshots of each half live in `docs/screenshots/theme-families-5/`, `-6/` and `-7/` (7 also has the full picker at phone and desktop widths).

## Future non-goals

Not in this change, and not planned for it:

- **Custom or imported themes.** The palette list is fixed at build time.
- **Dracula.** Deferred.
- **Material.** Deferred.
