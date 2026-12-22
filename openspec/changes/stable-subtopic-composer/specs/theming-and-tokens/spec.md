## MODIFIED Requirements

### Requirement: Space, radius, elevation, touch, focus
The system SHALL provide spacing steps 4, 8, 12, 16, 20, 24, 32 and 48, radii sm 4 (tag chips), md 10 (fields other than search and Today's composers, Today's queued entry cards), lg 12 to 16 (cards, sheets, the stranded subtopic field), a constant 22 for the Quick Add pill (round at one row, unchanged as it grows) and pill (buttons, search fields, filter chips, segmented controls), one sheet elevation `0 -8px 30px` ink at 25%, a 44px minimum touch target, a 56px tab bar plus the safe-area inset, and a 2px accent focus ring with 2px offset for keyboard focus only. A field edited in place (a section field, the subtopic composer) SHALL show its focus by its left rule thickening from 2px to 4px instead of a ring.

#### Scenario: Touch target
- **WHEN** any interactive control is measured on a phone
- **THEN** its hit area is at least 44px by 44px

#### Scenario: Focus ring by keyboard only
- **WHEN** a control is tapped with a finger
- **THEN** no focus ring is drawn, and when reached by keyboard the 2px ring is drawn
