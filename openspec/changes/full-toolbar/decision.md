# full-toolbar (t_863404c9)

Base: `bfdc902d` (main).

## Decisions

- One action list everywhere. Offline, section fields and composers drop only the link button,
  as before.
- A section field saves exactly what it shows, so heading actions change the outline. New
  sibling there goes after the heading's own text: any children (not shown in the field) then
  belong to the new sibling. No byte outside the field changes.
- Composers and Add under: the first line is the new heading, its level fixed when added. H−
  and H+ on that line change nothing and say why. On later lines they work.
- New entries: heading lines are accepted only at the entry's level or deeper, so nothing
  already in the file can move under them. Shallower headings, and any `#+` line that is not
  part of a complete quote block, are still refused. So is an `:ID:` line under a heading line
  (found in review: it could repeat another note's ID).
- Bold and italic wrap each selected line's text (never its stars, bullet or outer spaces).
- Quote wraps body lines only, never a heading, planning line or drawer.

## Acceptance criteria

- AC1: Every surface offers the same ten actions.
- AC2: At 390px and 320px the bar is one row that scrolls sideways; every action is reachable,
  Cancel, Save/Add and Full screen stay fully visible, the page never scrolls sideways,
  targets are at least 44px, and a fade shows there is more.
- AC3: Bold, italic and quote apply and toggle off with exact bytes.
- AC4: Heading actions in a section field save exactly the field's text.
- AC5: Quote and allowed heading lines can be added from Quick Add, the subtopic composer and
  Add under; shallower headings are refused by the app and the API.

## Test plan

| Id  | Verification                                                                        |
| --- | ----------------------------------------------------------------------------------- |
| AC1 | `apps/web/e2e/full-toolbar.spec.ts` (action list per surface, phone and desktop)    |
| AC2 | `apps/web/e2e/full-toolbar.spec.ts` at 390 and 320 (WebKit), with screenshots       |
| AC3 | `apps/web/src/editor/commands.test.ts`                                              |
| AC4 | `apps/web/e2e/full-toolbar.spec.ts` (bytes read back from the fixture server)       |
| AC5 | `packages/org/test/journal.test.ts`, `apps/api/test/journal-api.test.ts`            |

## Classification

User-facing. Mason tests on his phone before any merge (`hold` label).
