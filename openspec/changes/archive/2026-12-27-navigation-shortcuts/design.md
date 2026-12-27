## Decisions

- One registry of three shortcuts (`shell/shortcuts.ts`) and one window listener. The sidebar keeps its storage keys, so a stored custom or disabled shortcut needs no migration.
- Today and New note call the same navigation as the sidebar links, so a screen saves its text as it does on a click (on leaving). Focus moves to the content. Already there: nothing happens.
- A press is named by the character typed, and with Alt also by the physical key. The typed name is tried first, so shortcuts recorded before this change still match.
- Two shortcuts can only share a combination if it was recorded before this change (or in another tab). A recorded one beats a default, and Settings says which is blocked.
- Recording and reset refuse another shortcut's combination even while that shortcut is off.

## Browser and system clashes

- Ctrl/Cmd+N is reserved by browsers, so not used.
- Alt+Shift+T is "focus the toolbar" in Chrome and Edge on Windows and Linux. Pages receive it first and can take it; F10 still reaches the toolbar. Kept; it can be rebound or turned off.
- Alt+Shift+N: no browser or system command found.
- On a Mac, Option+Shift+T and N otherwise type a symbol; preventing the key stops that.
