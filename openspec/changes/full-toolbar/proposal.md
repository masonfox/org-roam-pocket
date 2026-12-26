## Why

Section fields and composers offer four of the editor's seven toolbar actions, and no surface
has bold, italic or block quote. Mason asked for every action everywhere, in one row that
scrolls sideways (2026-12-26). Highlight is left out: org has no native syntax for it.

## What Changes

- Every formatting toolbar offers link, H−, H+, new sibling, list, TODO, tag, bold, italic
  and block quote, in one row that scrolls sideways, with a fade where more is off screen.
  Offline, section fields and composers still leave the link button out.
- Section fields may now change headings; the field's exact text is what is saved.
- New entries (Quick Add, subtopic, Add under) may hold complete `#+begin_quote` blocks and
  heading lines at the entry's own level or deeper.

## Impact

`apps/web` editor and journal toolbar code; `packages/org` `topicProblem`/`underProblem`
(shared by the client and `POST /api/journal`). No stored format or request shape changes.
