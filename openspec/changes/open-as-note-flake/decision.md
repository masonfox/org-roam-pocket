# Open as note: the flaky long-day e2e (t_22c966bf)

## Root cause

A test fault, not an app fault. The test made the day long with `page.route` on
`**/api/notes/*`. The app's service worker takes control of the page part way
through the test. From then on WebKit sends the page's requests past the route,
even though the worker itself does not handle `/api` (observed here; Playwright's
docs advise blocking service workers when routing requests). "Open as note" reads the
note again, so when that read started under the worker it got the real, short
fixture note, and the last line did not exist.

Evidence, iPhone emulation, unchanged app:

- The failing screenshot shows the editor holding only the short fixture note.
- Instrumented runs: every failure had a note read, made while the worker
  controlled the page, that the route never saw and that returned the short
  text. Reads made before control were routed and long.
- With `serviceWorkers: 'block'`, 16 of 16 passed; with it allowed, 8 of 16 failed.

Users are not affected: they have no route, and the app showed exactly what the
server returned.

## Change

The test commits the long day to its temporary remote and drops `page.route`.
The service worker stays on, as it does for users, and every assertion is
unchanged. Blocking the worker would also pass, but would test a setup users do
not run.

## Limits of this test

- Mutation: removing only `scrollIntoView: true`, or only `v.focus()`, leaves the
  test green, because either one brings the cursor into view. Removing both, or
  the cursor move, turns it red. Focus itself is not asserted here.
- It does not tell a fresh read from the day screen's copy (the old test did not
  either). `apps/web/src/journal/open-as-note.test.tsx` covers that.

## Acceptance criteria

- AC1: the long-day e2e passes repeatedly on both devices.
- AC2: the test still fails if the end of the day is not brought into view.
- AC3: the app shows the end of a long day that the server really serves, with
  the service worker on.

## Test plan

| AC | Verification |
|----|--------------|
| AC1 | `npx playwright test open-as-note --repeat-each=15 --workers=2` is 30 of 30; `e2e-repeat.yml` with 150 iPhone runs has no failure |
| AC2 | Mutation: without the cursor move to the end, `e2e/open-as-note.spec.ts` fails on both devices |
| AC3 | `e2e/open-as-note.spec.ts` as changed: real remote content, worker allowed, last line fully in the viewport and not covered |
