# Task fixtures

Invented garden notes for `add-tasks-tab` (task extraction and completion).

- `extraction/`: edge cases for the task extraction (keyword sets, blocks, planning
  lines, repeaters, ranges, inherited tags, nesting). The TypeScript extraction and
  the Emacs oracle must agree on every heading (`npm run conformance`).
- `completion/`: one open task per file. The app completes the first task at a fixed
  instant (2026-12-20 13:42, local time) and Emacs does the same with `org-todo`
  `'done`; the bytes must be identical (apart from the whitespace Emacs re-pads
  between a title and its tags).

The oracle runs with `org-log-done` set to `'time` (Doom's default; recorded as
accepted, live value not checked, until the maintainer posts his own `M-:` result)
and the Doom keyword sequence from `conformance/sidecar/sidecar.el`.

No real titles, IDs or dates of real notes: everything here is invented.
