# Decision: fix-done-list-checkbox

Classification: `user-facing` (bug fix, card t_a29ffa2a)

## Context

Tasks > Agenda > Done listed a completed task with an UNCHECKED checkbox (Mason's phone screenshot). The note itself was correct (`DONE` + `CLOSED`), so extraction is right. Root cause: `TaskRow` took its checked state only from the completion hook's transient `lingering` flag (`done={lingering}`), so a row that is closed in the notes, rather than just completed this session, always rendered open. Same flag drove the strike-through.

## Verdicts

- **dev (author)**: `proceed`. One-component fix, regression test written first and seen failing.
- **Review**: Multi Review subagents at the head SHA, attested on the PR (Orca-free pilot).

## Decisions

1. A row is checked when `lingering || keyword is DONE/KILL`. Title is struck through on the same condition. The keyword text is unchanged (KILL stays KILL).
2. Pressing a checked closed row is a no-op. Reopening from the Done list is out of scope (spec "not in this version: edit a task's keyword other than to DONE"). "Toggling both ways" is the existing complete + Undo path, which is untouched (`completion.test.tsx` runs unchanged).
3. No data/API change; no completion-hook change.

## Acceptance criteria

- AC1: Rows in the Done list (DONE and KILL) render a checked box (`data-checkbox="done"`, `aria-pressed="true"`) with a struck title.
- AC2: Open rows in Agenda/Backlog still render unchecked.
- AC3: Pressing a checked Done row does not call `onComplete`.
- AC4: Completing a task and Undo still work and persist to the note.
- AC5: `npm run test`, `lint`, `typecheck`, `build` pass; version bumped to 0.4.2.

## Test plan

| AC | Verification |
| --- | --- |
| AC1 | `apps/web/src/tasks/TasksScreen.test.tsx` › "a DONE and a KILL row in the Done list show a checked box..." (failed before the fix) |
| AC2 | `TasksScreen.test.tsx` › "open rows in Agenda stay unchecked" |
| AC3 | `TasksScreen.test.tsx` › "pressing a checked Done row does not call onComplete" (failed before the fix) |
| AC4 | existing `apps/web/src/tasks/completion.test.tsx` (complete, Undo, conflict) green, unchanged |
| AC5 | CI jobs lint, typecheck, unit, build; local `npm run test/lint/typecheck/build` |

## Disposition

`proceed`.
