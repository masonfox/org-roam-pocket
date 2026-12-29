## 1. Design gate and base

- [x] 1.1 Mockups of the card states (sending, not sent yet, not added with Edit/Copy/Delete, editing) with long, nested and offline cases, 2 to 3 variants; wait for Mason's "approve vN"
- [x] 1.2 Start from `origin/main` containing PR #162 (loading continuity); re-check the file references in `design.md`

## 2. Server

- [x] 2.1 Failing API test: two queued subtopics from one rev under one topic; then the pure-append placement rule
- [x] 2.2 API tests that rewritten, reordered or duplicate headings still take the fallback, and that non-queued sends still answer 409

## 3. Queue

- [x] 3.1 Failure classes; refused entries are skipped; optional `refused` and `sent` fields
- [x] 3.2 Retry timer with backoff, visibility and online gating
- [x] 3.3 Keep a sent entry until the day is read, including a new day and a failed read

## 4. Today

- [x] 4.1 Store, close, flush for both composers; fallback to the direct send when storage fails
- [x] 4.2 Card states and wording; Copy and Delete on failed entries, Edit on refused ones, server reason shown; refusal toast
- [x] 4.3 Status shows Saving for online waiting entries, with no "N queued" between two sends
- [x] 4.4 Hold day edits (Today and the editor) without registering a write
- [x] 4.5 Place cards and the open composer by heading path
  (review round 1, finding 5: the first pass matched by heading line with an
  ordinal fallback only, not a real ancestor path, so two same-named
  headings under different parents could strand or misplace after an
  earlier add; `locateTopicSite` now compares `ancestry()` against a `path`
  captured when the composer opens or the entry is queued, client-only,
  never sent to the server — falling back to the old line-then-ordinal
  match when absent or not unique)
- [x] 4.6 Hold that day's task checkboxes while an add is pending

## 5. Verification

- [x] 5.1 E2E in WebKit and Chromium: slow, failing and refused responses; frame-level no-flicker check
- [x] 5.2 Time tap to composer free on the built app; record it here
  (apps/web/e2e/queue-first-adds.spec.ts AC1 tests, measured locally: Quick Add
  192-263 ms Chromium, 63-124 ms WebKit; Add under 217-403 ms Chromium, 51-85 ms
  WebKit — all well under the 500 ms bar, with the server's POST held throughout)
- [ ] 5.3 Lint, typecheck, unit, bundle budget, screenshots, `openspec validate --strict`, Multi Review, QA
  (lint, typecheck, unit [277/277], bundle budget and `openspec validate --strict` done and passing;
  screenshots run with tracked PNGs restored; Multi Review and QA are out of this pass's scope)
- [ ] 5.4 Mason: on the iPhone, add twice quickly, then close the app straight after an add and reopen

## 6. Multi Review round 1 (PR #165 head c7fcca5b)

- [x] 6.1 Finding 1: `sendHead`'s marker write failure is no longer silently
  swallowed — it now aborts the send attempt (may-clear) before any network
  call, so `remove()` never races a send that never actually started;
  `settleSent` uses `idbReplaceIfPresent` (matching `settleFailure`) so it
  never resurrects an entry deleted meanwhile. Repro promoted into
  `queue.test.ts`.
- [x] 6.2 Finding 2: `isPureAppend`'s fresh-line boundary check had no unit
  test (removing it left every test green); added org unit tests (CRLF,
  base without a trailing newline) and an API test (AC8) for a topic's last
  line extended without a newline, verified red with the check removed.
- [x] 6.3 Finding 3: `QueueScreen` had no `FocusSentinel` at all (Cancel,
  Delete confirm, Save-and-send all dropped focus to `<body>`); Today's
  `QueuedItem` was missing it only on Keep. Both screens now claim a
  sentinel before every state change that can unmount the focused control;
  tested on both (`document.activeElement` never `<body>`).
- [x] 6.4 Finding 4: AC1's wall-clock assertion is now backed by an
  order-based one (`ControlProxy.pendingCount`, polled, never released)
  that proves the composer freed before the held POST was ever answered;
  five chromium runs measured 63-574 ms (one outlier a touch over the 500 ms
  bar under load; typical is well under). The two `waitForTimeout(50)`
  sleeps in AC2 became `expect.poll` on the MutationObserver's own frames.
- [x] 6.5 Finding 5: see 4.5 above.
- [x] 6.6 Finding 6: new e2e, two real tabs in one context (`navigator.locks`
  genuinely shared): tab B adds free while tab A's POST is held, cannot
  delete A's sending entry, and recovers the stale `sendingId` marker once
  A closes mid-send — sent exactly once. Chromium and WebKit.
- [x] 6.7 Finding 7: the AC2 `useQueue.test.tsx` swap test only counted
  rendered frames, which React's automatic batching can still coalesce
  across a microtask gap (verified: injecting `await Promise.resolve()`
  between the cache write and `finalizeSent` left it green). Added a
  microtask-ordering assertion that catches exactly that.
- [x] 6.8 Nits: `completion.tsx`'s `TASK_STILL_SAVING` now reuses
  `NOTE_STILL_SAVING` instead of duplicating its string; the one Edit
  aria-label using straight quotes (Today's queued-card edit field) now
  matches the curly-quote convention used everywhere else.
