# Batch 13 decision record: wide layouts and polish (tasks 13.1 to 13.3)

Status: implemented, 2026-12-17. Branch `masonfox/batch13-polish` from freshly fetched
`origin/main` **31cf3f59b42e29de2300142f25ff464bf91e1e5a** (review decisions 9–12, #17).
Classification: **light review**: layout, accessibility and CI; no new write path, no new route,
no proxy allow-list change, no token colour change.

Sources read: `tasks.md` section 13, `specs/app-shell` ("Accessibility baseline", "Layout at three
sizes", "Wide navigation", "Phone navigation"), `specs/theming-and-tokens` ("Space, radius,
elevation, touch, focus", "Reduced motion", "Type scale"), `specs/ci-pipeline` ("Required checks",
"End-to-end smoke"), the screen specs where they state layout (`read-view`, `search`,
`note-editor`, `link-picker`, `note-creation`, `moc-linking`, `sync-and-conflict`,
`journal-today`), `batch9-decision.md` (the 1280 px captures it marked out of date),
`batch10-decision.md`, `batch12-decision.md`, the worker rules (threat model, parallel batches),
`c03-flake.md`, and batch 11's Playwright set-up in its worktree (`apps/web/playwright.config.ts`,
`e2e/harness.ts`, the `e2e` scripts) so the two batches merge cleanly.

## Plan per task

### 13.1 Every MVP screen at 390, 820 and 1280 px

- One list of every MVP screen and how to reach it on the built app (`apps/web/e2e/screens.ts`,
  23 states): Today, a section open on a past day, Read for each note type (note, journal,
  person, MOC, literature), the missing-link sheet, Find (Recent, titles, full text), Edit, the
  link picker, the create sheet, the MOC picker, New (cards and title step), More, the blocked
  banner, the conflict view (Changed section, Whole file, Merge by hand) and Not synced.
- A layout audit run in the page (`apps/web/e2e/audit.ts`): the page must not scroll sideways;
  no visible control past the screen edge or cut off by a clipping parent; no text cut off in a
  box that clips it (a deliberate ellipsis or line clamp is allowed); no two visible controls
  overlapping (the visible part, clipped by scrollers; a pinned bar over scrolled content, a
  button laid over its own field and Today's pencil/plus pair, `data-overlap-ok`, are allowed);
  every control at least 44 × 44 px on the phone.
- Fix every gap the audit and the captures show; regenerate the out-of-date 1280 px captures
  of earlier batches (`npm run screenshots`) and capture the batch 13 set.

### 13.2 Accessibility pass

- Text follows the user's text size (dynamic type to 200%): every type token and fixed text size
  becomes "N × `--type-unit`", one unit being 1 px at the default size.
- axe (WCAG 2.0–2.2 A/AA and best practices) on every screen at 390 and 1280 px in Light and
  Dark: no serious or critical violation; headings in order.
- A focus ring on every control reached by Tab; none after a tap.
- Keyboard walkthrough: skip link first, then the navigation, then the screen; Escape closes
  every sheet and focus returns to its opener; Escape closes the link picker and the caret is
  back in the editor.
- Reduced motion: no animation, no transition.

### 13.3 The `e2e` CI job

- A job named exactly `e2e` running `npm run e2e` (build, then `playwright test`) with the same
  config and scripts as batch 11, so both batches' tests run in it after the merge.
- The ci-pipeline spec and the README name eight required checks; Mason adds `e2e` to the ruleset.

### Also

- The production build ships no component story page (the image carried `stories-*.js`).
- Review doc section 4i and questions 190 to 199.

## Acceptance criteria

| # | Criterion | Test |
| --- | --- | --- |
| AC1 | Every screen is usable at 390, 820 and 1280 px: no sideways scroll, nothing cut off or overlapping | `a11y.spec.ts` › `<screen>` › "spec: iPad portrait (usable layout at 390, 820 and 1280 px)" (23 tests); `screenshots-batch13.ts` runs the same audit on every capture, also with touch at 390 |
| AC2 | Every control on the phone is at least 44 × 44 px | `a11y.spec.ts` › `<screen>` › "spec: Touch target (44 by 44 px on a phone)" (23) |
| AC3 | No serious or critical axe violation on any screen, Light and Dark, 390 and 1280; headings in order | `a11y.spec.ts` › `<screen>` › "axe: no serious or critical violations, headings in order (Light and Dark)" (23) |
| AC4 | At 200% text nothing is cut off or overlaps, at 390 and 1280 | `a11y.spec.ts` › `<screen>` › "dynamic type: nothing clipped or overlapping at 200% text (390 and 1280 px)" (23); "dynamic type › text doubles at 200% and the layout follows it (390 and 1280 px)" |
| AC5 | Tab reaches every control with the 2 px accent ring; a tap draws none | "keyboard › spec: Focus ring by keyboard only" (six screens, 390 and 1280) |
| AC6 | Tab order, skip link, Escape and focus return | "keyboard › Tab order: skip link first, then the navigation, then the screen; …", "keyboard › Escape closes each sheet and focus returns to its opener", "keyboard › Escape closes the link picker and the editor has focus again" |
| AC7 | Reduced motion removes animations and transitions; sheets appear in place | "motion › spec: Reduced motion on" (also checks the sheet does animate without the preference) |
| AC8 | The smoke path works end to end | `smoke.spec.ts` › "End-to-end smoke: Today add-topic, search, read a link, edit and save" |
| AC9 | The production build and the image ship no story page | `dev-reload-build.test.ts` › "the production build › ships no component story page: …", "only the stories mode bundles the story page"; `scripts/docker-smoke.sh` lists `/app/public` |
| AC10 | A CI job named `e2e` runs the suite; no job renamed; docs name eight checks | `.github/workflows/ci.yml` (job `e2e`); ci-pipeline spec "Required checks"; README "Web app" |

## What was built

### Layout and accessibility fixes (13.1, 13.2)

Found by the audit (first runs: zero serious axe violations except one, all layout problems at
200% text except the heading order):

- **Type tokens scale** (`tokens.css`): `--type-unit: 0.0625rem`; `--text-*` and `--org-h*-size`
  are `calc(N * var(--type-unit))` with the spec's N (line heights in px, as `--text-code`'s,
  scale too). Values at the default size are unchanged. The `fs-*` utility (`app.css`:
  `fs-17` = 17 units) replaces every `text-[Npx]` class (23 places), the editor's 15 px and the
  org stars' 13 px. The root keeps the user's text size: the UI font moved from `html` to `body`
  (it set the root to 15 / 14 px). On iOS WebKit only (`@supports (font: -apple-system-body)
  and (-webkit-touch-callout: none)`), the root takes the Dynamic Type body size and one unit is
  1/17 rem, so the default setting is pixel for pixel as before and Larger Text scales the app.
- **Side effect, recorded as question 199**: with the root at 16 px, the rem-based column widths
  are what batch 9's comment says (672 px; 896 px from 1024 px; 1152 px for the note view). They
  were 630 px, 784 px and 1008 px.
- **Wrapping at large text**: the day stepper and its row wrap (`DayNav.tsx`); segmented
  controls wrap two by two (`flex-wrap`, `basis-[5.5em]`: equal widths at the default size, two
  per row from about 150%); the New preview path breaks anywhere and its text has a relative line
  height (it was 24 px, so lines overlapped at 200%).
- **Names**: the editor's H− and H+ were named "Heading level down/up", which does not contain
  the visible text (axe `label-content-name-mismatch`, serious): now "H−, heading level down" and
  "H+, heading level up" (question 195).
- **Heading order**: New's "Preview" and the conflict view's two side labels were h3 under the
  h1; now h2 with the same classes.
- **Reduced motion**: `animation: none` and `transition: none` (also on `::backdrop`), where it
  was 0.01 ms (question 194).
- **Overlap by design**: Today's pencil and plus boxes overlap by 20 px (Mason, 2026-12-16); the
  heading tools carry `data-overlap-ok` for the audit.

Checked and left as is: the focus ring (`:focus-visible`, 2 px accent, 2 px offset) was already on
every control; the segmented controls draw it on the label (`has-[:focus-visible]`). The editor
text keeps only its caret (question 193). The sheet's focus handling (`<dialog>` `showModal`,
focus back to the opener) already passed; the tests now hold it.

### The e2e suite and job (13.3)

- `apps/web/playwright.config.ts` and the `e2e` scripts are batch 11's, with one addition
  (`forbidOnly` on CI) and its own header comment. `@playwright/test` and `@axe-core/playwright`
  are dev dependencies of the web app.
- `e2e/app-harness.ts`: the built app (`vite preview`, port 4197 or the next free) with `/api`
  through the review proxy to the real API over a temporary bare remote (read-view, journal-days,
  moc-link/before; `ROOT_NOTE_PATH` the sample root map), and the conflict / refused-push states.
  Separate from batch 11's `e2e/harness.ts` (which requires a service worker in `dist/`); after
  the merge both can stay or be joined.
- `e2e/a11y.spec.ts` (98 tests) and `e2e/smoke.spec.ts` (1). Every wait is on the page or the
  remote (`expect(...).toBeVisible`, `expect.poll` on the remote head); there is no sleep and no
  timeout on a git operation beyond the config's ceilings (c03-flake.md). The only retry loop is
  the harness's cleanup on Windows `EPERM` (a git child may hold a file for a moment).
- CI job `e2e` (`ci.yml`): checkout, Node from `.nvmrc`, `npm ci`, `npx playwright install
  --with-deps chromium`, `npm run e2e`; 20-minute ceiling. No other job changed.
- `README.md` and the ci-pipeline spec ("Required checks", "Check names") list the eight.

### Production build

- `vite.shared.ts` `buildInputs(mode)`: the app page only, or with `--mode stories` the story page
  too. `vite.config.ts` uses it; `npm run screenshots` builds with `--mode stories` (its harnesses
  capture the story page). The dev server serves both pages either way.
- The Dockerfile no longer copies `stories.html`; `.dockerignore` no longer allows it;
  `docker-smoke.sh` fails if `/app/public` lists anything named like a story page.

### Screenshots

- `scripts/screenshots-batch13.ts` (last step of `npm run screenshots`): every screen of
  `e2e/screens.ts` at 390 (scale 2, touch), 820 and 1280 px in Light and Dark, plus six screens at
  200% text, into `docs/screenshots/batch13/` with a README table; each capture passes the layout
  audit or the run fails.
- The earlier batches' captures were regenerated by the same `npm run screenshots` run.

## Deviations and technical calls

- **Dynamic type is tested as "the root text size doubled"** (`html { font-size: 200% }`), which
  is what a browser's text size setting and, through `-apple-system-body`, iOS Larger Text do to
  this app. Real-device Larger Text stays a hand check (review doc 4i).
- **Icons keep their size at 200%** (question 191): WCAG 1.4.4 is about text; tap areas stay 44 px.
- **The axe run includes best-practice rules** and fails only on serious and critical ones.
  `color-contrast` hits on a status or org-syntax colour would be logged as OPEN ITEMS, not
  fixed (task 3.5 freeze); none occurred.
- **`frozen` colours**: no token value changed; `npm run contrast` unchanged.
- **The e2e harness is not batch 11's harness**, to avoid depending on code still in review;
  one file each, no shared state.

## OPEN ITEMS (product questions, in the review doc as 190 to 200)

1. Q190 text follows the device text size (Dynamic Type on iOS).
2. Q191 icons do not grow with text.
3. Q192 wrapping at large text.
4. Q193 the editor shows its caret, not the ring.
5. Q194 reduced motion is "none".
6. Q195 toolbar names "H−, heading level down" / "H+, heading level up".
7. Q196 no story page in production.
8. Q197 `e2e` as the eighth required check (Mason adds it to the ruleset).
9. Q198 heading order fixes (nothing to decide unless the look changed).
10. Q199 wider columns from the root text size fix.
11. Q200 at large text the note view's side column goes below the note (review r1, correctness-1).
12. axe raised no contrast finding on any frozen status or org-syntax colour (none to record).

## Hand checks (Mason)

- Larger Text on the iPhone (installed PWA) up to about 200%; a desktop browser's font size.
- VoiceOver walk and keyboard walk (review doc 4i).
- Reduced Motion on iOS / macOS.
- Make `e2e` a required check in the "main protection" ruleset.

## Known debt

- The two e2e harnesses (`e2e/app-harness.ts`, batch 11's `e2e/harness.ts`) are still separate;
  they could be joined (one remote, one preview server). Not needed for correctness.

## Follow-up: batch 11 merged (2026-12-17)

- **Merge** (`git merge origin/main`, 2abfd83, #18): the Dockerfile copies `sw-plugin.ts` and still
  not `stories.html`; `.dockerignore` and `scripts/docker-smoke.sh` keep both sides (the `/sw.js`
  check and the no-story-page check). The `e2e` job runs every `e2e/*.spec.ts`, so
  `e2e/offline.spec.ts` runs in it with no change.
- **Offline screens in 13.1 and 13.2**: `e2e/screens.ts` adds batch 11's nine states (read-offline,
  not-yet-cached, today-queued, queue-list, more-offline, new-offline, edit-offline, add-instead,
  flush-failed). Each is opened online first (the service worker controls the page, the device holds
  the copy), then with the network off (`load`). They get the same layout, touch-target, axe,
  heading and 200% text tests, and captures in `docs/screenshots/batch13/`.
- **Found and fixed**: a note that cannot be shown (not on this device offline; the server
  restarting) had no h1: the message is now the page's h1, same look (`EmptyState heading`). At
  200% text on a phone, a file path in the Not synced lists pushed the page sideways: paths now
  break anywhere, as on New.
- `npm run screenshots` now also runs batch 11's `scripts/screenshots-offline.ts` (its README said
  so, but the chain did not include it).

## Follow-up: review r1, correctness-1 (2026-12-17)

- **Finding**: at 1024 px and 200% text, the side column (19rem, so 608 px) left about 32 px for the
  note, Read and Edit included (reproduced with the new test before the fix: 32 px).
- **Fix**: a `rail` variant (`apps/web/src/app.css`): lg **and** a note container
  (`@container/note`, around the note view in `NoteScreen.tsx`) at least 40rem wide (18rem text +
  3rem gap + 19rem side column). The note view's grid, sticky side column and outline use `rail:`
  instead of `lg:` (`NoteScreen.tsx`, `EditorScreen.tsx`). rem follows the user's text size, so
  at large text the side column goes below the note (Read) or is not shown (Edit), as on a phone. At
  the default text size the layout is unchanged at 1024 and 1280 px (the container is 688 and
  944 px).
- **Test**: `e2e/a11y.spec.ts` › dynamic type › "note view at 1024 px and 200% text": Read and
  Edit at 1024 px, 100% and 200%: the text column is at least 18rem, the Read and Edit control
  fits inside it, the side column does not overlap it (beside it at 100%, below or hidden at
  200%), and the layout checks pass. Question 200.

## Follow-up: review r2, correctness-1 (2026-12-17)

- **Finding** (high): at 1280 px and 200% text the side column stacked, but the Read outline's
  wrapper was `hidden rail:block`, so the outline was not shown at all (read-view "Desktop read
  view"; question 200 said it goes below the note). The editor's side column was hidden the same
  way, which the note-editor requirement "Desktop and iPad editing layout" (outline and backlinks
  from 1024 px) does not allow either.
- **Fix**: `rail` keeps the grid, the sticky side column and its top margin; whether the outline
  (Read) and the side column (Edit) are shown is `lg` again (`hidden lg:block`). From 1024 px they
  are always shown: beside the note when it keeps 18rem, below it otherwise.
- **Test**: the dynamic type note-view test now runs at 1024 and 1280 px, Read and Edit, 100% and
  200%, and asserts the Outline navigation and Linked from are shown in the side column, below
  the article at 200% (it fails on `54196cc`). Question 200 reworded.
