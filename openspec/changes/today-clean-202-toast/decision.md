# today-clean-202-toast (t_8cb2ac05)

After a 202 whose commit was read back, a Move or Delete said "No connection. Your change is
kept on this device." and Delete offered no Undo, though the change is committed on the server.

Base: `db22ed5` (main, 0.13.0; first written on `91807f1`). Classification: `user-facing`.

## Decision

- Move adds no toast of its own. The shell's "Couldn't push to the repo." with Retry stays, as
  for any other save.
- Delete shows its usual toast with Undo, followed by "Couldn't push to the repo.". There is
  one toast slot, so it replaces the shell's; Retry stays reachable under Not synced.
- An Undo answered 202 is committed, so it is not reported as refused.
- After an Undo, the delete's draft that only awaited the push is removed.
- Unchanged: offline, conflict, and a 202 whose follow-up read failed.

## Acceptance criteria

- AC1: After a clean 202 on Move, the toast on screen is the push toast, not "No connection".
- AC2: After a clean 202 on Delete, the toast names the heading, says the push failed and
  offers Undo, which restores the text whether its own save is answered 200 or 202.
- AC3: Offline and conflict messages are unchanged, with no Undo.

## Test plan

All in `apps/web/src/journal/TodayScreen.keptAction.test.tsx`.

| Id  | Verification                                     |
| --- | ------------------------------------------------ |
| AC1 | "a Move answered 202 and read back…"             |
| AC2 | "a Delete answered 202 and read back offers Undo…" |
| AC3 | "an offline / conflicting Delete says why…"       |
