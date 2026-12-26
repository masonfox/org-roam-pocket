# editor-spellcheck

Card: t_dd646733. Disposition: proceed (spellcheck on, autocorrect off: Mason's choice, on the card).

## Acceptance criteria
- AC1: the note editor, a journal section editor and "Merge by hand" have `spellcheck="true"`.
- AC2: the same editors keep `autocorrect="off"`.
- AC3: a read-only editor paints no spelling underlines, so spellcheck is not tied to `editable`.
- AC4: the version is unchanged (release-time versioning).

## Test plan
| AC | Verification |
| --- | --- |
| AC1 | `apps/web/src/journal/spellcheck.test.tsx` (failed before the fix) |
| AC2 | `apps/web/src/journal/spellcheck.test.tsx` |
| AC3 | Manual, headed Chromium: underlines on editable text; none on `contenteditable="false"` text, including after switching a typed-in field. WebKit: not verified (the automated build drew no underlines at all) |
| AC4 | `git diff origin/main -- package.json package-lock.json` is empty |

Classification: user-facing.

## Notes
- "Merge by hand" uses the shared setup, so it gets spellcheck too. Wanted: it edits the same prose.
- Org syntax (property names, IDs, keywords) can be underlined. An underline changes no text.
