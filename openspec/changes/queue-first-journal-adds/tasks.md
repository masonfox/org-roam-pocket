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
