# Run the read view (batch 4) and search (batch 5) by hand

These steps open the app (read view, Find, the editor and its save flow) in a browser against
invented fixture notes (`fixtures/read-view/`), served by the real API, with `npm run dev`.
Nothing touches a real notes repo and nothing is fetched over the network: saves are committed
and pushed only to a temporary local git remote that is deleted when you stop it (section 6).
Running against a real notes repository comes with deployment (batch 14).

Commands run from the repository root. Any shell works (bash, zsh, PowerShell).

## 1. Install

1. Use Node 24 or newer and git: `node --version` should print `v24` or later.
2. Install the dependencies:

   ```sh
   npm ci
   ```

3. Only if you want to regenerate screenshots (section 7): install Chromium for Playwright once:

   ```sh
   npx playwright install chromium
   ```

## 2. Start the API and the web app against the fixtures

1. Run:

   ```sh
   npm run dev
   ```

   This builds a temporary local bare git remote from `fixtures/read-view/`, clones it, indexes
   it, starts the API on a free local port (writes enabled, pushing only to that temporary
   remote) and starts the Vite dev server with `/api` proxied to it (script:
   `apps/web/scripts/review.ts`; `npm run review` is the same command under its earlier name).

2. Wait for the `Fixture notes:` list. It prints the web app URL (normally
   `http://127.0.0.1:5173/`; set `PORT` to use another, or Vite picks the next free one) and a
   direct link to every fixture note.
3. Leave it running. Press Ctrl+C in that terminal when you are done; it stops both servers and
   deletes the temporary remote (section 6 says more).

## 3. Notes to open and what to expect

Open the links printed in step 2 (copy the whole line's URL). You can also click notes in the
Recent list (sidebar at 1024px and wider, Today and Find screens on a phone width) once you have
opened one.

1. **Person note: "Pat Sample".**
   - Header: `Person · in Sample Garden (MOC)` (the MOC name is a link), the title, then
     `aka Pat S., Pat · created Nov 5, 2026 · linked from 5`, then a `:person:` tag chip. The note's
     ID is never shown.
   - Body: a checklist under "Shared projects" (one ticked item), a mailto link under "Contact".
     "soil test kit" is a missing `roam:` link (dashed underline).
   - "Linked from · 5": journal entries show a snippet of the linking text.
2. **MOC: "Sample Garden (MOC)".**
   - Header: `MOC`, the title, `created Nov 2, 2026 · linked from 4`, tag chips `:moc:` and `:top:`.
   - "Notes · 5": one row per map entry with its type label (Note, Person, Book).
   - "Add a note to this map" is a disabled stub with the reason "Linking notes to a map arrives in a later build."
3. **Note with missing links: "Compost basics".**
   - Header: `Note · in Sample Garden (MOC)`, `created Nov 8, 2026 · linked from 3`, tag chips
     `:garden:` and `:soil:`.
   - Body: emphasis, a table ("Ratios"), a `TODO` heading with a `:weekly:` tag chip and a
     `SCHEDULED:` date, a checklist, a `DONE` heading, a quote block and an external link
     ("an invented guide", opens in a new tab).
   - Missing links have a dashed underline: "leaf mould" in the first paragraph, and "Worm Bin" in
     the last paragraph ("Notes from the book").
   - "old note" in the last paragraph points to an `id:` that is in no note: tapping it shows the toast
     "This note could not be found. It may be deleted or not synced yet."

The Read/Edit toggle sits in the note header and starts on Read. Edit opens the batch 6 editor;
saves go to the temporary remote (section 6).

## 4. The missing-link sheet and the wide layout

1. **Missing-link sheet.** In "Compost basics", click **Worm Bin** (or "leaf mould", which opens the same sheet for "Leaf Mould"). A sheet opens:
   - Title `“Worm Bin” doesn't exist yet`.
   - **Create as Note (permanent)** and **Choose a template…** are disabled, with the reason
     "Creating notes from a missing link arrives in a later build."
   - **Cancel** (or Escape) closes it.
   - Offline wording: in the browser dev tools, Network tab, set throttling to Offline while the
     sheet is open; the reason changes to "Creating notes needs a connection".
2. **Wide layout (1024px and wider).** Make the window at least 1024px wide (or use the dev tools
   device toolbar with a width of 1280). The note body sits on the left; a sticky column on the
   right holds **Outline** (the note's headings, indented by level, click to jump) and **Linked
   from**. The app sidebar (Today, Find, New note, Settings, Recent, Sync) replaces the bottom tab bar.
3. **Narrow layout.** Below 1024px (for example 390px wide) the outline is hidden and "Linked from"
   moves below the body; the bottom tab bar returns.

## 5. Search (Find)

At 1024px and wider, the quick way to a note is the quick search: press Cmd-K (Ctrl-K), or `/`
when focus is not in a text field, or click the sidebar's "Search notes…" field. A box opens over
the page; type a title or alias, ↑↓ to choose, Enter to open, Esc to close. Its last row,
"Search full text for …", opens Find on Full text with the query. At 768 to 1023px the same keys
go to Find; Find is also in the bottom tab bar, and the address `#/find?q=garden&mode=text` opens
it on a query.

Open **Find** (bottom tab bar or `#/find`; it is no longer a sidebar entry). The search field is
focused; **Titles** is selected under it. Title search runs in the browser over the loaded note
list, so typing sends no request (dev tools, Network tab). Full text asks the API
(`GET /api/search`, SQLite FTS5 in memory for the fixtures).

1. **Recent.** With an empty field and the **All** chip, the list is headed "Recent": notes you
   opened in this browser first (newest first, with `Today`, `Yesterday`, a weekday or a date),
   then other notes; each row shows `<n> backlinks` (a map shows `<n> notes`). Open a note and
   come back to see it at the top.
2. **Chips.** All, People, MOCs, Notes, Books and Journal sit in one row that scrolls sideways on
   a phone width; each shows its count for the current query. With an empty field, **MOCs** lists
   every map A–Z under `1 map · A–Z` with `Sort: name`.
3. **Titles mode**, queries to try:
   - `sample`: "Sample Garden (MOC)" first (prefix), then "Pat Sample" and "A Sample Garden Book"
     (word start); the chips read `All 3`, `People 1`, `MOCs 1`, `Books 1`.
   - `pat s.`: "Pat Sample" with the hint `aka Pat S.` (an alias match).
   - `cmpst`: "Compost basics" (fuzzy).
   - `worm bin`: no title matches: `No titles or aliases match “worm bin”`, then **Search full
     text for “worm bin”** (switches to Full text and finds two notes: "Compost basics", whose
     last heading links to it, and the December 12 journal day) and a disabled **Create note “worm bin”** ("Creating notes arrives in
     a later build.").
4. **Full text mode** (tap **Full text**; the query is kept), queries to try:
   - `roadmap`: `2 notes`, "Raised bed layout" and "Seed starting indoors", the word marked in
     each snippet. The raised-bed snippet sits under its heading "Next season": tapping it opens
     the note scrolled to that heading (`#/note/<id>?h=0`); tapping a note title opens the note at
     the top.
   - `sieve`: three notes (Pat Sample, Compost basics and a journal day).
   - `no-dig` or `"no dig"`: quotes and other punctuation are plain words, never an error.
   - `r`: one letter is too short ("Type at least two letters to search note text.").
   - `qqzx`: `No notes mention “qqzx”` with the disabled create action.
   - The `:PROPERTIES:` drawer and `#+` lines are not searched: `filetags` finds nothing.
5. **Offline.** In the dev tools, Network tab, set throttling to Offline. Titles keep working and
   show `From cache · updated <time>` (the age of the loaded note list); Full text shows
   "Full-text search needs a connection." with a **Search titles** button.

## 6. Saving, and the phone on your network

`npm run dev` (script: `apps/web/scripts/review.ts`; `npm run review` is an alias) serves the
invented fixture notes with saving enabled: saves are committed and pushed to a **temporary local
bare remote** that is deleted when you stop it. Nothing selects another remote: the script reads
no environment variable except `PORT` and accepts no option except `--lan`. (The read-only
`npm run dev:fixtures` of batches 4 and 5 was removed on 2026-12-15.)

1. Run one of:

   ```sh
   npm run dev            # this computer only (http://127.0.0.1:5173/)
   npm run dev -- --lan   # also your local network (phones, tablets)
   ```

2. Wait for the banner. It prints:
   - `Temp root:` the temporary folder (`orp-remote-*` in your OS temp directory) holding the bare
     remote (`notes.git`), the app's clone, an "Emacs" clone and the conflicts folder;
   - the API address (always `127.0.0.1`, never the network) and the web app URL;
   - a link to every fixture note;
   - the commands to see what a save committed, for example
     `git -C "<temp root>/notes.git" log --oneline main` and `... log --stat -3 main`: every save
     shows up there as a `#pocket: UPDATE <file> - <date>` commit, and nowhere else (the log
     also holds `#desktop:` commits: the seed from the fixtures and each desktop-edit run below);
   - the stale-base check: `git -C "<temp root>/emacs" desktop-edit <file.org>` appends a comment
     line to that note in the "Emacs" clone, commits `#desktop: UPDATE <file>` and pushes it to
     the temporary bare remote. It takes exactly one tracked fixture file (a relative path with
     `/`; anything else is refused before a byte is written) and ignores your git configuration
     (global, system, `git -c` and every `GIT_*` variable), refuses a clone whose own config has
     a `pushurl` or `url.*` rewrite and pushes to the bare path itself, so the push cannot go
     anywhere else
     (`apps/web/scripts/desktop-edit.ts`). Run it while the note is open in Edit, then change a
     line away from the end of the note (for example the first paragraph; the comment line goes at
     the end) and press `⌘/Ctrl-S` or tap **Done**. A clean editor sends nothing, and the **Save**
     button appears only beside a restored draft. `⌘/Ctrl-S` keeps you in the editor, where the
     merged text shows: your change and `# edited in the Emacs clone` at the end. **Done** goes
     back to Read, which shows your change (comment lines are hidden in Read, review decision 5;
     Edit shows the comment line too).
3. Only the editor's save is allowed through the dev proxy: `GET`/`HEAD` on `/api` and
   `POST /api/notes/<id>/save` with a JSON body. Everything else (including `POST /api/sync`, so
   there is no pull or sync here) gets `405` from the proxy and never reaches the API.
4. Press Ctrl+C to stop. Both servers close and the temporary root is deleted (also on SIGTERM,
   Ctrl+Break and, usually, closing the console window). A **hard kill** (kill -9, ending the process in
   Task Manager, a crash) can leave an `orp-remote-*` folder in the temp directory
   (`$TMPDIR` on macOS, `%TEMP%` on Windows); delete it by hand. On Windows, npm may then ask
   `Terminate batch job (Y/N)?`: the app has already stopped, answer either.

### iOS Simulator on the Mac mini

The Simulator shares the Mac's network, so `--lan` is not needed: run `npm run dev` on the Mac
mini and open `http://127.0.0.1:5173/` in Safari inside the Simulator.

### iPhone on home Wi-Fi

1. Connect the iPhone to the same Wi-Fi as the Mac mini (or PC).
2. On the computer run `npm run dev -- --lan`. Only the web server listens on the network
   (`0.0.0.0`); the API stays on `127.0.0.1` and is reached only through the proxy above. The
   banner lists one `http://<address>:5173/` URL per network address (link-local `169.254.*`
   addresses and virtual adapters such as Hyper-V, WSL, Docker, VirtualBox and VMware are left
   out, review decision 43; if nothing else is left, all are listed) and prints exactly one line:
   `Warning: --lan serves invented fixture data, editable, to anyone on this network until you press Ctrl+C.`
   The web server serves files only from `apps/web`, `packages/` and the installed dependencies
   (`server.fs.strict`, `server.fs.allow`; Vite's default deny list still applies): a `/@fs/`
   request for anything else in the checkout (notes, `data/`, `*.db`, docs) gets `403`.
3. Open the `http://192.168.x.y:5173/` URL (your Wi-Fi address) in Safari on the iPhone.
4. Allow the firewall prompt the first time: macOS "Accept incoming connections" for `node`;
   Windows Defender Firewall "Private networks". If the page does not load, check that the
   network is marked private (Windows) and that the firewall allows `node`.
5. Over plain http on a LAN address the browser does not treat the page as a secure context, so
   the service worker does not register: no offline app shell on the iPhone over `--lan`.
   Everything batches 4 to 6 need works without it.
6. Press Ctrl+C on the computer when you are done; anyone on the network loses access at once.

## 7. Regenerate the screenshots

1. `npm run dev` does not need to be running (the harness starts its own servers).
2. Run:

   ```sh
   npm run screenshots
   ```

   This builds `apps/web`, runs the batch 3 harness, the batch 4 harness
   (`apps/web/scripts/screenshots-read.ts`), the batch 5 harness
   (`apps/web/scripts/screenshots-find.ts`, Find at 390 and 1280px in Light and Dark into
   `docs/screenshots/batch5/`, checking that the field is focused on open, the chips sit in one
   row, full text sends one debounced GET and controls are at least 44px) and the batch 6 harness
   (`apps/web/scripts/screenshots-edit.ts`, the editor on "Compost basics" in Light and Dark into
   `docs/screenshots/batch6/`: 390px with an **emulated** on-screen keyboard, where
   `visualViewport` reports a 336px shorter height and a grey block marks the keyboard, 820px
   with a hardware keyboard and 1280px). The batch 6 harness starts the API with writes enabled
   over its own temporary remote and serves the build through the review-mode proxy; it checks that
   the accessory bar sits on the emulated keyboard with the cursor line above it, that controls are
   at least 44px, and that the one character it types and its Done send exactly one save, which
   lands in the temporary remote as one `#pocket:` commit, and only then replaces
   `docs/screenshots/batch6/` (images and README). The batch 4 harness starts its own API over a
   temporary fixture remote, serves the build with `vite preview`, checks the layout at 390, 1023,
   1024 and 1280px, checks that only GET requests reach `/api` and that controls are at least 44px,
   and only then replaces `docs/screenshots/batch4/` (images and README).

   The batch 3 harness runs first with no API behind it, so it logs
   `http proxy error: /api/index ... ECONNREFUSED 127.0.0.1:8080`; that is expected. It also
   rewrites `docs/screenshots/batch3/`, whose PNGs can come out with different bytes; restore
   them with `git checkout -- docs/screenshots/batch3` if you only meant to refresh batch 4, 5 or 6.

3. Review the result with `git status` and `git diff --stat docs/screenshots/`. What each image
   shows is listed in [`docs/screenshots/batch4/README.md`](screenshots/batch4/README.md),
   [`docs/screenshots/batch5/README.md`](screenshots/batch5/README.md) and
   [`docs/screenshots/batch6/README.md`](screenshots/batch6/README.md).
