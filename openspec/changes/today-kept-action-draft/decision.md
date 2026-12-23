# today-kept-action-draft (t_fd1e9616)

Found by code reading in the review of t_c1afca0e, then reproduced: after a conflicting or
offline Move or Delete on Today, the pencils stayed enabled, and typing under another
heading replaced the stored draft, losing the move or delete.

Base: `36dbaa5` (main, 0.12.2). No spec delta: journal-today already requires that a draft
is kept and never silently overwritten.

## Decision

- A move or delete that does not save tells Today, which looks at the stored draft. A
  conflict shows the existing conflict notice; a change the server does not have shows the
  existing "“<heading>” has unsaved changes" notice. Pencils and adds wait, as for a kept
  section field.
- A 202 is committed on the server, so it is visible and nothing waits for it. Its draft
  only awaits the push, and `useSync` deletes it once the push is confirmed.
- Found on the same path: the one-shot save ignored what the server merged in. A merged 200
  left a draft, and a merged 202 kept one, that would have undone the upstream edit if
  saved. The one-shot save now takes the merged text.

## Acceptance criteria

- AC1: A conflicting Move on Today is announced, and another heading cannot replace its draft.
- AC2: The same for an offline Delete, naming the heading.
- AC3: After a 202 nothing is held.
- AC4: A move or delete the server merged leaves no draft that would undo the upstream edit.
- AC5: A Move or Delete that fails after a clean or merged 202 is stored, announced and holds
  the pencils. It replaces only a draft that awaited the push.
- AC6: Its draft is based on the 202's commit, also when the refetch has not landed.

## Follow-up after review of PR #121

A second action after a 202 was never stored: its one-shot save left the first save's draft in
place. That draft's commit is on the server, so the one-shot save now removes it first; every
other draft stays protected. A 202 that was read back is also cached at once, with its rev.



## Test plan

| Id  | Verification                                                                     |
| --- | -------------------------------------------------------------------------------- |
| AC1 | `apps/web/src/journal/TodayScreen.keptAction.test.tsx`, "a conflicting Move…"    |
| AC2 | `apps/web/src/journal/TodayScreen.keptAction.test.tsx`, "an offline Delete…"     |
| AC3 | `apps/web/src/journal/TodayScreen.keptAction.test.tsx`, "a 202 is on the server" |
| AC4 | `apps/web/src/journal/useSectionActions.test.tsx`, "a server-merged save…"       |
| AC5 | `apps/web/src/journal/TodayScreen.keptAction.test.tsx`, "a Delete that fails after a 202" |
| AC6 | `apps/web/src/journal/TodayScreen.keptAction.test.tsx`, "before the refetch lands" |

