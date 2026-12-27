# Design

- `shell/sidebar-prefs.ts`: the collapsed flag (`orp-sidebar-collapsed`) and the shortcut
  (`orp-sidebar-shortcut`: absent = default, `off`, or a chord) in localStorage, read synchronously
  (no first-paint flash), following the `sidebar-title.ts` pattern, with a memory fallback.
- A chord is Ctrl/Alt/Shift/Meta plus one key, written `Ctrl-Alt-k`. The key is `event.key`
  lowercased; where Alt or a non-Latin layout changes the character, the physical key is used.
- Hidden means `collapsed && useWide()`; the sidebar is then not rendered, so nothing in it can hold
  focus. Below 1024px the stored flag is ignored.
- Focus: if it was in a control that the toggle removes (the sidebar, or the collapsed header's
  controls), or the toggle was a button press, focus moves to the counterpart button.
- The collapsed header reuses the sticky header. On a note it has no rule (C37's "no bar with a
  rule"). Sticky side rails and scroll targets get an offset so the header does not cover them.
- Recording refuses: no Ctrl, Alt or Meta; the quick search's Ctrl-K and Cmd-K; every editor binding
  (`editorKeymap`, CodeMirror's `defaultKeymap` and `historyKeymap`, including macOS variants) and
  clipboard keys. The list is static (no CodeMirror import in Settings); a unit test enumerates the
  real keymaps against it so it cannot drift.
- Recording listens on the record button itself and stops propagation, so no other shortcut fires.
  Escape, Tab or leaving the button cancels (no keyboard trap).
- The toggle ignores: below 1024px, an open `dialog` or `aria-modal`, IME composition, key repeat,
  AltGr, and events already `defaultPrevented`.
