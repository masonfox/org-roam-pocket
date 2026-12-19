# theming-and-tokens Specification

## Purpose

Defines the Margin design system as machine-checkable tokens: three first-class themes (Light, Sepia, Dark) from one token set, the theme setting, type, spacing, radius, elevation, focus, and a contrast guarantee that CI enforces over the token file.

## Requirements

### Requirement: Token file is the source of truth
The system SHALL define all colors, type, space, radius, elevation and touch sizes in one CSS custom-properties file with one block per theme, selected by a `data-theme` attribute, plus a Tailwind theme block mapping utilities to those properties, and components SHALL read only these tokens.

#### Scenario: Utilities follow the theme
- **WHEN** `data-theme` changes from `light` to `dark`
- **THEN** `bg-surface`, `text-ink`, `border-border` and `text-accent` change with no rebuild

#### Scenario: No literal colors
- **WHEN** lint runs over component styles
- **THEN** any hex color literal outside the token file fails the check

### Requirement: Color tokens
The system SHALL provide for each theme the tokens surface, raised, sunken, ink, muted, border, accent and on-accent with the values in `apps/web/src/styles/tokens.css`, status tokens for saved, saving, queued, conflict and error, and org syntax tokens for todo, done, tag, link, date and meta.

#### Scenario: Light values
- **WHEN** the Light theme is active
- **THEN** surface is `#F8F7F4`, ink `#1C1B19`, muted `#6B6862`, accent `#2B59C3`

#### Scenario: Sepia values
- **WHEN** the Sepia theme is active
- **THEN** surface is `#F3EAD7`, ink `#2F2617`, muted `#6A5B42`, accent `#2D57A8`

#### Scenario: Dark values
- **WHEN** the Dark theme is active
- **THEN** surface is `#161616`, ink `#E9E7E2`, muted `#A09C94`, accent `#8DA9F0`

### Requirement: Theme setting
The system SHALL offer the setting System, Light, Sepia and Dark, apply it immediately without reload, remember it on the device, and make System follow the OS appearance by selecting Light or Dark.

#### Scenario: Pick Sepia
- **WHEN** the user selects Sepia
- **THEN** the whole app switches to the Sepia tokens immediately and keeps Sepia after restart

#### Scenario: System follows the OS
- **WHEN** the setting is System and the OS switches to dark
- **THEN** the app switches to Dark

#### Scenario: No flash on load
- **WHEN** the app loads with a saved theme
- **THEN** the first paint already uses it

### Requirement: Contrast guarantee
The system SHALL keep every text token above WCAG AA over every background token in every theme: ink at least 7:1, and muted, accent, status and org tokens (except org meta) at least 4.5:1, org meta at least 3:1, and on-accent over accent at least 4.5:1.

#### Scenario: Check passes
- **WHEN** the contrast check runs over `tokens.css`
- **THEN** it exits 0 and prints each pair's ratio

#### Scenario: A color is edited below AA
- **WHEN** a token change drops any pair under its minimum
- **THEN** the check exits non-zero and names the theme and pair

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
