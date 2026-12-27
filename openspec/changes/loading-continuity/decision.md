# Decision

Reviewed proposal commit: `bee312cb` (base `2b395617`). Card t_8717d38c.

- Mason: chose to start implementing this plan; PR stays held for his review.
- dev: proceed. The plan's scope, non-goals and safety rules are consistent with the ask.
  Previews are kept in a separate memory with no `rev`, so they cannot become an edit base.
  One archived decision ("no cached note shown first") is superseded for display only.
- Delivery: apply in this same PR. No merge, ready, release, archive or deploy.
- Classification: user-facing.

## Acceptance criteria

- AC1: waits show nothing before 200 ms, a placeholder from 200 ms, a specific status from 2 s, one wait per screen, no minimum time.
- AC2: placeholders are static, themed, visible in forced colors, hidden from assistive technology; the status is announced once.
- AC3: feedback stays local (editor, pickers, move, queue, conflict, Show more), acts once, and failures are plain with Retry.
- AC4: the Tasks header is stable through code and data loading and failure; one `getTasks` per visit.
- AC5: sync details separate checking from a failed check; status vocabulary unchanged.
- AC6: returning within five minutes shows the same note or day at once, read-only, and always asks the server.
- AC7: a preview never becomes an edit base; drafts, conflicts, unsent saves and open subtopic text get no preview; the queue is unchanged.
- AC8: previews are bounded, memory only, and dropped by the app's own writes.
- AC9: each outcome of the check is handled (same, changed, offline copy, 404, failure with Retry, late answer).
- AC10: scroll position is restored on return; heading links and the user's own scrolling take precedence.
- AC11: Find restores query, mode, chip, pages, scroll and focus, then rechecks.

## Test plan

Planned files; replaced by exact test names once implemented.

| AC | Verification |
| --- | --- |
| AC1 | `useWait` unit tests (199/200/2000 ms); return-journey e2e |
| AC2 | placeholder unit tests; theme, forced-colors and axe e2e |
| AC3 | component tests per surface; WebKit editor-load e2e |
| AC4 | `TasksScreen` tests; `e2e/tasks-tab.spec.ts` |
| AC5 | `useSync` and sync screen tests; existing status tests unchanged |
| AC6 | `NoteScreen`, `TodayScreen`, `queries.test.tsx` preview tests |
| AC7 | "no preview" lookup tests; existing draft, save and offline specs unchanged |
| AC8 | `PreviewMemory` and eviction wrapper tests |
| AC9 | preview outcome tests on Note and Today |
| AC10 | router test; long note and long day scroll e2e (WebKit, Chromium) |
| AC11 | `FindScreen` tests; second-page back-navigation e2e |
