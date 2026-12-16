# Batch 6 decision record: editor and save flow (tasks 6.1 to 6.6) and review kit (R1 to R3)

Status: planned (Step A), 2026-12-14. Branch `batch6-editor` from `origin/main` 108eab2 (batch 5
merge); `git fetch origin` shows no newer commit on main.
Classification: **user-facing** (the editor, the save flow and the review command are all new
behaviour people use).

Sources read: `tasks.md` section 6, `specs/note-editor`, `specs/sync-and-conflict`,
`specs/app-shell` (Read/Edit toggle), `design.md` D4 to D8 and D10, `decision.md` (batch 2 to 4
decisions and the batch 4 open items), `batch5-decision.md` (open items 1 to 10), and the code:
`apps/api/src/server.ts` (save route: `baseRev`, 200 saved, 202 not-synced, 409 conflict, 403
writes disabled), `apps/api/src/git/{repo,exec,guard}.ts`, `apps/api/test/bare-remote.ts`,
`apps/web/src/styles/tokens.css` (`--org-*`), `components/ReadEditToggle.tsx`,
`read/NoteScreen.tsx` (Edit placeholder), `sync/status.ts`, `api/client.ts` (GET only),
`scripts/dev-fixtures.ts`, `scripts/api-proxy.ts` (GET/HEAD only, batch 4 decision 12),
`vite.config.ts`, `test/fixture-api.ts`, `docs/run-read-view.md`, `.gitattributes` (all fixtures
are stored and checked out LF).

## Plan per task

New code lives in `apps/web/src/editor/` unless stated. New dependencies (web only):
`@codemirror/state`, `@codemirror/view`, `@codemirror/language`, `@codemirror/commands`,
`@lezer/highlight`, and `@codemirror/merge` (only for its `diff()`, used to fold merged server
text back into the editor). The editor is **lazy-loaded** (`import()` when Edit is first chosen),
so the read view, Find and the first paint do not grow; the bundle size before and after is
reported in the PR.

### 6.1 Org language mode (`editor/org-language.ts`)

- A `StreamLanguage` with a small line tokenizer, as design D8 says ("a small custom org
  language mode"): headings (stars and title, level kept for styling), `TODO`/`DONE` keywords,
  priority cookies, heading tags (`:a:b:` at the end of a heading), links (`[[target]]`,
  `[[target][desc]]`, plain `https:` / `mailto:` URLs), drawer lines (`:PROPERTIES:`, `:END:`,
  `:KEY: value`, `:LOGBOOK:`), planning keywords (`SCHEDULED:` `DEADLINE:` `CLOSED:`), active and
  inactive timestamps, `#+keyword:` lines, block delimiters (`#+begin_…` / `#+end_…`) and
  comment lines (`# …`).
- The tokenizer is a pure exported function (`tokenizeOrgLine(line, state)`) so tests run it on
  fixture lines without a DOM. It never changes text; it only labels ranges.
- Highlighting is a `HighlightStyle` whose colours are only `var(--org-todo)`, `--org-done`,
  `--org-tag`, `--org-link`, `--org-date`, `--org-meta` and the existing `--ink` / `--muted`.
  Headings get weight, not a new colour. **No token value changes and no new colour token**
  (task 3.5 colour review is open). `test/lint-colors.test.ts` keeps guarding raw colours.
- Monospace surface: the existing IBM Plex Mono font token.

### 6.2 ID lock (`editor/id-lock.ts`)

- On every document change the extension finds the **file-level property drawer** (the first
  `:PROPERTIES:` … `:END:` before the first heading, using the same rules as the indexer, reused
  from `packages/org`) and, inside it, the `:ID:` line. Protected ranges: the `:PROPERTIES:`
  line, the `:ID:` line and the `:END:` line, each including its line break. Other properties in
  that drawer (for example `:ROAM_ALIASES:`) stay editable; heading-level `:ID:`s are not locked
  (the spec locks the file-level ID only; open item).
- Enforcement is `EditorState.changeFilter` returning the protected ranges: CodeMirror then
  drops the parts of any change that fall inside them and keeps the rest. So typing in the ID
  value does nothing; select-all then delete removes everything except the three lines; a paste
  over a selection that covers the ID replaces the text around it and leaves the ID intact.
  Insertions exactly at the outer edge of a protected range (before `:PROPERTIES:`, after the
  `:END:` line break) are allowed; an insertion just before the ID line's break (end of the ID
  value) is refused. Tests cover each edge.
- Changes marked with an internal `remote` annotation (server text folded in, 6.4) bypass the
  filter, so a merged upstream change is never blocked.
- The ID line is shown muted with a trailing label widget "ID locked" (spec scenario), and
  `aria-readonly`-style text for screen readers on that label.
- A file with no file-level ID locks nothing (for example `sub/notitle.org`).

### 6.3 Accessory bar (`editor/commands.ts`, `editor/AccessoryBar.tsx`)

- Every action is a **pure text transform** `(doc: string, selection) => { changes, selection }`
  in `commands.ts`, unit-tested on strings; the CodeMirror commands are thin wrappers that
  dispatch the result (so the ID lock still applies).
  - **H+** (heading level up = one star fewer): `** Topic` → `* Topic`, cursor kept on the same
    character. At level 1 nothing changes.
  - **H−** (one star more): `* Topic` → `** Topic`.
  - On a non-heading line, H+ and H− turn the line into a heading one level below its enclosing
    heading (level 1 in the preamble). Open item.
  - **`*` new sibling heading**: inserts `<same stars> ` on a new line after the current
    heading's **subtree** (before the next heading of the same or higher level), so existing
    child headings keep their parent; cursor after the stars. From the preamble: a level-1
    heading before the first heading. "Below the heading's body" is read as "after its subtree"
    (open item).
  - **`-` list item**: on an empty line inserts `- `; on a list item inserts a new item on the
    next line with the same indent and bullet; on another text line prefixes `- ` after the
    indentation (open item).
  - **TODO**: cycles `* Task` → `* TODO Task` → `* DONE Task` → `* Task` on the current heading
    (or the enclosing heading when the cursor is in its body), keeping priority cookies and tags.
    Only the default `TODO`/`DONE` keywords; custom `#+TODO:` sequences are not read (open item).
  - **`:#:` tag**: opens a tag prompt (sheet) listing existing tags from the index snapshot,
    filtered as you type; the choice is appended in org syntax at the end of the heading
    (`* Topic` → `* Topic :tag:`, `* Topic :a:` → `* Topic :a:tag:`). Tags are not re-aligned to
    a column (Emacs aligns them; open item). Characters outside org's tag set are removed. In the
    preamble the tag goes into `#+filetags:` (appended, or a new line after `#+title:`; open item).
  - **Link**: opens the placeholder sheet "Link picker arrives in batch 7" (no picker built).
  - **Typing `[[`**: an `inputHandler` opens the same placeholder after the `[[` is inserted;
    the text typed so far after `[[` is passed as the would-be initial query (shown in the
    placeholder so the hand-off point for batch 7 is visible).
- **Positioning**: the bar is `position: fixed` with `bottom` computed from `visualViewport`
  (`innerHeight - (vv.height + vv.offsetTop)`), updated on `visualViewport` `resize` and
  `scroll`. It shows while the editor has focus and either the pointer is coarse or the visual
  viewport is at least 150px shorter than the layout viewport (an on-screen keyboard). CodeMirror
  `scrollMargins` bottom equals the bar height, and on viewport resize the cursor is scrolled
  into view, so the cursor line stays above the bar (spec "Bar follows the keyboard").
- Every button is at least 44 × 44 px with an accessible name; the existing touch audit
  (`scripts/touch-audit.ts`) runs over the editor screens in the screenshot harness.

### 6.4 Drafts and the save flow (`editor/drafts.ts`, `editor/useSaveFlow.ts`)

See "Draft persistence design" below for storage and restore. Triggers:

- **Idle**: a 5-second timer restarted by every document change; fires a save when the text
  differs from the last saved text.
- **Done**: a Done button in the edit header saves at once and returns to Read (Read shows the
  edited text). `Mod-s` also saves at once (desktop).
- **Leave**: route change, Back, switching to Read, unmount, `visibilitychange` → hidden and
  `pagehide` flush the draft synchronously and start a save; the unload-time save uses
  `fetch(..., { keepalive: true })` (bodies over 60 KB skip keepalive and rely on the draft).
- **One save at a time** per note: changes made while a save is in flight schedule one more save
  when it returns.
- **Request**: new client method `saveNote(id, { text, baseRev, device })` (POST
  `/api/notes/:id/save`); `device` is `iPhone`, `iPad` or `Browser` from the user agent
  (sync-and-conflict "Side labels"). The server makes the `#pocket:` commit (unchanged).
- **Responses → status** (the one status vocabulary, existing `StatusIndicator`):
  - 200 `saved` → **Saved** (dot only, no toast). The editor then fetches the note at the new
    rev; when the server text differs from what was sent (Emacs changes merged in), the
    difference is computed with `diff()`, mapped through any typing done since the save started,
    and applied with the `remote` annotation (not added to undo). The draft's base becomes the
    new rev and text; the draft is deleted when the editor text equals the saved text.
  - 202 `not-synced` (committed, push failed) → **Not synced**; the draft is kept; retried on the
    next idle tick, on `online`, and on Done.
  - network error / offline → **Not synced**, draft kept, retried on `online` (spec "Connection
    drops mid-edit").
  - 409 `conflict` → **Conflict** and the stale-base hand-off below.
  - 403 writes disabled → **Not synced** with the server's sentence ("Writes disabled: …"); the
    draft is kept.
  - 400/404/500 → Not synced, draft kept.
  - **Saving** shows from request start to response.
- **Stale base hand-off**: every save carries the draft's `baseRev` (the rev the edit started
  from, or the rev of the last successful save). The server already applies it as a three-way
  merge: disjoint upstream changes merge silently (200, then folded in as above); overlapping
  ones return 409 with a `conflictId`. On 409 the editor shows a clear placeholder screen
  ("This note changed elsewhere while you were editing. The conflict view arrives in a later
  build. Your text is kept on this device and on the server."), the status shows Conflict, the
  editor for that note becomes read-only, and the draft is kept (marked `conflictId`) until batch
  10's conflict view resolves it. Back to Read is offered.
- **Offline**: unchanged from batch 4: Edit is disabled offline with "Editing needs a
  connection"; the "Add to today's journal instead" action is a disabled stub until batches 9
  and 11 (journal add flow and queue).

### 6.5 Byte preservation (`apps/web/test/byte-preservation.test.ts`)

- The test **enumerates `fixtures/` recursively at run time** and takes every `.org` file
  (today 26 files in `edge-notes/` and `read-view/`, dot-files included), so new fixtures are
  covered automatically; it asserts at least 26 were found so a broken glob cannot pass empty.
- For each file and each **derived variant** built in memory (as stored, LF; every line ending
  converted to CRLF; mixed CRLF/LF; no final newline; a line with trailing spaces and a tab), it
  mounts the real editor (`EditorView` in jsdom with the full extension set the app uses: org
  mode, ID lock, accessory keymaps, draft listener), picks the first editable non-blank line
  outside the ID lock, types one character at its end with a `input.type` transaction, reads
  `view.state.doc.toString()`, and asserts: the line arrays (split on `\n`, keeping `\r`) are
  equal except that one index; that line equals the original plus the typed character (its
  `\r` kept); and the bytes before and after it are identical, including the final newline or
  its absence.
- **Why it can hold**: CodeMirror normally splits on `\r\n`, `\r` and `\n` and joins with `\n`,
  which would turn CRLF files into LF. The editor sets `EditorState.lineSeparator` to `"\n"`, so
  `\r` stays in the line text and `toString()` returns the original bytes; the `\r` is hidden by
  configuring `highlightSpecialChars` not to draw it. No normalisation (Unicode, tabs, trailing
  space) runs anywhere between `GET /api/notes/:id` and `POST …/save`.
- **End to end**: a second case saves one edited line of every fixture that has a file node
  through the real API (`startFixtureApi`) into the temporary bare remote and compares the blob
  bytes (`git cat-file blob`) with the original plus that one line.

### 6.6 Desktop and iPad layout (`editor/EditorScreen.tsx`)

- At 1024 px and wider (the existing breakpoint): editor in the main column; the right column
  holds **Outline** (built live from the editor text, click to move the cursor to the heading)
  and **Linked from** (the note's backlinks, as in Read). An **inline toolbar** above the editor
  has the same seven actions as the accessory bar.
- **Shortcuts** (CodeMirror keymap; shown as tooltips on the toolbar buttons): `Mod-k` insert
  link (opens the placeholder as a popover anchored to the cursor), `Alt-ArrowLeft` heading
  level up and `Alt-ArrowRight` heading level down (org's M-left / M-right), `Mod-Enter` new
  sibling heading (org's M-RET), `Mod-Alt-t` TODO cycle, `Mod-s` save now. Shortcut choices are
  an open item.
- An iPad (or any width) with the on-screen keyboard open uses the accessory bar instead of the
  inline toolbar (same detection as 6.3).
- Below 1024 px: the editor fills the note body, Linked from is not shown while editing, the
  accessory bar appears with the keyboard.
- **Screenshots**: a new harness `apps/web/scripts/screenshots-edit.ts` (added to
  `npm run screenshots`, so CI's web-shell job runs it) against the real API over a temporary
  fixture remote, at **390** (with an emulated on-screen keyboard: an init script makes
  `visualViewport` report a 336 px shorter height and fires `resize`, so the bar sits where it
  would on an iPhone), **820** and **1280**, in Light and Dark, into `docs/screenshots/batch6/`
  with a README stating they are harness captures. It also runs the 44 px touch audit on the bar
  and toolbar and checks that the only non-GET request is the save it triggers.

## Review kit

### R1 Review mode: how saves are permitted and confined

**Command.** New `npm run review` (root and `apps/web`), script `apps/web/scripts/review.ts`.
`npm run dev:fixtures` keeps its current read-only behaviour (writes disabled, GET-only proxy)
and its doc. The shared start-up code moves into `apps/web/scripts/fixture-server.ts`
(`startFixtureServer({ writable, lan, webPort })`) used by both, and by the R1 test.

**What review mode starts.**

1. A temporary bare remote seeded from `fixtures/read-view/` with the existing `makeRemote()`
   (one `mkdtemp` root under `os.tmpdir()` holding `notes.git`, the app clone and, new, the
   conflicts directory). Nothing else on disk is written.
2. The real API (`buildApp`, `NotesRepo`, `ServedIndex`, in-memory FTS) with
   `canPush: true`, writes enabled (`WriteAccess` built in code, no key file: the remote is a
   local path, so no SSH is involved), listening on **127.0.0.1 on an ephemeral port** (never on
   the LAN, even with `--lan`).
3. Vite with a proxy that allows saves (below). Vite is created with `configFile: false` and the
   same plugin list imported from a new shared `apps/web/vite.shared.ts` (which `vite.config.ts`
   also uses), so the save-permitting proxy exists only inside this process and only ever targets
   the API this process just started. `vite.config.ts` (used by `npm run dev`, `vite preview`
   and the screenshot harnesses) keeps the GET/HEAD-only proxy unchanged.

**Proxy allow list.** `apiProxy(target, { allowSave: true })` forwards:

- `GET` and `HEAD` on any `/api` path (as today);
- `POST` only when the raw request URL matches exactly
  `^/api/notes/[A-Za-z0-9._:-]{1,200}/save$` (no query string, no `..`, no encoded `/` or `%`,
  no double slash) **and** the `content-type` is `application/json`;
- nothing else: every other method or path (including `POST /api/sync`, `PUT`/`PATCH`/`DELETE`
  on the save path, `POST /api/index`, method-override headers, `OPTIONS`) gets **405** from
  the proxy itself and never reaches the API. `POST /api/sync` stays blocked (pull and sync UI
  are batch 10; open item).

Without `allowSave` the proxy is byte-for-byte the current GET/HEAD-only one.

**How pushes are confined to the temporary bare remote.**

- **No input selects a remote or data.** `review.ts` does not call `loadConfig()` and reads no
  `NOTES_REMOTE`, `DATA_DIR`, `ENV_FILE`, `.env` or any other variable except `PORT` (the web
  port). Its only accepted argument is `--lan`; any other argument exits with an error. The
  fixture directory and the remote path are constants/derived from `mkdtemp`. A test reads the
  script sources and fails on any other `process.env` or `process.argv` use.
- **git cannot be redirected.** `runGit` already strips every `GIT_*` and `SSH_*` variable from
  the environment and ignores system and global git config (so `url.*.insteadOf`, a
  `pushurl` or a credential helper on the host cannot apply). In addition, review mode writes
  `protocol.allow=never` and `protocol.file.allow=always` into the clone's local config, so the
  clone can only talk to local paths.
- **Checked before serving.** Before the servers start, review mode asserts that the clone's
  `remote.origin.url` equals the bare path, that there is no `remote.origin.pushurl` and no other
  remote, and that the bare path is inside the `mkdtemp` root inside `os.tmpdir()`; otherwise it
  stops and deletes the root.
- **Deleted on exit.** Ctrl+C / SIGTERM / normal exit close Vite and the API and `rm -rf` the
  root (as `dev:fixtures` does today); a start-up failure deletes it too. A hard kill (SIGKILL,
  closing the terminal on Windows) can leave the `orp-remote-*` folder in the temp directory;
  the start banner says so and the doc gives the path pattern (open item).

**How it is verified that a save lands there and nothing else can be written**
(`apps/web/test/review-mode.test.ts`, real HTTP through the real Vite proxy):

1. Start review mode on ephemeral ports; GET a note through the web origin; POST a one-line edit
   to its save path → 200 `saved`; the bare remote's `main` advanced by exactly one commit whose
   subject starts `#pocket: UPDATE`, and the blob equals the sent text.
2. The developer's checkout is untouched: `git status --porcelain` and HEAD of this repository,
   and a hash of every file under `fixtures/`, are the same before and after.
3. The proxy rejects every other write: a table of methods (`POST`, `PUT`, `PATCH`, `DELETE`,
   `OPTIONS`) × paths (`/api/sync`, `/api/index`, `/api/notes/<id>`, `/api/notes/<id>/save/x`,
   `/api/notes/<id>/save?x=1`, `/api//notes/<id>/save`, `/api/notes/..%2Fsync/save`,
   `/api/notes/<id>%2Fsave`, a non-JSON content type, a method-override header) → 405, an API
   `onRequest` counter sees none of them, and the remote head is unchanged.
4. The clone's config holds `protocol.allow=never`; a push to an `https://` URL from it fails.
5. After `stop()` the temporary root no longer exists.
6. `apps/web/test/api-proxy.test.ts` keeps proving the default proxy is GET/HEAD-only, including
   the save path.
7. The source scan for `process.env` / `process.argv` described above.

### R2 `--lan`

- `npm run review -- --lan` binds **only the Vite server** to all interfaces (`host: '0.0.0.0'`);
  the API stays on 127.0.0.1 and is reachable only through the proxy's allow list. Without
  `--lan` the web server binds 127.0.0.1 (default unchanged).
- It prints each LAN URL (non-internal IPv4 addresses from `os.networkInterfaces()`, with the
  port) and one warning line: `Warning: --lan serves invented fixture data, editable, to anyone
  on this network until you press Ctrl+C.`
- Docs (in R3 and `docs/run-read-view.md`): **iOS Simulator on the Mac mini** shares the Mac's
  network, so `http://127.0.0.1:5173/` works without `--lan`; **iPhone on home Wi-Fi**: run with
  `--lan` on the Mac mini (or PC), open the printed `http://192.168.x.y:5173/` in Safari; allow
  the firewall prompt (macOS "Accept incoming connections", Windows Defender "Private networks").
  Over plain http on a LAN address the service worker does not register (not a secure context);
  everything batch 4 to 6 needs works without it.

### R3 `docs/review-batches-4-6.md`

A plain checklist: start (Mac mini or PC; local browser, iOS Simulator, iPhone), then numbered
things to try in Read (person, MOC, missing links, wide layout), Find (both modes, chips,
offline), and Edit (ID lock, every accessory-bar button with the iOS keyboard open, `[[`, idle
save, Done, leave, reload restore, offline, stale base via the "Emacs" clone path printed at
start, wide layout and shortcuts); what is still a placeholder (link picker, create note,
journal add, conflict view, sync/pull, add-to-map, tag re-alignment); and the open product
questions from batches 4, 5 and 6 (listed below), each as a question with the current
behaviour. To make the stale-base check possible by hand, review mode prints the path of the
temporary "Emacs" clone and a one-line git command to commit a change from it (all inside the
temp root).

## Draft persistence design

- **Storage**: `localStorage` (synchronous, so a write inside `pagehide` / `visibilitychange`
  completes before iOS suspends the page; IndexedDB writes there are not guaranteed). Design D7's
  IndexedDB stays the home of the offline queue (batch 11); moving drafts there is an open item.
- **Key**: `orp-draft:<noteId>` (one draft per note), value JSON
  `{ v: 1, noteId, file, baseRev, baseText, text, updatedAt, conflictId? }`. `baseText` is the
  text at `baseRev` (needed to fold merged server text back in and to tell "no real change").
- **When written**: on every document change, coalesced to at most one write per 250 ms, plus a
  synchronous flush on Done, leave, `visibilitychange` hidden and `pagehide`. Deleted when a save
  returns 200 and the editor text equals the saved text, or when the user discards it.
- **Quota or storage error**: the draft stays in memory, the status shows Not synced and the save
  is attempted at once (open item: wording).
- **Restore** (on opening a note, Read or Edit): if a draft exists and its `text` equals the
  server text, it is deleted silently. Otherwise the note opens in **Edit** with the draft text
  and a banner `Unsaved changes from <relative time>` with **Save** and **Discard**. The idle save
  does not run for a restored draft until the user types or taps Save (spec: "offered for
  saving"). Discard deletes the draft and shows the server text.
- **Stale base on restore**: if the draft's `baseRev` differs from the note's current rev (the
  note changed upstream since), the draft is still restored and saved with its **original**
  `baseRev`, so the server's three-way merge decides: merged silently, or 409 → the conflict
  placeholder of 6.4. A draft whose `baseRev` is unknown to the server (400 "baseRev is not a
  known commit", for example after review mode recreated its remote) keeps the draft and shows
  Not synced with "This draft was started from a version the server no longer has." (open item).
- **Fixture data only in review**: drafts are per browser origin; review mode's origin is the
  local Vite URL, so drafts there never mix with a deployed app's drafts.

## Acceptance criteria

- **AC1** The org mode tokenizes headings (with level), TODO and DONE keywords, priority cookies,
  heading tags, bracket and plain links, drawer lines, planning keywords, timestamps, `#+`
  keywords, block delimiters and comments on fixture lines, and never changes the text.
- **AC2** Editor highlighting uses only `var(--org-*)`, `--ink` and `--muted`; no token value in
  `tokens.css` changed and no new colour token was added.
- **AC3** Edit mode shows raw text: tags as `:tag1:tag2:` (not chips) and drawers as written.
- **AC4** Typing anywhere in the file-level `:ID:` line (start, middle, end of the value) leaves
  the document unchanged; the line shows "ID locked".
- **AC5** Select all then delete leaves exactly the `:PROPERTIES:`, `:ID:` and `:END:` lines of
  the file drawer; everything else is removed.
- **AC6** Pasting over a selection that includes the ID line replaces the selected text around it
  and keeps the ID line byte-identical; other properties in the drawer stay editable.
- **AC7** H+ on `** Topic` gives `* Topic` with the cursor on the same character; H− is the
  inverse; H+ at level 1 does nothing; non-heading lines follow the stated rule.
- **AC8** `*` on a level-2 heading inserts a new level-2 heading after its subtree with the
  cursor after the stars.
- **AC9** TODO on `* Task` three times gives `* TODO Task`, `* DONE Task`, `* Task`, keeping
  priority cookies and tags.
- **AC10** `-` produces a list item per the stated rule; `:#:` opens a tag prompt with existing
  tags suggested and appends the choice in org syntax at the end of the heading.
- **AC11** The Link button, `Mod-k` and typing `[[` open the placeholder "Link picker arrives in
  batch 7" (typed text after `[[` shown as the would-be query); no picker is built.
- **AC12** The accessory bar sits directly above the on-screen keyboard (follows
  `visualViewport`), every control is at least 44 × 44 px, and the cursor line on the last line
  of a long note stays visible above the bar.
- **AC13** Every change is kept as a local draft that survives a reload; reopening the note
  restores it in Edit with Save and Discard.
- **AC14** A save happens after 5 seconds without typing, on Done, and on leaving the note
  (route change, Back, switch to Read, page hidden); each makes one request and, on success, one
  `#pocket:` commit; the status shows Saving then Saved (dot only, no toast).
- **AC15** A save rejected as a conflict (409) shows Conflict and the conflict placeholder, keeps
  the draft and makes the note read-only in the editor; a stale base whose changes are disjoint
  merges silently and the merged upstream text appears in the editor.
- **AC16** A failed push (202), a network failure and a 403 show Not synced and keep the draft;
  the save is retried on `online` and on the next trigger. Edit is disabled offline with
  "Editing needs a connection" (unchanged).
- **AC17** Editing one line of every `.org` fixture (found by enumerating `fixtures/`), in LF,
  CRLF, mixed, no-final-newline and trailing-whitespace variants, changes only that line's bytes;
  through the API the committed blob differs from the original only on that line.
- **AC18** At 1024 px and wider the editor has an inline toolbar with the seven actions, Outline
  and Linked from beside it, and the stated shortcuts work; with an on-screen keyboard the
  accessory bar is used instead.
- **AC19** Screenshots at 390 (emulated keyboard), 820 and 1280 px, Light and Dark, are committed
  under `docs/screenshots/batch6/` with a README saying they are harness captures.
- **AC20** `npm run review` serves the fixtures with saving enabled: a save through the web
  origin commits and pushes to the temporary bare remote only; the remote is deleted on exit;
  nothing else (this checkout, `fixtures/`) changes.
- **AC21** In review mode the proxy forwards only GET, HEAD and `POST /api/notes/<id>/save`
  (JSON); every other write is 405 and never reaches the API; the default proxy stays
  GET/HEAD-only; no env var, flag or file can point review mode at another remote.
- **AC22** `--lan` binds the web server to the LAN (API stays loopback), prints the LAN URL(s) and
  the one-line warning; the default binds 127.0.0.1. The docs explain the iOS Simulator and
  iPhone routes.
- **AC23** `docs/review-batches-4-6.md` exists with start steps, the read/search/edit checklist
  (every accessory-bar button with the keyboard open), the placeholder list and every open
  product question from batches 4 to 6 phrased as a question with current behaviour.
- **AC24** The 7 required CI checks keep their names and pass (docker-build included); lint,
  typecheck, unit, hygiene and the real-title grep are clean (invented content only); the read
  view's initial bundle does not include CodeMirror.

## Test plan

| AC   | Test or step |
| ---- | ------------ |
| AC1  | `apps/web/src/editor/org-language.test.ts` › "tokenizes fixture lines" (table over lines copied from `edge-notes/constructs/headings.org`, `drawers.org`, `blocks.org` and `read-view/permanent/compost_basics.org`), "never changes text" |
| AC2  | `org-language.test.ts` › "highlight style uses only org tokens"; existing `test/lint-colors.test.ts`; `git diff main -- apps/web/src/styles/tokens.css` empty (PR check) |
| AC3  | `apps/web/src/editor/EditorScreen.test.tsx` › "shows raw tags and drawers" |
| AC4  | `apps/web/src/editor/id-lock.test.ts` › "typing in the ID value is refused (start, middle, end)", "shows ID locked label" |
| AC5  | `id-lock.test.ts` › "spec: select all and delete keeps drawer and ID line" |
| AC6  | `id-lock.test.ts` › "paste over the ID keeps it", "aliases in the drawer stay editable", "edge insertions", "remote annotation bypasses the lock", "file without ID locks nothing" |
| AC7  | `apps/web/src/editor/commands.test.ts` › "spec: H+ on `** Topic`", "H−", "H+ at level 1", "non-heading line" |
| AC8  | `commands.test.ts` › "spec: new sibling heading after subtree" |
| AC9  | `commands.test.ts` › "spec: TODO toggle cycles", "keeps priority and tags" |
| AC10 | `commands.test.ts` › "list item rules", "tag appended in org syntax", "filetags in preamble"; `EditorScreen.test.tsx` › "tag prompt suggests existing tags" |
| AC11 | `EditorScreen.test.tsx` › "link button opens placeholder", "typing [[ opens placeholder with query", "Mod-k opens popover" |
| AC12 | `apps/web/src/editor/AccessoryBar.test.tsx` › "follows visualViewport", "44px targets", "cursor scrolled above bar"; harness touch audit in `screenshots-edit.ts`; manual iPhone check (R3 checklist, listed in the PR) |
| AC13 | `apps/web/src/editor/drafts.test.ts` › "written on change (coalesced)", "flushed on pagehide"; `EditorScreen.test.tsx` › "spec: restore after reload offers Save and Discard", "identical draft deleted silently" |
| AC14 | `apps/web/src/editor/save-flow.test.tsx` (fake timers, real API via `startFixtureApi`) › "spec: idle save after 5 s makes one #pocket: commit", "Done saves and returns to Read", "leaving saves (route change, Back, Read, hidden)", "Saving then Saved, no toast", "one save in flight" |
| AC15 | `save-flow.test.tsx` › "spec: overlapping upstream change → Conflict placeholder, draft kept, read-only", "spec: disjoint upstream change merges and appears in the editor" (Emacs clone from `bare-remote.ts`) |
| AC16 | `save-flow.test.tsx` › "202 → Not synced, draft kept", "network failure retried on online", "403 shows Not synced with sentence"; existing `NoteScreen.test.tsx` offline Edit test |
| AC17 | `apps/web/test/byte-preservation.test.ts` › one case per enumerated fixture × variant, "found at least 26 fixtures", "end to end through the API" |
| AC18 | `EditorScreen.test.tsx` › "wide layout: toolbar, outline, backlinks", "shortcuts", "keyboard open uses accessory bar" |
| AC19 | `npm run screenshots` (new `screenshots-edit.ts`) → `docs/screenshots/batch6/*.png` + README; CI web-shell job |
| AC20 | `apps/web/test/review-mode.test.ts` › "save lands in the temp remote", "checkout and fixtures unchanged", "temp root deleted on stop"; manual: `npm run review`, edit, Ctrl+C, temp folder gone |
| AC21 | `review-mode.test.ts` › "proxy rejects every other write" (table), "clone refuses non-file protocols", "review sources read no env or argv beyond PORT and --lan"; `test/api-proxy.test.ts` › "default proxy is GET/HEAD only (save path included)" |
| AC22 | `review-mode.test.ts` › "--lan binds web to all interfaces and API to loopback, prints URL and warning", "default binds 127.0.0.1"; manual: iOS Simulator and iPhone per R3 |
| AC23 | Manual review of `docs/review-batches-4-6.md` against the open-item lists in `decision.md`, `batch5-decision.md` and this file |
| AC24 | CI on the PR; locally `npm run lint`, `typecheck`, `test`, `hygiene`, the real-title grep; build output check that CodeMirror is in a separate chunk |

## Anticipated open items (product questions, not decided here)

_Decided 2026-12-15: see `review-decisions-4-7.md` (review questions 17 to 48)._

1. **H+ / H− on a non-heading line** turn it into a heading one level below its section; could
   instead do nothing.
2. **New sibling heading** goes after the current heading's subtree (keeps children with their
   parent); the spec says "below the current heading's body".
3. **List item button** rules (empty line, list line, other text).
4. **TODO keywords**: only `TODO`/`DONE`; custom `#+TODO:` sequences and other keywords in the
   fixtures are not cycled.
5. **Tags** are appended without Emacs's column alignment; in the preamble the tag goes into
   `#+filetags:`.
6. **Heading-level `:ID:`s** are editable; only the file-level ID is locked.
7. **Shortcuts**: `Mod-k`, `Alt-←/→`, `Mod-Enter`, `Mod-Alt-t`, `Mod-s` are choices.
8. **Restored draft** waits for Save or typing before saving (spec: "offered for saving").
9. **Upstream text merged into an open editor** appears without notice; a notice could be added.
10. **After a conflict** the editor is read-only for that note until the batch 10 conflict view.
11. **Drafts in localStorage** rather than IndexedDB (design D7 names IndexedDB for the queue).
12. **Unload saves** over 60 KB rely on the draft (keepalive body limit).
13. **Wording**: conflict placeholder, restored-draft banner, unknown-base sentence, quota
    failure, "ID locked", "Link picker arrives in batch 7".
14. **Linked from** is hidden while editing below 1024 px.
15. **Review mode** blocks `POST /api/sync` (no pull UI until batch 10); a hard-killed review
    leaves its temp folder behind.
16. **Over plain http on a LAN address** the service worker does not register on the iPhone.
17. **Bundle**: CodeMirror adds to the app's total size (lazy chunk); the number is reported in
    the PR.
18. Carried from batches 4 and 5 (for the R3 checklist): header date format and "linked from N"
    wording; duplicate MOC rows; hidden property drawers (`ROAM_REFS`); comment lines shown
    muted; meaning of Recent; empty-MOC copy; chip counts following the query; heading nodes in
    results; full-text chip counts over loaded groups only; prefix matching on the last word
    only; offline full text; create-from-search stub; static "Sort: name"; wording choices
    (A–Z nouns, offline and error sentences, relative dates); macOS FTS5 check.

## Step B: what was built, and where it differs from the plan

Implemented 2026-12-14 on `batch6-editor`, with Orca workers for 6.1/6.2, 6.3, 6.4 (library
level) and R1/R2 in child worktrees, merged here; the editor screen, 6.5, the screenshot harness
and R3 were done in this worktree. Every AC above has its named test (test names in the PR).

Deviations and decisions taken while building (none changes a spec requirement):

1. **Done and the toggle wait for the save.** Done (and switching to Read) saves at once and goes
   to Read when the save settles; on a 409 the editor stays open with the conflict placeholder and
   read-only, so the conflict is seen. Offline or 202 still goes to Read with the draft kept.
2. **Done sits in the header** beside the Read/Edit toggle.
3. **Inline toolbar without an on-screen keyboard at every width** (not only 1024 px and wider);
   the side column (Outline, Linked from) is still 1024 px and wider (R3 question 44).
4. **Cursor above the bar.** CodeMirror measures scroll margins from the layout viewport, so the
   bottom margin is the bar plus the keyboard height, and while the bar shows the editor has room
   below its last line equal to keyboard + bar; the cursor is scrolled back into view when the bar
   appears. Found by the screenshot harness's check.
5. **ID lock is stricter than ranges alone**: after filtering, the file drawer must still be a
   valid drawer with the same locked lines, else the transaction is refused (Enter inside the
   drawer, prose typed above it). Select-all-then-paste with the drawer at the top keeps only the
   locked lines (R3 questions 34 to 36).
6. **`node --import tsx` for `npm run review`**: under npm on Windows the tsx CLI hard-kills its
   child on a console signal, which could skip cleanup; one process now handles Ctrl+C. Verified by
   hand with a real Ctrl+C (default and `--lan`): servers stop and the temporary root is deleted.
   `npm run dev:fixtures` is unchanged (read-only, same output).
7. **Review mode turns Vite's CORS middleware off** so `OPTIONS` reaches the proxy and gets 405.
8. **6.5 edits the first editable line outside the file property drawer** (a partial edit inside
   it is refused by design, see 5).
9. **Draft restore without connection**: a note with a draft opens in Edit even offline (to look
   at the draft); without a draft, offline Edit keeps "Editing needs a connection".
10. `useSaveFlow` exposes `current()` (the state now, not the rendered one) for Done.

New open items (product questions, also in `docs/review-batches-4-6.md` as questions 34 to 44):
_Decided 2026-12-15: see `review-decisions-4-7.md`._
Enter / partial edits inside the file drawer refused; select-all-then-paste drops the paste; an
empty `:ID:` locks once filled; `-` on a heading line, numbered and checkbox items; indentation
replaced by stars on H+/H−; `#+filetags:` placement without `#+title:`; TODO on a bare `*` and
duplicate tags; an untouched restored draft is never auto-saved; new wording (offline save,
storage full, "Loading editor…"); link-local and virtual addresses in the LAN list; the inline
toolbar on narrow desktop windows.

Bundle (vite build, apps/web): `main` 63.40 kB (gzip 21.78) before, 69.70 kB (gzip 24.19) after
(save client, drafts, lazy-load glue); CodeMirror and the editor are a separate
`EditorScreen` chunk of 320.51 kB (gzip 105.52) loaded only when Edit is first opened.

## Worktrees and images

No child worktrees or Docker images are planned. If workers are used in Step B they get their own
worktrees, which are removed (or listed) before finishing; any image tagged for the docker-build
check is removed.

## Decision log

| Date       | Who                  | Verdict | Notes |
| ---------- | -------------------- | ------- | ----- |
| 2026-12-14 | Implementer (Step A) | Proceed | Plan, ACs, test plan, review-mode confinement, `--lan` and draft designs above; no blocking product question. |
| 2026-12-14 | Coordinator (dev bot) | Proceed | Joint proceed decision on reviewed revision 91e4811. Requirements: the R3 checklist lists every open item (1 to 18, with 18 expanded into its individual batch 4/5 questions) as question + current behaviour + where to look, plus a "what was NOT verified by an agent" section; the review banner also prints the temp root path and `git -C <bare> log` to confirm where saves landed; `npm run dev:fixtures` stays read-only exactly as today. |

## Review fixes C03 and C07: Mason's decisions (2026-12-14) and plan

The batch 6 multi-review (35 clusters, `.multi-review/mr-b6-204058/`, local only) left six open
items. Mason decided the two blocking ones (C03, C07) on 2026-12-14. This section records those
decisions as given and the plan that implements them. (It is appended here, the batch 6 decision
record, rather than to `decision.md`, which holds batches 1 to 4.)

### C03 overlapping edits (decision)

When the remote change (from Emacs, merged in by the server) and the user's typed change
overlap, they are never joined. Before this fix `foldRemote` mapped one through the other, so
`red -> blue` upstream and `red -> green` typed during the save gave `gblueen`, which the next save
committed on the adopted base without a stale-base check. Now **any overlap is a Conflict**:

- the draft is kept intact (the editor text as typed, nothing folded in);
- the existing conflict placeholder shows (the full conflict view is batch 10);
- nothing is committed.

The existing 409 path is reused. Changes that do not overlap still merge automatically, as
before. No save may commit text built from an overlap without a stale-base check.

### C07 unpushed saves across reload (decision)

A save that was committed but not pushed (202, Not synced), or whose commit could not be
verified, must survive a reload:

- the pending state is stored with the draft;
- on reload the draft is restored and marked **Not synced**; it is never deleted as "identical";
- it is not retried silently after the reload. It waits for an explicit Save or the next normal
  save trigger (idle after typing, Done, leaving).

### Plan

- **C03** (`useSaveFlow.ts`). `foldRemote(sent, server, current)` returns `null` when the server's
  changes (sent -> server) and the local changes (sent -> current) overlap. Overlap is judged by
  **line**, the unit the server's `git merge-file` uses: each change covers the lines of `sent` it
  touches (an insertion covers the line it is inserted in), and two changes overlap when they
  share a line. So two edits on one line are a conflict even if the characters differ, and edits on
  different lines (adjacent ones included) still merge. On `null`, `foldIn` (after a 200 or 202
  whose refresh serves the commit, and in `verify` before a later save) folds nothing and keeps
  the base it had before the save. It enters the same state a 409 does: status Conflict,
  read-only, the draft written with a `conflictId`, no further save. The conflict has no server
  conflict record, so its id is `local:<rev>` (batch 10's conflict view must accept it; open
  item). The `foldRemote` test "a server insertion inside text deleted locally" is now a conflict
  (the deletion and the insertion share a line).
- **C07** (`drafts.ts`, `useSaveFlow.ts`). Two optional draft fields, readable by older code
  (still `v: 1`): `notSynced: true` while a retry is owed (any Not synced), and
  `unverified: { rev, sent }` while a commit made by this flow has not been served by a refresh.
  `classifyDraft` never deletes a draft carrying either as identical. `adoptDraft` restores both:
  status Not synced with "This change has not synced yet. Save sends it
  again." (wording open item); the next save refreshes first when `unverified` is set. The
  restored draft stays idle: no idle save, no `online` retry, until typing, Save, Done or leaving
  (leaving retries a restored pending draft; it does not send an ordinary untouched restored
  draft, as before).
- **C18** (cheap). Leaving does not repeat a save that has just failed when nothing was typed
  since (Done ending in 202, 403 or offline, then unmount). The draft is still flushed, and
  `online`, Done and idle after typing still retry.
- **C21** (cheap, partly). The controller reports every status change to the app itself, so a
  save started on the way out (Back) still updates the global status when it ends. Aggregating
  status across notes (another clean editor resets it to Saved) is left to batch 10's sync state
  machine (open item).
- **C22**, flaky tests: decided after investigating; outcomes in the PR report.

### Outcome (2026-12-15)

- C03, C07 implemented as planned. C18 and C21 (status reported by the controller itself) done;
  C21's aggregation across notes stays open for batch 10. C22 done as well: the accessory bar
  stays while focus is in the editor text or the bar, follows the text in tab order, and Escape
  in the bar returns to the text.
- Flaky tests, root causes: `git-repo.test.ts` time limit: `runGit` resolved a timed-out run
  before the killed git had exited, so the test's cleanup raced it (EPERM); `runGit` now waits for
  git's exit (at most 2 s). NoteScreen "opened from Find" and EditorScreen "overlapping upstream":
  both asserted state set by an effect after the render they had waited for; they now wait for
  that state. `vitest.config.ts` also skips the git-ignored `.multi-review/` scratch folder,
  whose old repro tests ran (and added load) in local full runs.
- Review doc: step 4 has "Overlap while a save is under way" and "Not synced survives a
  reload"; questions 24 and 41 updated; new questions 45 to 48.
- Multi-review of these fixes (3 rounds, codex reviewers and verifier, claude fixer): 14 findings
  fixed (pending state stored on the 202 itself; leave and storage-failure retries keyed to the
  edits actually sent; draft ownership compares every field; a line join counts on both lines;
  StrictMode effect replay sends nothing; Discard retired once a save starts; test hardening). One
  refuted (a 200 whose refresh failed needs no pending draft: it was pushed, and a reload reads a
  fresh rev and text).
- Open (design, not decided here): two editors of one note in two tabs share one draft key, so a
  response write of one (now including the pending state stored on a 202) can overwrite the other
  tab's newer draft. This predates these fixes (any Not synced write did it); a per-tab draft or
  ownership token is a design choice for batch 10/11.
