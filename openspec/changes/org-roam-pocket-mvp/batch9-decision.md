# Batch 9 decision record: journal and Today (tasks 9.1 to 9.3)

Status: implemented, 2026-12-16. Branch `masonfox/batch9-journal-today` from freshly fetched
`origin/main` **a4e8a31428e8c8785f8f916435ec5d5a0d88bbfd** (batch 8, note creation, #12).
Classification: **user-facing** (Today is the start screen, a new write route, the New tab's
journal shortcut, journal days in the link picker).

Sources read: `tasks.md` section 9, `specs/journal-today`, the journal parts of
`specs/link-picker` ("Link to yesterday") and `specs/note-creation` (the New tab shortcut),
`design.md` D5 (offline queue and idempotency ids, for the request shape only) and D14 (typed
routes, Query, writes invalidate), `batch8-decision.md` (the create path this reuses),
`b8-decisions.md` (Mason's batch 8 decisions: nothing of them is built here; the restart and
blocked messages are reused from shared constants), `c03-flake.md`, the worker rules' threat model
(2026-12-16), and the code: `apps/api/src/{server,git/repo}.ts`, `apps/web/src/{router,shell/*,
create/*,read/*,editor/LinkPicker}.tsx`, `packages/org` (`parseOrgDocument`, `indexFile`), the
oracle sidecar.

## Plan per task

### 9.1 Journal file text and appends (`packages/org/src/journal.ts`, `POST /api/journal`)

- Pure functions, not a row of the batch 8 `TEMPLATES` table: the file name is the date (no slug),
  the ID is the date, the title is computed, and the table's rows drive the New tab's cards.
  `journalTitle` (`%B, %d %Y (%a)` in English, day not zero-padded: `December, 5 2026 (Sat)`),
  `journalPath`, `newJournalText`, `appendTopic`, `appendUnderTopic`, `journalHeadings`,
  `findTopic`, `relocateTopic`, `dayNodeOf`, `fileIdOf`, plus day arithmetic on date IDs
  (`parseDayId`, `addDays`, `dayIdOf`).
- Byte rules (open items 1 to 5): every existing byte kept; a topic goes after the last byte (a
  missing final line break is added first); text under a topic goes after the last non-blank line
  of the topic's subtree; new lines use the file's first line break; lines that would change the
  outline are refused.
- Goldens under `fixtures/journal/` (before → after) for a new single-digit day, trailing blank
  lines, no final newline, nested subheadings, CRLF and a UUID ID; the oracle indexes the "after"
  set (`npm run conformance`, new CI step in the existing `conformance` job).
- One route `POST /api/journal`, body `{ date, topic: {heading, body?} | under: {ordinal, line,
  baseRev, text}, device?, queueId? }`. It reuses the batch 8 create machinery: the shared
  fetch / rebase / commit / pre-push checks / push loop was lifted out of `createLocked` into
  `commitBeside`, which both now call. `queueId` is accepted and written as a `Pocket-Queue-Id`
  trailer: room for D5's idempotency id, not yet used for de-duplication (batch 11).
- The day's file: `journal/<date>.org` at HEAD, else the file the index has with the date as its
  ID (a day Emacs filed elsewhere), else none. A new topic on a day with no file creates it (after
  the case-variant and `.gitignore` checks of batch 8); text under a topic of a day with no file
  answers topic-changed.

### 9.2 Today (`apps/web/src/journal/*`, router, shell)

- Today stays the start screen (`/` already was). New typed route `#/today/<date>` (an invalid
  date falls back to today). Title, ‹ Today ›, a native `<input type="date">`, the day's text in
  the read view with **Add under** after each top-level topic, **Open as note**, and **Add to
  today** (beside the title from 768 px, full width under it on phones; see "Mason's layout
  feedback" below).
- The add field opens and takes focus inside the tap (`flushSync` then `focus()`, so iOS opens the
  keyboard), and the form scrolls clear of the tab bar.
- Empty state, offline sentence, one write at a time (shared with creates), and the index and the
  day's note refreshed after a write.
- New tab: the journal stub becomes "Or add a topic to today's journal", which opens Today with
  the field open.
- Link picker: a journal day is described by its title (spec "Link to yesterday").

### 9.3 Device-local dates (`apps/web/src/journal/clock.ts`, `requests.ts`)

- An injected `Clock` (router context, default `systemClock`); `today(clock)` is the device's
  local date; `useDeviceDay` turns over at local midnight (a timer, plus `visibilitychange` and
  `focus`, since timers stop while the phone sleeps).
- A form captures its day when it opens (the shown day, or the clock's today at that tap); the
  request carries that date, so text started at 23:50 and sent at 00:10 goes to the earlier day.

## Acceptance criteria

- **AC1** `journalTitle`, the new file text and both appends are byte-identical to the goldens;
  the goldens index in the Emacs oracle with 0 mismatches (title, date ID, tags).
- **AC2** Every `journal-today` scenario has a passing test named `spec: <scenario>`; "Link to
  yesterday" in the picker tests.
- **AC3** `POST /api/journal`: one `#pocket:` commit touching only the day's file; fast-forward
  push; the same queue as saves and creates; overlapping edits never joined (409, nothing
  committed); a UUID-ID day keeps its ID and every other byte.
- **AC4** Byte preservation: a journal write adds exactly the new day or changes only the added
  bytes of the day, every other blob identical, in each fixture set as stored, CRLF and mixed.
- **AC5** Review mode can write a journal day (only to its temp remote); the default proxy
  cannot; the allow-list matches only the exact path.
- **AC6** Today: title, stepper, date input, topics through the read view, Add to today one tap
  from launch (Playwright tap count), add under a topic, empty state, offline sentence.
- **AC7** `#/today/<date>` survives reload, hash change and Back.
- **AC8** Midnight, DST, UTC+14 / UTC−11, month and year ends and the leap day, with an injected
  clock; the 23:50 → 00:10 case.
- **AC9** Screenshots 390/820/1280 × Light/Sepia/Dark: Today with topics, empty today, add field
  focused, add under, a past date picked, offline.

- **AC11** Heading hierarchy (Mason's design task, 2026-12-16): nested sections, h2 to h4, sizes,
  space and indent from tokens, stars in the margin (aria-hidden), one quiet add per top-level
  topic, quiet pencils, the same rendering in Read; `--org-star` checked by `npm run contrast`.
- **AC12** Day header and composer (Mason, 2026-12-16): kicker, title, one compact row (stepper
  "‹ Sat 12 | Today | Mon 14 ›", calendar button opening the native picker, quiet "Open as
  note"), no visible date input; the "Add to today…" composer pinned above the tab bar below
  1024 px and under the header from 1024 px; Enter adds, Shift+Enter a new line; one tap to type.
- **AC13** A plus on every heading (Mason, 2026-12-16): "Add under <heading>" at every level
  writes level+1 at the end of that subtree; its composer opens at the insertion point, indented,
  stars in the margin; one composer or section at a time.
- **AC10** Edit a heading in place (Mason, 2026-12-16): a pencil on every heading opens that
  heading's own section as a field on Today; Save is the note save with the section spliced in at
  the loaded rev (no new write path); every byte outside the section is unchanged; Conflict keeps
  the draft and commits nothing; the section field and the editor share one draft per note.

## Test plan (all named tests exist and pass)

| AC | Test |
| --- | --- |
| AC1 | `packages/org/test/journal.test.ts` (29 tests): "spec: New journal file text", "spec: Single-digit day", "every month name in English…", "golden files (fixtures/journal)" (one test per case), "the CRLF golden really is CRLF…", "the goldens index with the app…"; `npm run conformance` step "journal goldens" (`--notes-dir fixtures/journal/notes`: files=6 nodes=6, 0 mismatches) |
| AC2 | `journal.test.ts` › "spec: Append at the end", "spec: Append to a topic", "spec: UUID-ID journal file"; `apps/web/test/today.test.tsx` › "spec: Existing entry…", "spec: Time to first keystroke…", "spec: Pick a past date…", "spec: No entry yet…", "spec: Append at the end (through the screen)", "spec: Append to a topic (through the screen)", "spec: UUID-ID journal file…", "spec: Written offline before midnight, synced after…"; `apps/web/src/editor/LinkPicker.test.tsx` › "spec: Link to yesterday (journal-today)…" |
| AC3 | `apps/api/test/journal-api.test.ts` (27 tests: new day; Emacs created the day meanwhile; case variant 409; append; under; merged change elsewhere; topic added before; overlap 409; renamed 409; wrong place 409; UUID day; by-ID path; CRLF; 400s; extra fields dropped; unknown base 400; 403; blocked 503; 502; push race; race removes the topic 409; busy 503; push throws 504; lost answer verified 200; fast-forward fails 200 + restart; one write at a time) |
| AC4 | `apps/web/test/byte-preservation.test.ts` › "byte preservation through journal writes (batch 9)" (6 tests: edge-notes and read-view × as stored, CRLF, mixed; expected bytes computed in the test, not by `appendTopic`) |
| AC5 | `apps/web/test/review-mode.test.ts` › "journal (batch 9) lands in the temp remote as one #pocket: commit" and the rejected variants (`/api/journal/`, `?x=1`, `//journal`, `%2F`, `/api/journal/2026-12-03`, `/api/journals`, other methods, non-JSON, override header); `api-proxy.test.ts` (the default proxy answers 405) |
| AC6 | `today.test.tsx` (16 tests); `apps/web/scripts/screenshots-today.ts` tap count (1 tap from launch to a focused "New topic for today" in Chromium at 390 px, touch; fails above 2) |
| AC7 | `apps/web/src/router.test.tsx` › `routerPath` cases `#/today/2026-12-15`, `#/today/2026-02-30`, `/x`, `?x=1`, `/yesterday`; "batch 9: #/today/<date> opens that day on reload, on a hash change and on Back" |
| AC8 | `apps/web/src/journal/clock.test.ts` (11 tests: 23:59:59 / 00:00:00, midnight turn-over, foreground re-read, DST spring and fall in America/New_York, Pacific/Kiritimati, Pacific/Pago_Pago, month and year ends, leap day, 23:50 → 00:10); `today.test.tsx` › "spec: Written offline before midnight, synced after…", "the field opened before midnight writes to the day it showed…" |
| AC10 | `journal.test.ts` › "spec: Edit a heading in place (sections: Mason, 2026-12-16)" (first, middle and last section; with children; deeply nested; CRLF; no final newline; structure typed in the field saved as typed; `editedSection`); `today.test.tsx` › "spec: Edit a heading in place (Mason's decision, 2026-12-16)" (pencils and the field's slice, one at a time, adds wait, Cancel discards; edit, save: one commit, only the section changed, the view shows the saved text; Conflict when the same section changed elsewhere; a section draft survives a reload; the editor and the section field share the draft); `byte-preservation.test.ts` › batch 9 (a section with a child and a last section, edited through `POST /api/notes/:id/save`, × 2 sets × 3 line-break variants) |
| AC12 | `today.test.tsx` › "the day stepper and Today…" (labels, Today highlighted only on today, no visible date input), "the stepper labels across month and year ends", "the calendar button opens the native picker (showPicker) and picking navigates", "spec: Pick a past date" (the overlaid input without showPicker), "spec: Time to first keystroke", "the first topic creates the day" (Shift+Enter then Enter), "a line that would change the outline…" (Enter does not send), "on another day it says "Add to <short date>…" and writes to the day shown", "is pinned above the tab bar below 1024 px and sits under the header from 1024 px"; `AppShell.test.tsx` (one composer); `screenshots-today.ts` `checkLayout` (measured at 390, 820, 1280 × 3 themes: title one line, one day row inside the screen, no visible date input, the composer's bottom on the tab bar's top below 1024 px, under the day row at the content's width from 1024 px; also 1440) and the tap count (1) |
| AC13 | `journal.test.ts` › "a plus on every heading… level+1 at the end of that subtree" (6 tests: level 1, 2 and 3 with children, a heading without children, the last heading and no final newline, CRLF); golden 2026-11-23 step `**** Netting` under `*** Chard` (conformance); `today.test.tsx` › "a plus on every heading" (the composer at the insertion point with its indent and `***` stars; plus at levels 1, 2, 3 through the screen; one at a time) and the hierarchy test (names "Add under <heading>", pencil then plus after each heading, quiet); `byte-preservation.test.ts` batch 9 (a plus on a level-2 heading) |
| AC9 | `apps/web/scripts/screenshots-today.ts` (part of `npm run screenshots`) → `docs/screenshots/batch9/` (63 images: 7 states × 390/820/1280 × Light/Sepia/Dark, + README; recaptured after the day header, composer and plus) |
| AC11 | `apps/web/src/read/OrgView.sections.test.tsx` (5 tests: levels to h2/h3/h4 with anchors; nesting incl. a skipped level and body in its own section; aria-hidden stars per level, not in the heading's name; `outlineOf`; the indent, space and star CSS and tokens, `--org-star` an alias in 3 themes); `today.test.tsx` › "heading hierarchy (Mason, 2026-12-16): nested sections, one quiet add per topic, a pencil per heading"; `screenshots-today.ts` `checkHierarchy` (measured in Chromium at 390, 820, 1280 × 3 themes); `npm run contrast` (`--org-star` 3:1); `screenshots-read.ts` → `docs/screenshots/batch4/` (390/820/1280) |

The end-to-end tests run the real API and git against local bare remotes; they wait on the
request's promise and on the UI, never on a fixed time limit (`c03-flake.md`).

## What was built, and deviations

Built as planned. Deviations and technical calls:

- **`commitBeside`.** Batch 8's create loop was moved, unchanged in behaviour, into
  `NotesRepo.commitBeside(prepare, trailers)`; `createLocked` and the new `journalLocked` both
  call it. All batch 8 create tests pass unchanged.
- **Under a topic: identification.** The client names the topic by its ordinal among all
  headings and its exact line, plus the commit it read (`baseRev`). The server finds that topic
  in the base text, relocates it in the current text (same line, same occurrence), and writes only
  when a three-way merge of the base-text append onto the current text equals the direct append
  on the current text; otherwise 409 topic-changed, nothing committed. So an Emacs edit elsewhere
  is merged, and an edit in the same place is never joined.
- **A new topic** appends to the latest text of the day, whatever changed since the client read
  it (a topic never touches existing bytes).
- **Path by date ID.** A day file Emacs keeps at another path with the date as its `:ID:` is
  written there; no second file is made.
- **`queueId`** is accepted and recorded as a trailer but not used for de-duplication (batch 11).
- **`addToJournal` is optional on `NotesApi`** so the existing test doubles compile; an API without
  it answers "Could not add to the journal. Nothing was added."
- **Messages.** The restart sentence reuses one constant (`RESTARTING_CREATE` /
  `RESTARTING_JOURNAL` in `client.ts`, the create path now uses its constant with the same text);
  the blocked message is the server's shared `WRITE_BLOCKED`. Nothing from `b8-decisions.md` is
  implemented here.
- **Screenshots found a layout bug**, fixed before the final capture: the floating button covered
  the end of the day and, disabled, was see-through over the offline sentence. Today now pads its
  bottom below `lg`, the disabled floating button is solid, the offline sentence sits under the
  day controls, and an opened form scrolls clear of the tab bar.
- **Mason's layout feedback (2026-12-16, review kit at about 760 px).** "Add to today" had wrapped
  onto its own row below the stepper. Now, from 768 px (Tailwind `md`; the screenshots check 820
  and 1280) it sits on the title's row, right-aligned and centred with the title line (the "TODAY"
  / "JOURNAL" label moved above that row), and the stepper, date input and "Open as note" sit on
  one row beneath with no wrapping. On phones it is a full-width primary button directly under the
  title; the floating button (and the bottom padding it needed) is gone, so nothing covers the
  day. The stepper row wraps cleanly at 390 px (‹ Today › on one row, the date and "Open as note"
  on the next). At 1280 px the content column is about 520 px wide, so the title itself wraps onto
  two lines beside the button. The harness now fails if the button is not centred with the title,
  not right of it, or the controls wrap at 820 or 1280, or if the button is not full width under
  the title at 390; the tap count is still 1, and every touch target is at least 44 px.
- **"Add under" writes a subtopic (Mason, 2026-12-16).** `appendUnderTopic` now writes
  `subtopicOf(text)` (first line the heading, the rest its body) as a heading one level below the
  target, at the same place as before (the end of the subtree). `underProblem` checks it as a
  topic. The request keeps its shape (`under: {ordinal, line, baseRev, text}`), so the server,
  the merge rule and the batch 11 queue entry are unchanged. Goldens 2026-11-23 (a level-3
  subtopic under `** Bed two`, a subtopic under a topic with children, one under a topic with
  body text and no children) and 2026-11-24 (CRLF) were regenerated and re-checked by the
  oracle. The field is labelled "New subtopic under “X”" with the placeholder "Subtopic on the
  first line, its text on the next lines".
- **Edit a heading in place (Mason, 2026-12-16).** Every heading on Today, at any depth, has a
  quiet pencil ("Edit “<heading>”", 44 px) that opens its section as a CodeMirror field in place
  (`SectionEditor`, a lazy chunk, the editor's own setup). A section is the heading line and its
  own body up to its first child or the next heading (`headingSections`, `sectionText`,
  `spliceSection` in `packages/org/src/journal.ts`). It is not a new write path: the field's
  text is spliced into the full text loaded at its rev and sent through `useSaveFlow`, the
  editor's save flow (base rev, the device draft under the note's one key, keepalive, Not synced,
  Conflict: draft kept, nothing committed; the server's three-way merge never joins overlapping
  edits). No server change. A remote change that arrives while the field is open is mapped
  around it as in the editor. Save closes the field unless there is a conflict; Cancel discards
  the field's changes and its draft (refused, and the field stays, while a save is in flight).
  Round 1 of the review: the field commits only on Save (`useSaveFlow`'s `manual` option: no idle
  save, nothing sent on leaving, on `online` or on a storage failure; the draft is kept on the
  device), so Cancel never leaves an idle-saved edit behind. A Save that ends Not synced, or a
  conflict once closed, closes the field as `kept`: the Query cache keeps the server's text and
  rev, Today shows "“<heading>” has unsaved changes on this device…" (or the conflict notice),
  and every pencil and plus of the day waits. Each opening of the field is a session; a late
  close of an earlier session (a Save still out while you stepped to another day) never closes
  the open one.
  On load, a draft of the day that changes exactly one section (`editedSection`) reopens that
  section's field with "Unsaved changes from this device."; any other draft (several sections, or
  a conflict) shows a notice pointing to the note view, and the pencils wait, so neither surface
  overwrites the other's draft. One section at a time; while one is open, "Add to today" and
  "Add under" are disabled with "Finish editing “<heading>” first." After a save, Today shows the
  saved text at once and then the server's rev (D14 rule 4). Offline: the pencils are disabled
  with the journal's offline message ("Adding to or editing the journal needs a connection"), as
  the adds are.
- **Desktop width, shell-wide (Mason, 2026-12-16; pulled forward from batch 13's wide-layout
  work).** At about 1420 px the 672 px column (1024 px for the note view) left wide empty margins,
  wrapped the Today title and truncated titles in the note view's rail. From 1024 px (`lg`) the
  default column (Today, Find, New, More) is `max-w-4xl` (896 px) and the wide column (note read
  and edit) `max-w-6xl` (1152 px); the header uses the same width, so it lines up. Below 1024 px
  nothing changes (672 px). The note view's rail grows from 15rem to 19rem with a 3rem gap, and
  the text measure is capped at 75ch: the read view's body (`max-w-[75ch]`) and the editor's
  `.cm-content` (75ch of the code font). The Today title row now wraps instead of splitting: the
  title keeps its own width (`min-w-fit grow`) and the button goes under it only when both do not
  fit on one line (always, full width, on phones). No token or colour changes. The Today harness
  checks the title stays on one line and shares its row with the button at 820, 1280 and 1440 px
  (`checkWideToday`, run by CI's `web-shell` job as part of `npm run screenshots`). The batch 4
  read-view harness's own layout check still passes at 1280. The 1280 px captures of earlier
  batches are now out of date (batch 13 regenerates them): batch 3 `3.2-shell-*` (also 390 and
  820, which show Today), batch 5 `5.3-find-*-1280-*`, batch 6 `6.6-edit-desktop-1280-*`, and
  by the same width change (not re-run here) the 1280 px captures of batch 7 (picker) and batch 8
  (note creation). The batch 4 read-view captures were recaptured with the heading hierarchy
  below, so they are current (now also at 820).
- **Heading hierarchy, Today and Read (Mason's design task, 2026-12-16).** `OrgBlocks` renders
  the org tree as nested `<section class="org-section" data-level="N">` (`outlineOf`: a heading
  holds its own blocks and every deeper heading before the next one of the same or a higher
  level; a skipped level nests under the nearer heading). `*` is h2, `**` h3, `***` and deeper
  h4 (the page h1 is the title). Sizes, space and indent are new tokens in `tokens.css` and the
  Tailwind theme: `--org-h1-size` 22/20 px, `--org-h2-size` 18/17, `--org-h3-size` 17 (italic
  400), `--org-space-h1` 32/28, `--org-space-h2` 20/18, `--org-space-h3` 14/12, `--org-indent`
  20/12 (phone values below 480 px); headings keep 4 px below (2 px for h4) and the first block
  after a heading loses its own top margin, so there is always more space above a heading than
  below. Stars sit in the margin (`.org-stars`: IBM Plex Mono 13 px, `right: 100%`, 10 px left of
  the text, `aria-hidden`); the reading column has 20 px of left padding on phones (`.org-body`)
  so level-1 stars are not clipped. **`--org-star` is an alias, `var(--org-meta)`, in every
  theme**: the 3.5 colour freeze holds, and Mason can give it its own value in the colour review;
  `npm run contrast` now resolves aliases and checks `--org-star` at 3:1 (decoration) on every
  surface (light 4.62 to 5.55, sepia 4.85 to 6.11, dark 5.59 to 6.62); the muted button text is
  `--muted`, already checked at 4.5:1. No colour value changed. Tags stay chips, now on the
  heading's baseline. The read view uses the same component (outline anchors, `?h=` jumps,
  keywords, planning lines, tags, drawers and the MOC list unchanged; the read-view tests pass
  unchanged); Edit (CodeMirror) is untouched. On Today the accent "Add under" links are gone:
  each top-level topic has one quiet button after its last child ("+ Add under <topic>", Inter
  500 13 px, `--muted`, 44 px tall, always visible), and its accessible name is its text ("Add
  under Frost", no quotes). The edit pencils stay, one per heading at every level, now quiet: a
  16 px muted pencil right after the heading and its tags, outside the heading element (so not
  part of its name), with a 44 px target. The fixture day 2026-12-14 gained `*** North bed` so
  Today shows three levels. (The per-topic "Add under <topic>" button was then replaced by a plus on every heading, below.) Body text keeps the existing `--text-body` (17 px/1.6 on phones,
  18 px/1.65 from 1024 px; the brief's 1.6 on desktop was not applied, as the brief says body text
  "stays"). The Today harness now captures Light, Sepia and Dark (63 images) and measures the
  hierarchy in Chromium (`checkHierarchy`: h2/h3/h4, sizes, a 20 px or 12 px indent per level,
  body at its heading's indent, stars 10 px left and not clipped, more space above than below,
  the add button muted and at least 32 px tall); the batch 4 Read harness adds 820 px (31
  images).
- **A plus on every heading (Mason, 2026-12-16; replaces the per-topic "Add under <topic>"
  button).** After each heading's pencil, a quiet plus ("Add under <heading>", muted, 44 px) at
  every level. It writes the same request as before (`under`), now for any heading:
  `appendUnderTopic` already wrote level+1 at the end of the subtree, so the server and the queue
  entry are unchanged. The composer opens where the new heading will land: at the end of that
  heading's section (after its last descendant), indented one more level (`pl-(--org-indent)`)
  with the level+1 stars in the margin; its name and placeholder are "New subtopic under
  <heading>", with the hint "Enter adds. Shift+Enter starts its text on a new line." Enter adds,
  Shift+Enter is a new line, Escape or Cancel closes. One at a time: a composer holding text makes
  the other pluses and the pencils wait ("Finish adding under “<heading>” first."); an empty one
  closes when another plus or a pencil opens; an open section makes the pluses wait.
- **Day header and "Add to today…" composer (Mason, 2026-12-16).** The header is the same at every
  width: the kicker, the title, and one row (`DayNav`): a segmented stepper "‹ Sat 12 | Today |
  Mon 14 ›" (`shortDay`; Today highlighted, `aria-current="date"`, only on today; the arrows are
  named "Previous day, Sat 12" and "Next day, Mon 14"), a calendar button "Pick a date" (where
  `showPicker` exists it opens a hidden date input; elsewhere the transparent input lies over the
  icon, so a tap opens the native picker), and a quiet "Open as note" (muted; an icon below 640 px
  so the row fits at 390 px). The visible date input is gone. The "Add to today" button is replaced
  by a composer (`data-composer-dock`): below 1024 px pinned just above the tab bar
  (`bottom: tabbar height + safe area`, safe-area padding at the sides; the shell's bottom padding
  already leaves room), from 1024 px in the reading column under the day row, the content's width.
  A single line that grows to three when focused; Enter adds, Shift+Enter a new line; the first
  line is the `* ` heading and the rest its body (same write). Its placeholder is "Add to today…"
  or "Add to <short date>…", and the day is captured when typing starts (D12). Offline the add
  button waits with the journal's offline message; with a section open the composer is disabled
  with "Finish editing “…” first." One tap from launch focuses it (harness: 1).
- **Bundle size.** `vite build` main chunk: 225.71 kB (gzip 75.66 kB), from 203.71 kB (gzip
  68.75 kB) at batch 8: +22.00 kB (+6.91 kB gzip). Today now renders the day through the read
  view and the journal functions, which pulls the Org parser and renderer into the start screen;
  the section functions, the pencils and pluses, the heading hierarchy, the day header and the composer add the rest. The section field is
  its own lazy chunk (`SectionEditor`, 3.59 kB, gzip 1.71 kB) and shares the editor's lazy chunk
  (CodeMirror, `EditorScreen` 345.17 kB, unchanged).
- **Review kit.** `fixtures/journal-days/` is layered on `fixtures/read-view/` in `npm run dev`
  (fixed dates; the kit has no fixed clock, so its "today" is the real date and starts empty).

## Human check still open (task 9.2)

The one-to-two-tap check on Mason's iPhone: from launch, tap **Add to today**; the new-topic field
must have focus with the keyboard up. The harness counts one tap in Chromium but cannot see the
iOS keyboard. Record the count in the PR (review doc 4e, "One tap to type").

Also on the iPhone: tap a heading's pencil. The field is a lazy chunk, so its focus comes after
the tap's gesture; iOS may show the caret without raising the keyboard until a second tap. Record
whether the keyboard comes up (review doc 4e, "Edit in place").

## Review round 1 (Codex, 5 lenses): server write safety (FD)

- **A day that is not UTF-8 is never rewritten** (security-4). The journal write reads the day
  (at its path, by ID, and at `baseRev` for text under a topic) from the blob's raw bytes
  (`readUtf8At`); bytes that do not round-trip as UTF-8 answer 409 `not-utf8` ("The day's file
  (<path>) is not UTF-8 text, so Pocket will not change it. Nothing was added."), nothing written.
- **Blobs are the exact bytes, with no filters** (security-5). One helper, `exactBlob`, writes
  every blob with `git hash-object -w --no-filters --stdin`. It is now used by `createCommit`
  (batch 8 creates and batch 9 journal writes, which used `hash-object --path`, so filters
  applied) and by the note save (`saveLocked`, which used `git add` and `commit --only`, both
  filtering: it now writes the blob, stages it with `update-index --cacheinfo` and commits the
  index, which is otherwise HEAD's). When the path's attributes would give a different blob (a
  clean filter, `ident`, an eol rule), the write is refused with a 400 ("The notes repository's
  .gitattributes would change this file's bytes when committed. Nothing was written.") before the
  work tree is touched: committing the exact bytes would leave a checkout that never matches
  HEAD, and blocks the server at its next settle. A replay of an already-made commit after a
  pull keeps its bytes whatever the attributes say (never lost).
- **The day is found by its ID on every attempt** (spec-3). When `journal/<date>.org` is missing
  at the freshly pulled HEAD, every `.org` file of HEAD with the date as its file ID is found
  (`git grep` for the `:ID:` line, each candidate parsed); the index's path is preferred, else
  the first by path. A day moved since the index was built is written where it now is; a second
  file with the date's ID is never created.
- Known debt: a repository whose own checkout does not match HEAD under its attributes (a CRLF
  file under `text eol=lf`) is blocked at startup, as before this round.

## Review round 1: composers while a send is pending (FB)

- correctness-3, maintainability-3, security-2, spec-5. The composer that sent is read-only
  (`readOnly`, `aria-busy`) until its request completes (the write, the index refresh and the
  note read). On success it empties (or the subtopic composer closes) only if it still holds the
  text that was sent; anything else stays. Both composers.

## Review round 1: days, midnight and stepping (FC)

- correctness-4/5, security-3, spec-4, spec-6. A composer (top-level or subtopic) captures its
  day when it first holds text, not on focus, and keeps that day and its heading until it is
  sent or emptied: a second entry typed after a send without refocusing captures its own day.
- On the live Today the shown day is pinned while either composer or a section field holds
  text: midnight (the timer, or the app coming back) never clears what is being written, and
  the composers say "Adds to <day>.". Once nothing is held, Today moves on to the device's day.
- Both composers' state lives in the shell (`AppFrame`, `todayDrafts`), so stepping between the
  default Today route and dated routes keeps the text and its day. A subtopic composer holding
  text shows again on its own day; an empty one closes when the day changes.

## Review round 1: smaller items (FE)

- maintainability-5: `dayOutline(text)` (packages/org) reads a day once: its parse, its
  headings with names, subtree ends (one pass with a stack of open headings, no suffix copies)
  and sections. `journalHeadings` and `headingSections` are views of it. Today memoizes it by
  the shown text, so typing in a composer no longer re-parses the day.
- tests-4: the serialization test runs a real note save and a journal write together: the save
  is held at the push hook, the journal write is shown waiting, then both commits (save first,
  each touching only its file) and both blobs are checked against the captured base.

## Round 1: Mason's decisions on Q108 and Q119 (FF)

- **Q108, journal links by date.** The picker links a journal day (the file at
  `journal/<date>.org`, level 0) by its date, `[[id:YYYY-MM-DD][<journal title>]]`, also while
  the file still has a UUID ID (`linkIdOf`, packages/org). Such a link shows as missing until
  Emacs's hook repairs that file's ID to the date. The picker is the only place the app writes a
  link to an existing note (the missing-link create writes the new note's own ID). Reading,
  opening and resolving a day are unchanged: by path, and by the date ID when present.
- **Q119, Return on touch.** On touch (a coarse pointer or an on-screen keyboard: the editor's
  `useKeyboardOpen`, moved to `editor/keyboard.ts` without CodeMirror so Today's chunk does not
  grow by the editor) Return in either composer inserts a new line and the Add button sends,
  with the hint "The first line is the heading; Return starts its text. Tap Add to add." and
  `enterkeyhint="enter"`. With a hardware keyboard Enter adds and Shift+Enter is a new line, as
  before. Both Add buttons are always shown, at least 44 px.

## Round 1: heading icons tight to the heading (FG, Mason's feedback)

- On Today a heading's row lets the heading flow inline, so the pencil and plus follow the last
  word (and any tag chips) on the same line; a word joiner (U+2060) before them forbids a line
  break, so they never sit alone on a line. The pencil's icon is 5 px after the text and the
  plus's 3 px after the pencil's, centred on the heading's x-height (the row has the heading's
  font and line height); the stars stay in the margin (positioned from the row). Muted, never
  accent, always shown.
- Tap areas: both are 44 by 44 px boxes, 44 px tall around the line, and neither covers the
  heading text. The two boxes overlap by 20 px and the plus is on top there, so a tap reaches
  the pencil in the 24 px between the text and the plus's icon. Visual gaps of 4 to 6 px and 2
  to 4 px leave no room for two separate 44 px widths without covering the text; this is the
  trade-off, recorded for Mason.
- Checked with the built CSS at 390 and 1280 px for levels 1 to 3 and headings that wrap (two
  and three lines): 5 px and 3 px gaps, the icons on the last line. The harness's touch audit
  passes (1437 controls, all at least 44 by 44). Batch 9's Today screenshots recaptured.

## Round 1: the review kit reloads its API on server code changes (FH)

- The cause of Mason's subtopic report: the kit ran from before the subtopic change; Vite
  hot-reloads the web app, but the in-process API kept the server code it started with. Now
  `fixture-server.ts` watches `apps/api/src` and `packages/org/src` with the dev server's file
  watcher (`watchServerCode`, 300 ms debounce). A change loads the API's modules afresh through
  Vite's SSR loader (the module graph invalidated first) and runs the existing in-place restart
  (`restartApi`: the same port, the confinement checks first, the same temporary remote and its
  contents), then prints `API reloaded (server code changed)`. A failure is printed and leaves
  the API down, as a failed restart does. Tested in `review-mode.test.ts` (the watcher wiring with
  fake timers; a reload against a real kit: a new class, one line, the same port and remote, the
  earlier write kept, writes still work) and by hand with `npm run dev` (two touches, two lines).

## Known debt (out of scope by the threat model, 2026-12-16)

- A hand edit of the server's own clone between the server's read and its write is not guarded
  (only the server writes there while it runs).
- `queueId` does not de-duplicate a resent request yet (batch 11, D5).
- No fixed clock in the review kit; the fixture days are fixed dates.

## OPEN ITEMS (product questions, not decided; also in the review doc, questions 95 to 122)

Question 94 is reserved for the batch 8 blocked-server question.

1. **Trailing blank lines kept, nothing inserted** (Q95): a topic goes right after the last byte;
   Emacs `org-capture` with `:empty-lines 0` would delete trailing blank lines. A file without a
   final line break gets one first.
2. **"Add under" writes a subtopic, after the topic's whole subtree** (Q96). _Decided by Mason,
   2026-12-16:_ a child heading one level below the topic (`** ` under `* `), its text the first
   typed line and the further lines its body, inserted after the last non-blank line of the
   topic's subtree (after its last descendant, before the next heading of the same or a higher
   level). `specs/journal-today/spec.md` "Add under an existing topic" now says so.
3. **Line breaks** (Q97): the file's first line break (CRLF if that is CRLF, else LF).
4. **Refuse, not escape** (Q98): a body line matching `^\*+ ` or `^[ \t]*#\+` is refused.
5. **Typed text cleanup** (Q99): the heading trimmed, one line, no control characters; the
   text's line breaks normalised and blank lines at both ends dropped.
6. **Topic changed elsewhere refused, the text kept** (Q100).
7. **A new topic lands on the latest day** even when Emacs changed it (Q101).
8. **Midnight** (Q102): a form keeps the day it was opened for, online too.
9. **Past and future days** can be added to (Q103).
10. **Empty-day wording** (Q104): "Nothing written today yet" / "Nothing written on this day yet".
11. **Stepping replaces history** (Q105).
12. **Offline needs a connection** until batch 11; the note view's offline detail now reads
    "Adding to today's journal needs a connection too, until offline capture arrives." (Q106).
13. **Journal days in the picker described by their title**, even when an alias matched (Q107).
14. **A UUID-ID day is linked by its UUID** (Q108). _Decided 2026-12-16 (Mason):_ a journal day
    is always linked by its date ID; see "Round 1: Mason's decisions on Q108 and Q119".
15. **New tab shortcut** focuses after a navigation; iOS may keep the keyboard closed (Q109).
16. **Recently edited kept on Today** (Q110).
17. **Missing links in Today's read view open the day as a note** (Q111).
18. **Wording** of the journal messages (Q112).
19. **Commit message** `#pocket: UPDATE <date>.org - <time>`, also for a new day (Q113).
20. **Typed lines join into one paragraph** (Q114). _Decided by Mason, 2026-12-16:_ settled by
    open item 2: "Add under" now writes a subtopic, so added text no longer continues the
    paragraph above it. Typed lines are still written as typed, one after the other (a topic's
    or subtopic's further lines `a\nb\n` show as one paragraph in Org); no blank lines or list
    markers are added.

21. **Structure typed into a section is saved as typed** (Q115). A line starting with stars at
    the section's level or higher (`* New topic` typed into `* Market`'s field) is kept: the
    save makes it a new heading, and Today then shows it as its own section. Nothing is refused or
    rewritten. Alternatives: refuse with a message, or demote such lines.
22. **A draft that is not one section's** (Q116): a device draft that changes two sections (or is
    a conflict) is never opened in a field; Today shows a notice pointing to the note view and
    disables the pencils until it is saved or discarded there. A section save that could not be
    sent closes the field like the editor's Done and reopens on the next load.

23. **The compact day stepper and pinned composer** (Q117). _Decided by Mason, 2026-12-16:_
    built (see "Day header and composer" above).
24. **"Add under <heading>"** (Q118). _Decided by Mason, 2026-12-16:_ a plus on every heading,
    named "Add under <heading>", replaces the per-topic button; its composer is "New subtopic
    under <heading>".
25. **Shift+Enter on a phone** (Q119). _Decided 2026-12-16 (Mason):_ on touch Return is a new line
    and the Add button sends; see "Round 1: Mason's decisions on Q108 and Q119".
26. **One at a time** (Q120): a subtopic composer with text blocks the pluses and pencils; an empty
    one closes; an open section blocks the pluses and the "Add to today…" composer even with no
    change; the "Add to today…" composer is independent of a subtopic composer.
27. **The composer's day** (Q121): captured when typing starts, kept until sent or emptied; after
    stepping to another day with text in it, "Adds to <day>." shows.
28. **"Open as note" is an icon below 640 px** (Q122), so the day row fits on one line at 390 px.

## Decision log

| Date | Who | Verdict | Notes |
| --- | --- | --- | --- |
| 2026-12-16 | Implementer | Proceed | No blocking product question; conservative readings above, recorded as open items 1 to 19 (review doc Q95 to Q113, Q94 reserved). Simplest design per the threat model: the journal write reuses the batch 8 create loop. The 9.2 iPhone tap check is open for Mason. |
| 2026-12-16 | Mason (via coordinator) | Layout change | "Add to today" beside the title from 768 px, full width under it on phones, controls on one row beneath; typed lines joining into one paragraph recorded as open item 20 (Q114), renderer unchanged. |
| 2026-12-16 | Mason (via coordinator) | Desktop width | Shell columns 896 / 1152 px from 1024 px, rail 19rem, gap 3rem, 75ch measure, Today title row wraps rather than splitting; pulled forward from batch 13. |
| 2026-12-16 | Mason (via coordinator) | Decided | "Add under" writes a subtopic (child heading one level below, first line the heading, the rest its body, at the end of the subtree); spec requirement updated; open items 2 and 20 (Q96, Q114) decided. Same request shape (the batch 11 queue entry is unchanged). |
| 2026-12-16 | Mason (via coordinator) | Decided | Edit a heading in place on Today: the note save applied to one section, no new write path, shared draft, one section at a time; spec requirement "Edit a heading in place" added; open items 21 and 22 (Q115, Q116). |
| 2026-12-16 | Mason (via coordinator) | Design | Heading hierarchy on Today and Read: nested sections, h2 to h4, tokens for size, space and indent, stars in the margin with `--org-star` aliasing `--org-meta` (3.5 colour freeze), one quiet "Add under <topic>" per top-level topic, quiet pencils kept; open items 23 and 24 (Q117, Q118). |
| 2026-12-16 | Mason (via coordinator) | Decided | A plus on every heading ("Add under <heading>", level+1 at the end of that subtree, composer at the insertion point, one at a time) replaces the per-topic button. |
| 2026-12-16 | Mason (via coordinator) | Decided | Day header: compact stepper, calendar button (native picker), quiet "Open as note", no visible date input; the "Add to today…" composer pinned above the tab bar below 1024 px, under the header from 1024 px. Open items 25 to 28 (Q119 to Q122). |
