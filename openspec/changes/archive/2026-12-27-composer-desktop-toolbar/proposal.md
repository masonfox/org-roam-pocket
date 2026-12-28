## Why

Writing in Today's composers on desktop has no link or formatting tools: the toolbar is mounted only on touch devices, and typing `[[` is wired only into the CodeMirror editor, so composers never had it on any device. Mason chose full parity on 2026-12-27 (t_fe0fafa7).

## What Changes

- Both composers ("Add to today…" and the subtopic field, on any day) show the editor's inline toolbar above the field on devices without a touch keyboard.
- `Mod-k` opens the link picker in those composers.
- Typing `[[` opens the link picker in composers on every device.
- A toolbar chunk that cannot load leaves the composers usable without it.

## Capabilities

### Modified Capabilities

- `journal-today`: composer toolbar without touch, composer link shortcuts.

## Impact

`apps/web` only: `TodayScreen`, `ComposerToolbar`, `EditorToolbar`/`InlineToolbar` (which shortcuts to name). No server, data or dependency change. No new visual design.
