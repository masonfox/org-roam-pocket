## Why

Follow-up to `stable-composer-in-place-edit` (PR #104): Quick Add and section edit no longer jump on focus, but the "Add under" composer still wore the old boxed field with Add and Cancel in the page.

## What Changes

- The subtopic composer takes the section field's look: bare text, stars in the margin, a rule at the left.
- On touch, Cancel and Add move into the keyboard bar with the formatting chips.
- The Quick Add dock is hidden on a phone while the composer is open, as beside a section field.

## Capabilities

### Modified Capabilities

- `journal-today`: "Add under an existing topic".
- `theming-and-tokens`: the subtopic field no longer has a radius of its own.

## Impact

`apps/web` only (Today). No API, data or write-path change.
