# Run the read view (batch 4) by hand

These steps open the batch 4 read view in a browser against invented fixture notes
(`fixtures/read-view/`), served by the real API. Nothing touches a real notes repo, nothing is
fetched over the network, and the app cannot write: the API runs with writes disabled and the dev
proxy forwards only GET and HEAD (anything else gets 405).

Commands run from the repository root. Any shell works (bash, zsh, PowerShell).

## 1. Install

1. Use Node 24 or newer and git: `node --version` should print `v24` or later.
2. Install the dependencies:

   ```sh
   npm ci
   ```

3. Only if you want to regenerate screenshots (step 5): install Chromium for Playwright once:

   ```sh
   npx playwright install chromium
   ```

## 2. Start the API and the web app against the fixtures

1. Run:

   ```sh
   npm run dev:fixtures
   ```

   This builds a temporary local bare git remote from `fixtures/read-view/`, clones it, indexes
   it, starts the API on a free local port (writes disabled, no push) and starts the Vite dev
   server with `/api` proxied to it (script: `apps/web/scripts/dev-fixtures.ts`).

2. Wait for the `Fixture notes:` list. It prints the web app URL (normally
   `http://127.0.0.1:5173/`; set `PORT` to use another, or Vite picks the next free one) and a
   direct link to every fixture note.
3. Leave it running. Press Ctrl+C in that terminal when you are done; it stops both servers and
   deletes the temporary remote.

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

The Read/Edit toggle sits in the note header and starts on Read. Edit shows a placeholder until
batch 6 ("Editing arrives in a later build.", with a Back to Read button).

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
   from**. The app sidebar (Today, Find, New note, More, Recent, Sync) replaces the bottom tab bar.
3. **Narrow layout.** Below 1024px (for example 390px wide) the outline is hidden and "Linked from"
   moves below the body; the bottom tab bar returns.

## 5. Regenerate the screenshots

1. `npm run dev:fixtures` does not need to be running (the harness starts its own servers).
2. Run:

   ```sh
   npm run screenshots
   ```

   This builds `apps/web`, runs the batch 3 harness, then the batch 4 harness
   (`apps/web/scripts/screenshots-read.ts`). The batch 4 harness starts its own API over a
   temporary fixture remote, serves the build with `vite preview`, checks the layout at 390, 1023,
   1024 and 1280px, checks that only GET requests reach `/api` and that controls are at least 44px,
   and only then replaces `docs/screenshots/batch4/` (images and README).

   The batch 3 harness runs first with no API behind it, so it logs
   `http proxy error: /api/index ... ECONNREFUSED 127.0.0.1:8080`; that is expected. It also
   rewrites `docs/screenshots/batch3/`, whose PNGs can come out with different bytes; restore
   them with `git checkout -- docs/screenshots/batch3` if you only meant to refresh batch 4.

3. Review the result with `git status` and `git diff --stat docs/screenshots/`. What each image
   shows is listed in [`docs/screenshots/batch4/README.md`](screenshots/batch4/README.md).
