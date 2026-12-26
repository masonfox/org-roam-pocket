## MODIFIED Requirements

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

#### Scenario: OLED is dark only
- **WHEN** the family is OLED and Appearance is Light, or System with the OS in light
- **THEN** the app shows pocket Light, the tile reads "OLED (dark only)", and OLED stays the saved family

### Requirement: Theme families
The system SHALL group themes into families, each with a light half and a dark half, except that Sepia has no dark half and OLED has no light half. A themed half's `data-theme` SHALL be `<family>-light` or `<family>-dark`; pocket's SHALL stay `light`, `sepia` and `dark`. Pocket is the default family. Custom or imported themes and Material 3 (dynamic color) are out of scope.

#### Scenario: Catppuccin halves
- **WHEN** the Catppuccin family is shown with Appearance Light, then Dark
- **THEN** the app uses `catppuccin-light` (Latte), then `catppuccin-dark` (Mocha)

#### Scenario: Launch set
- **WHEN** the picker is shown
- **THEN** the picker offers, in order, Pocket (Light, Dark), Sepia, Gruvbox, GitHub, Catppuccin (Latte, Mocha), Nord (Snow, dark), Solarized, Tokyo Night (Day, dark), Rosé Pine (Dawn, dark), Everforest, Modus (Operandi, Vivendi), Flexoki, Kanagawa (Lotus, Wave), Material (Lighter, dark), Dracula (Alucard, dark) and OLED (dark only)

#### Scenario: OLED is black
- **WHEN** OLED is shown with Dark in effect
- **THEN** the surface is `#000000`, text, accent, status and syntax colors are Pocket Dark's, and raised and sunken are near-black steps apart from the surface and each other
