# collapsible-sidebar (t_93ca05c8)

Mason approved the defaults and chose to go straight to build (no mockup gate).
Base: `015fcab5`. Proposal reviewed: `52fc6bd9`.

## Verdicts

- Author (dev): proceed.
- Independent reviewer (read-only subagent): revise, then proceed. All four points accepted:
  1. The shortcut setting is on the wide one-page Settings only, never the phone sub-screen (which
     shares the Sidebar title block and is reachable at any width).
  2. The collapsed header is tested on every screen kind (area, note, detail), not only notes.
  3. A resize across 1024px while focus is on a wide-only control is tested.
  4. AltGr: a key event with the `AltGraph` modifier state neither toggles nor records.

Disposition: proceed. User-facing change.

## Assumptions

- Recording needs Ctrl, Alt or Cmd; Shift alone only types a capital, so it counts as no modifier.
- "Editor commands" includes CodeMirror's default and history keys and clipboard keys, not only the
  app's own five, since taking any of them would break editing.
- A collapsed header holds the show button, Back and title (where the screen has them) and the
  status (the dot when saved, as on phones). Recent is reachable through quick search.
- Cmd-\ is also the 1Password autofill key on macOS; the approved default stays, and it can be
  changed in Settings.

## Acceptance criteria

- AC1: At 1024px and above only; below, nothing changes, even with a stored collapsed state.
- AC2: A button hides the sidebar fully; a visible control brings it back on every screen, notes too.
- AC3: The collapsed state persists per device.
- AC4: Cmd-\ (Apple) or Ctrl-\ (elsewhere) toggles, including from the editor and fields.
- AC5: The shortcut does nothing below 1024px, under a dialog, or during IME composition.
- AC6: Settings turns the shortcut off, records another, or resets it, stored on the device.
- AC7: Recording refuses no-modifier combinations and the app's own shortcuts.
- AC8: While collapsed, status stays visible and actionable, and Cmd-K and `/` open quick search.
- AC9: Keyboard focus is never left in the hidden sidebar.

## Test plan

Unit: `apps/web/src/shell/sidebar-shortcut.test.ts` and `sidebar-collapse.test.tsx`.
E2e: `apps/web/e2e/sidebar-collapse.spec.ts`. Each test name starts with its AC id.

| Id  | Verification                                                                     |
| --- | -------------------------------------------------------------------------------- |
| AC1 | e2e "AC1: below 1024px nothing changes" (390 and 820px, stored state collapsed)  |
| AC2 | e2e "AC2: the button hides the sidebar and a note screen can bring it back"      |
| AC3 | e2e "AC3: the collapsed state survives a reload"                                 |
| AC4 | e2e "AC4: the shortcut toggles from the note editor without changing the text"   |
| AC5 | unit "AC5: ignored below 1024px, under a dialog, composing, repeating and AltGr" |
| AC6 | e2e "AC6: a rebound shortcut" and "AC6: a disabled shortcut"                     |
| AC7 | unit "AC7: every editor keymap binding is refused"; e2e "AC7: refused keys"      |
| AC8 | unit "AC8: queued and conflict open their views"; e2e "AC8: search while hidden" |
| AC9 | e2e "AC9: focus is never left in the hidden sidebar" (shortcut, button, resize)  |
