# navigation-shortcuts (t_bb643bf9)

Mason decided the scope on the card. Base: `dd4a7568`. Proposal reviewed: `a64b60d7`.

## Verdicts

- Author (dev): proceed.
- Independent reviewer (read-only subagent): proceed. Notes taken into the build: focus after a
  navigation shortcut goes to the content (a click leaves it on the link); unsaved text is safe
  because the screen saves when it is left, not because of a blur; the dialog, composing and width
  checks are one function for all three shortcuts; the sidebar reads its old keys, with no copy.

Disposition: proceed. User-facing change.

## Assumptions

- Alt+Shift+T kept although Chrome and Edge use it to focus the toolbar on Windows and Linux: a
  page may take it, F10 still reaches the toolbar, and it can be rebound or turned off.
- A turned off shortcut still reserves its combination, so turning it on never makes two share keys.
- A sidebar shortcut already recorded as a new default wins; Settings says the other is blocked.
- A navigation shortcut pressed on its own screen does nothing, so a field being typed in keeps focus.
- Phones and widths under 1024px have no shortcuts and no sub-screen for them.

## Acceptance criteria

- AC1: Alt+Shift+T goes to Today and Alt+Shift+N to New note (Option+Shift on a Mac), matched on
  the physical key, with the sidebar shown or hidden.
- AC2: They work from the editor and fields; unsaved text ends as after clicking the sidebar link.
- AC3: Nothing happens below 1024px, under a dialog, or during IME composition.
- AC4: Each shortcut can be turned off, rebound and reset, stored on the device.
- AC5: A stored custom or turned off sidebar shortcut survives the upgrade.
- AC6: Recording and reset refuse another shortcut's or the app's combination, and say which.
- AC7: Settings has a "Keyboard shortcuts" section with its own nav entry; Sidebar keeps the title.

## Test plan

Unit: `apps/web/src/shell/shortcuts.test.tsx`. E2e: `apps/web/e2e/nav-shortcuts.spec.ts`. Each test
name starts with its AC id.

| Id  | Verification                                                                                  |
| --- | --------------------------------------------------------------------------------------------- |
| AC1 | unit "AC1: matched on the physical key"; e2e "AC1: the links name their shortcuts"            |
| AC2 | e2e "AC2: ... from the editor by the shortcut" (and by the link) and "AC2: text in Today’s"   |
| AC3 | unit "AC3: ignored below 1024px, under a dialog, composing"; e2e "AC3: nothing happens"       |
| AC4 | unit "AC4: each rebinds and turns off"; e2e "AC4: rebound shortcuts" and "AC4: a turned off"  |
| AC5 | unit "a stored sidebar shortcut" (three AC5 tests); e2e "AC5: a stored custom or turned off"  |
| AC6 | unit "collisions" (AC6 tests); e2e "AC6: recording refuses"                                   |
| AC7 | e2e "AC7: Keyboard shortcuts is its own section"; `settings-sections.test.tsx` section order  |
