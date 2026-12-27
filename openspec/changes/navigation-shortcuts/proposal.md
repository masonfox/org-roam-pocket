## Why

Only the sidebar has a keyboard shortcut, and its setting sits under "Sidebar". Going to Today and starting a new note are frequent on a desktop, and Settings needs one obvious place to manage shortcuts.

## What Changes

- Add "Go to Today" (Alt+Shift+T) and "New note" (Alt+Shift+N) shortcuts, Option+Shift on a Mac, at 1024px and above.
- Settings (wide) gets a "Keyboard shortcuts" section and nav entry holding all three shortcuts. "Sidebar" keeps only the title.
- Each shortcut can be turned off, rebound and reset, per device. Recording refuses a combination another shortcut or the app already uses, and says which.

## Capabilities

### New Capabilities

None.

### Modified Capabilities

- `app-shell`: new shortcuts and Settings section; the sidebar shortcut's setting moves there.

## Impact

`apps/web/src/shell/` only. No server, API or data format change. No version bump.
