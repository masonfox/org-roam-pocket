# Spec Delta

## MODIFIED Requirements

### Requirement: More tab
The system SHALL provide a More tab with the theme settings, sync status and details, and app information. The theme settings SHALL be an Appearance control (System, Light, Dark) and a Theme grid of family tiles. Each tile SHALL preview the half currently in effect, using that theme's real tokens, and the selected tile SHALL be marked by a checkmark and an outline, not by color alone. Sepia's tile SHALL be labelled "Sepia (light only)" and SHALL preview pocket Dark while Dark is in effect.

#### Scenario: Sync details
- **WHEN** the user opens sync details
- **THEN** it shows the current status, last successful sync time, short revision of the local and remote head, queued count, last error text if any, and a "Sync now" action

#### Scenario: Theme from More
- **WHEN** the user changes Appearance or taps a family tile in More
- **THEN** the change applies immediately

#### Scenario: Tile previews follow Appearance
- **WHEN** Appearance is Dark
- **THEN** every tile previews its dark half, and the Sepia tile previews pocket Dark

#### Scenario: Picker is operable
- **WHEN** the user navigates the family tiles with the keyboard or a screen reader
- **THEN** they are one radio group with a name and a checked state per tile, and each tile's hit area is at least 44px by 44px

#### Scenario: Narrow phone
- **WHEN** the viewport is phone width
- **THEN** the tiles wrap into rows with no horizontal scroll and every label stays visible
