# theming-and-tokens Specification

## Purpose

Defines the Margin design system as machine-checkable tokens: three first-class themes (Light, Sepia, Dark) from one token set, the theme setting, type, spacing, radius, elevation, focus, and a contrast guarantee that CI enforces over the token file.

## Requirements

### Requirement: Token file is the source of truth
The system SHALL define all colors, type, space, radius, elevation and touch sizes as CSS custom properties with one block per theme, selected by a `data-theme` attribute, plus a Tailwind theme block mapping utilities to those properties, and components SHALL read only these tokens. Pocket's three themes (Light, Sepia, Dark) SHALL be authored in `apps/web/src/styles/tokens.css`. The themed families' blocks SHALL be generated from one palette file (`apps/web/src/styles/palettes.json`) into committed generated files that `tokens.css` imports, and CI SHALL fail when the generated files differ from a fresh generation.

#### Scenario: Utilities follow the theme
- **WHEN** `data-theme` changes from `light` to `dark` or to `gruvbox-dark`
- **THEN** `bg-surface`, `text-ink`, `border-border` and `text-accent` change with no rebuild

#### Scenario: No literal colors
- **WHEN** lint runs over component styles
- **THEN** any hex color literal outside `tokens.css` and the generated theme files fails the check

#### Scenario: Generated files are not hand-edited
- **WHEN** a generated theme file is edited by hand, or `palettes.json` changes without regenerating
- **THEN** the hygiene check fails and says to run the generator

### Requirement: Color tokens
The system SHALL provide for each theme the tokens surface, raised, sunken, ink, muted, border, accent, on-accent and on-error (the text on a filled destructive button), status tokens for saved, saving, queued, conflict and error, org syntax tokens for todo, done, tag, link, date and meta, the heading-star token, the toast tokens and the pill shadow, and the six source syntax tokens defined in "Syntax colors". Pocket's values are in `apps/web/src/styles/tokens.css` and the themed families' values are in `apps/web/src/styles/palettes.json`. Every theme block SHALL declare `color-scheme` as `light` or `dark`.

#### Scenario: Light values
- **WHEN** the Light theme is active
- **THEN** surface is `#F8F7F4`, ink `#1C1B19`, muted `#6B6862`, accent `#2B59C3`

#### Scenario: Sepia values
- **WHEN** the Sepia theme is active
- **THEN** surface is `#F3EAD7`, ink `#2F2617`, muted `#6A5B42`, accent `#2D57A8`

#### Scenario: Dark values
- **WHEN** the Dark theme is active
- **THEN** surface is `#161616`, ink `#E9E7E2`, muted `#A09C94`, accent `#8DA9F0`

#### Scenario: A themed half is complete
- **WHEN** any themed theme block is read
- **THEN** it defines every token a pocket theme defines, with its own `color-scheme`, and toasts are dark in it

### Requirement: Theme setting
The system SHALL offer two settings: Appearance (System, Light, Dark) and Theme family (the families in "Theme families"). It SHALL apply a change immediately without reload and remember both on the device. System SHALL follow the OS appearance by selecting the family's light or dark half.

#### Scenario: Pick a family
- **WHEN** the user selects the Gruvbox family while Appearance is Dark
- **THEN** the whole app switches to Gruvbox Dark immediately and keeps it after restart

#### Scenario: Pick Sepia
- **WHEN** the user selects the Sepia family while Appearance is Light
- **THEN** the whole app switches to the Sepia tokens immediately and keeps Sepia after restart

#### Scenario: System follows the OS
- **WHEN** Appearance is System, the family is Catppuccin and the OS switches to dark
- **THEN** the app switches from Catppuccin Latte to Catppuccin Mocha

#### Scenario: Sepia is light only
- **WHEN** the family is Sepia and Appearance is Dark, or System with the OS in dark
- **THEN** the app shows pocket Dark

#### Scenario: No flash on load
- **WHEN** the app loads with a saved appearance and family
- **THEN** the first paint already uses the resolved theme

### Requirement: Contrast guarantee
The system SHALL check contrast over every theme block in two tiers, and a theme block in neither tier SHALL fail the check.

Strict tier (Light, Sepia and Dark): every text token SHALL stay above WCAG AA over every background token: ink at least 7:1, and muted, accent, status, org and syntax tokens (except org meta) at least 4.5:1, org meta and the heading star at least 3:1, on-accent over accent at least 4.5:1, and on-error over status error at least 4.5:1.

Floor tier (every themed half): ink SHALL be at least 4.5:1 over surface, raised and sunken, and each of status saved, saving, queued, conflict and error SHALL be at least 3:1 over surface, raised and sunken, on-accent over accent SHALL be at least 3:1, and on-error over status error SHALL be at least 4.5:1. Every other pair in a themed half is authentic to its published palette: the check SHALL print its ratio as `info` and SHALL NOT fail on it.

In every theme the toast pairs SHALL stay strict: toast ink over toast surface at least 7:1 and toast accent over toast surface at least 4.5:1.

#### Scenario: Check passes
- **WHEN** the contrast check runs over `tokens.css` and the generated theme files
- **THEN** it exits 0 and prints each pair's ratio with its tier

#### Scenario: A color is edited below AA
- **WHEN** a token change drops any strict-tier pair under its minimum
- **THEN** the check exits non-zero and names the theme and pair

#### Scenario: A themed ink drops under the floor
- **WHEN** a themed half's ink is under 4.5:1 on its sunken background, or a status color is under 3:1 on its surface
- **THEN** the check exits non-zero and names the theme and pair

#### Scenario: A themed on-accent drops under the floor
- **WHEN** a themed half's on-accent over accent is under 3:1
- **THEN** the check exits non-zero and names the theme and pair

#### Scenario: A themed on-accent is between 3:1 and 4.5:1
- **WHEN** a themed half's on-accent over accent is at least 3:1 and under 4.5:1
- **THEN** the check still exits 0 and prints that pair with its ratio as `info`

#### Scenario: A themed muted color is dim
- **WHEN** a themed half's muted, accent, org or syntax color is under 4.5:1
- **THEN** the check still exits 0 and prints that pair as `info`

#### Scenario: Unclassified theme
- **WHEN** a `data-theme` block exists that is neither a strict-tier theme nor a themed half
- **THEN** the check exits non-zero and names the block

#### Scenario: A pocket theme cannot be demoted
- **WHEN** Light, Sepia or Dark is moved to the floor tier
- **THEN** the check's own test fails

### Requirement: Type scale
The system SHALL provide display, title-sm, body, ui, label and code tokens: Literata 600 26/1.2 and 40/1.15 (display), Literata 600 20/1.3 and 22/1.3 (title-sm), Literata 400 17/1.6 and 18/1.65 (body), Inter 500 15/1.4 and 14/1.4 (ui), Inter 500 caps 11 with +0.1em tracking (label), IBM Plex Mono 15.5/26 and 14/22 (code), as phone and desktop values. The label stays at 11. (C38, Mason's decision on 2026-12-17.)

#### Scenario: Breakpoint switch
- **WHEN** the viewport reaches 1024px
- **THEN** body text becomes 18px with 1.65 line height

#### Scenario: Label size kept (C38)
- **WHEN** an eyebrow or type label is shown
- **THEN** it uses the label token at 11px, and no other label size is introduced

### Requirement: Space, radius, elevation, touch, focus
The system SHALL provide spacing steps 4, 8, 12, 16, 20, 24, 32 and 48, radii sm 4 (tag chips), md 10 (fields other than search and Today's composers, Today's queued entry cards), lg 12 to 16 (cards, sheets, a composer field taller than one row) and pill (buttons, search fields, a one-row composer field, filter chips, segmented controls), one sheet elevation `0 -8px 30px` ink at 25%, a 44px minimum touch target, a 56px tab bar plus the safe-area inset, and a 2px accent focus ring with 2px offset for keyboard focus only.

#### Scenario: Touch target
- **WHEN** any interactive control is measured on a phone
- **THEN** its hit area is at least 44px by 44px

#### Scenario: Focus ring by keyboard only
- **WHEN** a control is tapped with a finger
- **THEN** no focus ring is drawn, and when reached by keyboard the 2px ring is drawn

### Requirement: Note-type labels
The system SHALL show note types (journal, person, MOC, note, book) as a small uppercase label in the muted color, a quiet family rather than distinct hues.

#### Scenario: Row label
- **WHEN** a list row is rendered
- **THEN** its type appears as uppercase label text in `--muted`

### Requirement: Toasts
The system SHALL render toasts in a dark style in every theme, above the tab bar, for 4 seconds, and never for plain saves.

#### Scenario: Toast in Light theme
- **WHEN** a toast shows in Light
- **THEN** it has a dark background with light text

### Requirement: Reduced motion
The system SHALL honor the OS reduced-motion setting by removing non-essential transitions.

#### Scenario: Reduced motion on
- **WHEN** the OS requests reduced motion
- **THEN** sheets appear without sliding animation

### Requirement: Theme families
The system SHALL group themes into families, each with a light half and a dark half; Sepia has no dark half. A themed half's `data-theme` SHALL be `<family>-light` or `<family>-dark`; pocket's SHALL stay `light`, `sepia` and `dark`. Pocket is the default family. Custom or imported themes, Dracula and Material are out of scope.

#### Scenario: Catppuccin halves
- **WHEN** the Catppuccin family is shown with Appearance Light, then Dark
- **THEN** the app uses `catppuccin-light` (Latte), then `catppuccin-dark` (Mocha)

#### Scenario: Launch set
- **WHEN** the last phase of this change has shipped
- **THEN** the picker offers, in order, Pocket (Light, Dark), Sepia, Gruvbox, GitHub, Catppuccin (Latte, Mocha), Nord (Snow, dark), Solarized, Tokyo Night (Day, dark), Rosé Pine (Dawn, dark), Everforest and Modus (Operandi, Vivendi)

### Requirement: Theme resolution and storage
The system SHALL store the appearance under `orp-appearance` (`system`, `light` or `dark`, default `system`) and the family under `orp-theme-family` (default `pocket`), resolve both to one `data-theme` value and write it to `<html>`. An unknown family SHALL resolve to Pocket and an unknown appearance to System. The pre-paint script SHALL resolve the same way, without writing, before first paint.

#### Scenario: Bad stored values
- **WHEN** `orp-theme-family` holds an unknown id and `orp-appearance` holds an unknown value
- **THEN** the app uses Pocket with System

#### Scenario: Storage unavailable
- **WHEN** local storage throws on read or write
- **THEN** the app uses Pocket with System and the choice still applies for the session

#### Scenario: Pre-paint matches the app
- **WHEN** the pre-paint script and the app resolve every family, appearance and OS preference
- **THEN** both give the same `data-theme`

### Requirement: Legacy theme migration
When neither new key exists, the system SHALL read the legacy `orp-theme` and migrate it: `light` and `dark` to family `pocket` with that appearance, `sepia` to family `sepia` with appearance `light`, and `system` or anything else to the defaults. New keys SHALL win whenever present, and the legacy key SHALL be left in place.

#### Scenario: Legacy light
- **WHEN** only `orp-theme` is `light`
- **THEN** the app uses `light` and the keys become family `pocket`, appearance `light`

#### Scenario: Legacy sepia
- **WHEN** only `orp-theme` is `sepia`
- **THEN** the app uses `sepia` whatever the OS appearance, and the keys become family `sepia`, appearance `light`

#### Scenario: Legacy system
- **WHEN** only `orp-theme` is `system` and the OS is dark
- **THEN** the app uses `dark`

#### Scenario: New keys win
- **WHEN** both `orp-appearance` and `orp-theme` exist
- **THEN** the legacy key is ignored

### Requirement: Syntax colors
The system SHALL provide six tokens per theme for source code: `--syn-keyword`, `--syn-string`, `--syn-function`, `--syn-number`, `--syn-type` and `--syn-comment`, painted on the existing sunken code background with ink as the default. In a themed half the values SHALL be the palette's own published syntax colors and are exempt from the floor.

#### Scenario: Authentic comment color
- **WHEN** Gruvbox Dark is active
- **THEN** `--syn-comment` is the published `#928374` and the check does not fail on its ratio

### Requirement: Pocket's syntax colors are derived
In Light, Sepia and Dark the syntax tokens SHALL be aliases of existing org tokens: keyword is todo, string is date, function is link, number is status conflict, type is status queued and comment is muted. They SHALL stay in the strict tier.

#### Scenario: Pocket syntax colors are AA
- **WHEN** the contrast check runs
- **THEN** every `--syn-*` token in Light, Sepia and Dark is at least 4.5:1 over surface, raised and sunken

### Requirement: Themed palettes are authentic
The system SHALL ship each themed palette as published, apart from the floor in "Contrast guarantee". Each token the floor changed SHALL be listed for its half under `floorLifted` in `palettes.json`.

#### Scenario: A floor-lifted token is recorded
- **WHEN** a themed half's ink or status color differs from its published value
- **THEN** that token is listed under `floorLifted` for the half in `palettes.json`

### Requirement: Browser chrome follows the theme
The system SHALL keep one `theme-color` meta element whose content is the resolved theme's surface color, set before first paint and updated when the theme changes, and SHALL set `color-scheme` per theme. The web app manifest's `theme_color` and `background_color` SHALL stay static.

#### Scenario: Theme-color on load
- **WHEN** the app loads with Gruvbox Dark saved
- **THEN** the `theme-color` meta is `#282828` before first paint

#### Scenario: Theme-color on change
- **WHEN** the user switches from Gruvbox Dark to Pocket Light
- **THEN** the `theme-color` meta becomes `#F8F7F4` with no reload

#### Scenario: Form controls follow the half
- **WHEN** a dark half is active
- **THEN** native controls and scrollbars render dark
