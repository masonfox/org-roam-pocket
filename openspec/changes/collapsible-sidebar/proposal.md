# Collapsible sidebar (focus mode)

## Why

On wide screens the sidebar is always there. A writer who wants only the note cannot hide it.

## What Changes

- A button hides the sidebar completely (no icon rail) at 1024px and above; another brings it back.
- The state is remembered on the device.
- Cmd-\ (Apple) or Ctrl-\ (elsewhere) toggles it, also while typing.
- Settings (wide page, Sidebar section) can turn the shortcut off, record another, or reset it.
  Stored on the device, not in the server settings file.
- While hidden, a header row holds the show button and the sync status.

## Non-goals

- No change below 1024px. No icon rail, resize handle or animation. No server or API change.
- No version bump (release-time versioning).

## Impact

- Spec: `app-shell`. Code: `apps/web/src/shell/`, one side-rail offset on the note screens.
