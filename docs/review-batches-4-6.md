# Hands-on review checklist: batches 4 to 9 (read, search, edit, link picker, note creation, journal)

A plain checklist for trying the read view (batch 4), Find (batch 5) and the editor with its save
flow (batch 6), the link picker (batch 7), note creation (batch 8) and the journal and Today (batch 9) by hand, on the Mac mini or the PC, in a desktop browser, the iOS Simulator or an
iPhone. Everything runs against **invented fixture notes** (`fixtures/read-view/`) in a temporary
git remote that is deleted when you stop it. Your real notes are never touched.

Tick the boxes as you go and note anything that feels wrong next to it. The open questions at the
end are product decisions only you can make: each says what the app does today and where to see it.

## 1. Start it

You need Node 24 or newer and git. From the repository root:

```sh
npm ci
npm run dev
```

`npm run dev` (`npm run review` is the same command under its earlier name) starts the real API
and the web app over a temporary copy of the fixture notes
with **saving turned on**. Saves commit and push only to the temporary bare remote inside the
temporary folder it prints; nothing else can be written. The start banner prints:

- the web URL (normally `http://127.0.0.1:5173/`) and a direct link to every fixture note;
- the temporary root folder, and the command that shows what your saves committed:
  `git -C <temp root>/notes.git log --oneline main` (run it in a second terminal after a save; each
  save is one `#pocket: UPDATE …` commit, while `#desktop: …` commits are the fixture seed and the
  "Emacs" clone below);
- the path of a temporary "Emacs" clone and a one-line git command,
  `git -C <temp root>/emacs desktop-edit permanent/compost_basics.org`, that appends the comment
  line `# edited in the Emacs clone` to the end of that note, commits it as `#desktop: UPDATE …` and
  pushes it to the temporary bare remote, ignoring your git configuration; it accepts one tracked
  fixture file only (used in "Change made elsewhere" below).

The web app reloads itself when its code changes. The API does too (batch 9 round 1): when a file
under `apps/api/src` or `packages/org/src` changes (a `git pull`, a checkout, an edit), the API
restarts in place on the same port with the new code, after the same confinement checks, keeping
the temporary remote and everything written to it, and the terminal prints one line,
`API reloaded (server code changed)`. Changes within 300 ms are one reload. If that line never
appears after pulling server changes, stop and start `npm run dev` again.

Open pages follow without a reload (batch 9 round 2): while the API restarts, its requests
answer 503 restarting and the app shows its usual "The server is restarting" text; once the API is
back, the kit tells every open page (also over `--lan`) and the app fetches the index and the open
notes again, keeping open fields, composers and drafts. The browser console prints one line per
reload, `Pocket (dev): the API reloaded; refreshing data.` Production builds hold none of this.

Press **Ctrl+C** to stop. The temporary folder is deleted; check that the printed folder is gone.
On Windows npm then asks `Terminate batch job (Y/N)?`: answer `Y` (the servers have already
stopped and the folder is already gone).
If the terminal is closed or the process is killed hard instead, an `orp-remote-*` folder can be
left in the system temp folder; it only holds fixture data and can be deleted by hand.

### Where to open it

- [ ] **Desktop browser** on the same machine: open the printed `http://127.0.0.1:5173/`.
- [ ] **iOS Simulator on the Mac mini**: the Simulator shares the Mac's network, so plain
      `npm run dev` is enough. Open Safari in the Simulator and go to `http://127.0.0.1:5173/`.
      Toggle the software keyboard with **I/O → Keyboard → Toggle Software Keyboard** (⌘K) so the
      accessory bar can be checked.
- [ ] **iPhone on home Wi-Fi**: on the Mac mini (or PC) run

      ```sh
      npm run dev -- --lan
      ```

      It prints one `http://<address>:5173/` line per network interface (use the
      `192.168.x.y` one; link-local `169.254.x.y` and virtual-adapter addresses from WSL,
      Hyper-V, Docker and similar are left out, decision 43) and the warning
      `Warning: --lan serves invented fixture data, editable, to anyone on this network until you press Ctrl+C.`
      Only the web server listens on the network; the API stays on the machine. On first run allow
      the firewall prompt (macOS: "Accept incoming connections"; Windows Defender: "Private
      networks"). Open the printed address in Safari on the iPhone. Over plain `http` on a LAN
      address the service worker does not register; nothing in batches 4 to 6 needs it.

## 2. Read (batch 4)

- [ ] **Person note "Pat Sample"**: header `Person · in Sample Garden (MOC)`, title,
      `aka Pat S., Pat · created Nov 5, 2026 · linked from 5`, a `:person:` chip. The ID is never shown.
      Checklist under "Shared projects", mailto link under "Contact", "soil test kit" is a missing
      link (dashed underline). "Linked from" journal rows show a snippet.
- [ ] **MOC "Sample Garden (MOC)"**: "Notes · 5" rows with type labels; "Add a note to this map"
      opens the note picker (batch 12; before, it was disabled with its reason). A note listed twice in a map shows once (decision 3; not in
      these fixtures: add a second `- [[id:…][…]]` line for a listed note in Edit, then Read).
- [ ] **Comment lines** (decision 5): a `# …` line shows in Edit but not in Read (after the
      "Emacs" clone command below, the line `# edited in the Emacs clone` is in Edit only).
- [ ] **"Compost basics"**: table, `TODO` heading with `:weekly:` chip and `SCHEDULED:` date,
      checklist, `DONE` heading, quote, external link (new tab). Missing links "leaf mould" and
      "Worm Bin" open the missing-link sheet (create actions disabled; Cancel / Escape closes).
      "old note" shows the toast "This note could not be found…".
- [ ] **Back** returns to the previous note; a deep link's Back goes to Today.
- [ ] **Wide layout** (window 1024 px or wider, or iPad landscape): Outline and Linked from in a
      right column, sidebar instead of the tab bar. Narrow: outline hidden, Linked from below.
- [ ] **Offline** (Safari/Chrome dev tools → Network → Offline): reading a loaded note still works.

## 3. Find (batch 5)

Open **Find** (tab bar, sidebar, or `#/find`).

- [ ] Empty field: "Recent" list (notes you opened here first), chips All, People, MOCs, Notes,
      Books, Journal with counts; MOCs alone shows `1 map · A–Z` and `Sort: name`.
- [ ] Titles: `sample`, `pat s.` (alias hint), `cmpst` (fuzzy), `worm bin` (no match → "Search
      full text for …" and a disabled Create).
- [ ] Full text: `roadmap` (2 notes, tap a snippet → opens at that heading), `sieve`, `no-dig`,
      `r` (too short), `qqzx` (no results), `filetags` (finds nothing).
- [ ] Offline: Titles show `From cache · updated …`; Full text says it needs a connection.

## 4. Edit (batch 6)

Open **Compost basics** and tap **Edit** in the header (the first time, "Loading editor…" shows
for a moment while the editor loads). **Done** sits next to the Read/Edit toggle. On the iPhone or
Simulator, tap into the text so the on-screen keyboard opens.

- [ ] **Raw text**: Edit shows the org text as written (tags as `:garden:soil:`, drawers and
      `#+` lines visible), in a monospace font, with syntax colours (TODO, DONE, tags, links,
      dates, drawers in muted colours).
- [ ] **ID lock**: the `:ID:` line near the top is muted with an "ID locked" label. Try to type in
      it, select all and delete (everything except the `:PROPERTIES:`, `:ID:` and `:END:` lines goes),
      and paste over a selection that includes it: the ID line never changes. Undo and redo
      afterwards: they never change it either. Select all then paste: the pasted text goes
      below the drawer (decision 35).
- [ ] **Heading IDs** (decision 22): a heading's own `:ID:` is locked the same way (none in the
      review fixtures: in Edit, paste `* Locked heading`, `:PROPERTIES:`, `:ID: sample-heading-id`,
      `:END:` as four lines at the end of a note). Its ID line shows "ID locked"; typing in it,
      removing the heading's stars or pressing Enter at the end of the heading line does
      nothing. Selecting the heading line together with its whole drawer and deleting removes
      them (links to that ID would be left as they are, as in Emacs).
      Also try pressing Enter inside the drawer (refused: a blank line would end the drawer and
      the file would lose its ID; see question 34).
- [ ] **Accessory bar with the keyboard open** (iPhone / Simulator): a bar sits directly on top of
      the keyboard and moves with it. Try **every** button, each on a suitable line:
  - [ ] **Link**: opens the link picker (batch 7; try it in section 4b).
  - [ ] **H−**: on `** …` (or any heading) adds a star (deeper level).
  - [ ] **H+**: removes a star (`** Topic` → `* Topic`); at level 1 nothing happens.
  - [ ] **`*`**: inserts a new sibling heading after the current heading's subtree, cursor after
        the stars.
  - [ ] **`-`**: on an empty line inserts `- `; on a list item adds the next item.
  - [ ] **TODO**: cycles the heading `* Task` → `* TODO Task` → `* DONE Task` → `* Task`.
  - [ ] **`:#:`**: opens a tag prompt suggesting existing tags; the pick is appended to the
        heading as `:tag:` (in the preamble it goes into `#+filetags:`).
  - [ ] Every button is easy to hit (44 px) and tapping it does not close the keyboard.
- [ ] **Typing `[[`** opens the link picker with what you typed after `[[` as its search
      (section 4b).
- [ ] **Cursor above the bar**: go to the last line of a long note (Pat Sample) and type; the line
      stays visible above the bar.
- [ ] **Idle save**: type a few words and stop. The status goes **Saving** then **Saved** (a dot
      only, no toast) after about 5 seconds. In a second terminal,
      `git -C <temp root>/notes.git log --oneline -3 main` shows a new `#pocket: UPDATE …` commit.
- [ ] **Done**: type, then tap **Done**: it saves at once and returns to Read showing your text.
      Switching the toggle to **Read** does the same.
- [ ] **Leave**: type, then tap Back (or switch to another app on the phone): one more commit
      appears.
- [ ] **Reload restore** (desktop Chrome or Edge, which can block single requests): leaving the
      page starts a save, and if that save gets through there is nothing to restore. So block only
      the save: dev tools → **Network request blocking** (or right-click an earlier save request in
      the Network panel → **Block request URL**) with the pattern `*/api/notes/*/save`. GETs stay
      allowed. Type something and reload: the note opens in Edit with "Unsaved changes from …" and
      **Save** / **Discard**. Remove the block before you press either, then:
  - [ ] **Save**: the status goes **Saving** then **Saved**, and
        `git -C <temp root>/notes.git log --oneline -3 main` shows a new `#pocket: UPDATE …` commit.
  - [ ] **Discard**, as a separate round (block the save, type, reload, remove the block): the
        editor shows the server's text again, no commit appears, and
        `git -C <temp root>/notes.git show main:permanent/compost_basics.org` does not contain what
        you typed.
- [ ] **Offline**: dev tools → Offline (or airplane mode with `--lan`) while editing: the editor
      stays open with your text and you can keep typing. A save (the idle save or `⌘/Ctrl-S`)
      shows **Not synced** with "No connection. Your text is kept on this device." and the draft is
      kept; back online, it saves once. Opening Edit while offline shows "Editing needs a
      connection", unless this device holds an unsaved draft of the note: then the editor opens
      with that draft.
- [ ] **Change made elsewhere (stale base)**: open **Compost basics** in Edit, then run the
      "Emacs" clone command printed at start (it appends a comment line to the end of that note in
      the temp remote):
  - [ ] **Disjoint change**: edit a line near the top and wait for the idle save (or tap Done):
        it merges silently, and the line `# edited in the Emacs clone` appears at the end of your
        editor (Read hides comment lines, decision 5).
  - [ ] **Overlapping change**: run the Emacs command again, then in the editor change the very
        end of the note (for example add a word to the last line) and tap **Done**: the status
        shows **Conflict**, the editor stays open with the placeholder "This note changed elsewhere
        while you were editing. The conflict view arrives in a later build. …" and becomes
        read-only; keyboard focus moves to that explanation, and **Back to Read** leaves it.
        Reopening the note, or switching to Edit again, shows the same read-only placeholder with
        no **Save** or **Discard** (the draft is kept until the batch 10 conflict view).
  - [ ] **Overlap while a save is under way** (review fix C03): the two changes are never
        joined into one line. Open **Raised bed layout** in Edit and run the Emacs command with
        that file (`git -C <temp root>/emacs desktop-edit permanent/raised_beds.org`); it adds
        `# edited in the Emacs clone` as a new last line. In dev tools → Network set throttling to
        **Slow 3G** (so the save takes a few seconds). Change a word near the top and press
        `⌘/Ctrl-S`. While the status still shows **Saving**, click at the very end of the note
        (the empty line after the last line) and type a line of your own. When the save finishes
        the status shows **Conflict**, the same placeholder appears, and the editor is read-only
        and still shows exactly what you typed (no `# edited in the Emacs clone` line, nothing
        mixed). `git -C <temp root>/notes.git log --oneline -3 main` shows your top-of-note change
        as one `#pocket: UPDATE …` commit and nothing after it. Edits on different lines (for
        example at the end of the last line of text, not on the empty line after it) still merge
        as in "Disjoint change". Turn throttling off afterwards.
- [ ] **Not synced survives a reload** (review fix C07): a save committed on the server but not
      pushed keeps its draft. Open **Pat Sample** in Edit and type something. In a second
      terminal move the temporary remote away: `mv <temp root>/notes.git <temp root>/notes.git.away`
      (PowerShell: `Rename-Item <temp root>\notes.git notes.git.away`). Press `⌘/Ctrl-S`: the
      status shows **Not synced** with the server's sentence. Reload the page: the note opens in
      Edit with your text, the status shows **Not synced** with "This change has not synced yet.
      Save sends it again.", and the "Unsaved changes from …" banner offers **Save** and
      **Discard** (before this fix the draft was deleted as "identical" and the note showed
      Saved). Move the remote back (`mv <temp root>/notes.git.away <temp root>/notes.git`), wait a
      few seconds, then go offline and online again (dev tools): nothing is sent, and
      `git -C <temp root>/notes.git log --oneline -3 main` shows no new commit. Tap **Save**: the
      status goes **Saving** then **Saved**, and the log now shows your `#pocket: UPDATE …`
      commit. (Typing, **Done**, Back or leaving the page also send it. A save of any other note
      pushes it too: the server pushes every commit it holds.)
- [ ] **Wide layout** (1024 px or wider, Mac/PC browser or iPad landscape with a hardware
      keyboard): an inline toolbar with the seven actions above the editor, **Outline** (tap a
      heading: the cursor moves there) and **Linked from** beside it. A narrower desktop window
      also shows the inline toolbar, without the side column. Shortcuts: `⌘/Ctrl-K` link placeholder, `Alt-←` / `Alt-→` heading
      up/down, `⌘/Ctrl-Enter` new sibling heading, `⌘/Ctrl-Alt-T` TODO, `⌘/Ctrl-S` save now.
- [ ] **iPad with the on-screen keyboard**: the accessory bar is used instead of the toolbar.
- [ ] **Check where saves went**: `git -C <temp root>/notes.git log --stat main` shows two
      kinds of commit in the temporary remote: your saves as `#pocket: UPDATE …`, and `#desktop:`
      commits from the "Emacs" clone (`#desktop: seed from fixtures` at the start and one
      `#desktop: UPDATE …` per desktop-edit run). To see the app's saves alone run
      `git -C <temp root>/notes.git log --stat main --grep="^#pocket:"`: each names only the
      fixture note you edited. `git status` in this repository is clean.
- [ ] **Stop**: Ctrl+C (answer `Y` on Windows), and the printed temporary folder no longer
      exists.

## 4b. Batch 7: link picker

Same start as section 1 (`npm run dev`; the picker searches on the device, so it needed no new
server route). Open
**Compost basics** in Edit. Before that, open **Pat Sample** and **Seed starting indoors** once
each, so there is something recent.

- [ ] **Open from the bar** (iPhone / Simulator): put the cursor mid-sentence, tap the link button.
      A bottom sheet with a grab handle slides up **on top of the keyboard**, the search field has
      focus (keyboard stays up), and after closing it the cursor is where you left it.
- [ ] **Open on a wide screen**: on the Mac/PC (or iPad with a hardware keyboard) press **⌘K /
      Ctrl+K**: a popover opens at the cursor (below it, or above it near the bottom of the window);
      the link button in the toolbar opens the same. In a very short window (make it about 400 px
      tall) it is still a popover at the cursor, just small, and its content scrolls; arrow keys
      keep the highlighted row in view. See question 64.
- [ ] **Recent and related** (empty search): headed "Recent and related", at most 12 rows, each with
      a type label and title, in this order (decision 51): the parent MOC **Sample Garden (MOC)**
      (from `#+parent`) first, the two notes you opened, the notes Compost basics already links
      to, and yesterday's journal day last if there is one (the fixtures only have 10 and 12
      December, so on other days that row is absent; see question 52). The parent MOC and
      yesterday always keep their places, however many notes you opened.
- [ ] **Fuzzy search**: type `seed`, then `sd ind`: Seed starting indoors is found both ways;
      exact and prefix matches come first (the same ranking as Find).
- [ ] **Alias**: type `Pat S.`: the row shows **Pat Sample** with `aka Pat S.` beneath (decision
      59). Pick it: the note gets `[[id:bbbbbbbb-…-000000000002][Pat S.]]` (the alias is the
      description).
- [ ] **Selection** (decision 54): select the word `Ratios` and press ⌘K / Ctrl+K (or the link
      button): the search starts with `Ratios`. Pick **Seed starting indoors** (clear the field
      and search for it): `Ratios` is replaced by `[[id:…][Ratios]]` (your words are the
      description, as in Emacs).
- [ ] **The note itself** (decision 57): search `compost` in Compost basics: Compost basics
      itself is not offered (a heading with its own ID would be).
- [ ] **Title pick**: pick a row found by its title: `[[id:…][<title>]]`, cursor right after
      `]]`, keyboard still up (phone).
- [ ] **Chips**: tap **MOCs**: only maps (A–Z with an empty search: the whole type, not the
      recent rows; see question 61). Try People, Notes, Books and Journal too.
- [ ] **Journal day**: Journal chip, pick **December, 10 2026 (Thu)**: the link is
      `[[id:2026-12-10][December, 10 2026 (Thu)]]` (linked by its date ID).
- [ ] **Date text** (decision 53): in the Journal chip (or All) type `2026-12`: both December
      days; `2026-12-12`: that day; `yesterday` / `today`: that day when its file exists (on 13
      December 2026, `yesterday` finds the 12th). Find's Journal chip does the same.
- [ ] **`[[` replaces, not duplicates**: type `see [[`, then `compost` in the picker and pick:
      the line reads `see [[id:…][Compost basics]]` with no extra `[[`.
- [ ] **Cancel keeps `[[`**: type `[[` and close the picker (×, Escape, or tap outside): `[[`
      stays in the text exactly as typed and nothing else changes.
- [ ] **Keyboard (desktop)**: ⌘K, type, ↓ / ↑ move the highlight, Enter inserts.
- [ ] **No match**: type `Mulch depth`: "No titles or aliases match “Mulch depth”" and a
      **Create note “Mulch depth”** row. Since batch 8 tapping it creates a real note: see 4d.
- [ ] **Create below the results** (decision 56): type `Compost`: the results, then **Create note
      “Compost”** below them. Type `compost basics` (a title exactly, any case): no create row.
- [ ] **Offline**: turn the connection off (DevTools offline, or airplane mode with the page already
      open), search `Mulch depth`: the create row is disabled with "Creating notes needs a
      connection". Picking existing notes still works.
- [ ] **ID line**: put the cursor inside the `:ID:` value and insert a link: nothing is inserted
      (the ID lock), the picker closes and a toast says "Links can't go in the ID line"
      (decision 55).
- [ ] **Alias with a line break** (not in the fixtures, so not by hand): an alias whose quoted
      `ROAM_ALIASES` entry decodes to several lines is written on one line, each line break
      replaced by one space. See question 63.
- [ ] **Saved like typing**: after inserting, the link is saved by the usual idle save / Done
      (one `#pocket: UPDATE` commit), and a CRLF note keeps its line endings (check with
      `git -C <temp root>/notes.git show main`).

## 4c. Refactor before batch 8: TanStack Query and Router (nothing should look different)

The index and note loading moved to TanStack Query and the screens to TanStack Router on the same
hash URLs (design.md D14, `refactor-query-router-decision.md`). Nothing is meant to change; these
checks are about the browser history, which agents could only test in jsdom and desktop Chromium.
Same start as section 1.

- [ ] **Deep link, then Back** (iPhone Safari and the installed PWA): open a fixture note's link
      from the banner directly (or paste it in a new tab). The header **Back** goes to **Today**,
      not out of the app. In Safari, the browser's own back then leaves to the page before.
- [ ] **Back within the app**: Today → Find → open a note → header Back returns to Find with the
      query, chip and mode as you left them; again Back (header or browser) to Today.
- [ ] **Swipe back** (installed PWA and Safari on iPhone): after Find → note, an edge swipe returns
      to Find, the same as header Back; a swipe on the deep-linked first screen behaves as before
      (in the PWA it does nothing; in Safari it leaves the app's page).
- [ ] **Links in a note**: follow an `id:` link, then Back: the previous note, at the scroll
      position you left (the browser restores it; nothing scrolls to the top on its own).
- [ ] **Tab bar**: tapping the tab you are on does nothing (no extra Back step).
- [ ] **Reload on a note** (pull to refresh in Safari, or reload on the Mac): the same note opens,
      at the same heading if the URL has `?h=`, and header Back still goes to Today if the note
      was the first screen.
- [ ] **Index failure**: stop the dev server's API (or go offline in DevTools before opening the
      app), open Find: "Could not load the note list." with **Retry**; bring it back, Retry
      loads the list. The link picker shows the same.

No new open questions.

## 4d. Batch 8: note creation and templates

Same start as section 1 (`npm run dev`: review mode can now create notes, still only in the
temporary remote; `npm run dev:fixtures` refuses creation as it refuses saves). After each create,
`git -C <temp root>/notes.git log --stat -1 main` shows the one `#pocket:` commit and the files it
touched. New files are in the clone at `<temp root>/app/<folder>/<slug>.org`.

**Golden comparison (task 8.1, a stop before merge).** Open these four files next to what your
Emacs capture templates produce for the same title and compare them byte for byte (header order,
spaces after the colons, the blank line after the header, the `:ID:` padding, the final newline):

- `fixtures/templates/notes/permanent/sample_idea.org` (Note, title "Sample Idea")
- `fixtures/templates/notes/literature/sample_novel.org` (Literature, title "Sample Novel")
- `fixtures/templates/notes/maps/sample_topic.org` (Map of content, typed "Sample Topic")
- `fixtures/templates/notes/people/robin_sample.org` (Person, title "Robin Sample")

They were rendered by `renderTemplate` at 13 December 2026, 10:00, and indexed by the Emacs oracle
with 0 mismatches. The slug table checked against `org-roam-node-slug` is
`fixtures/templates/slug-cases.json` (59 titles). Questions 65 to 67 are the bytes to look at.

- [ ] **New tab**: tap **New**: "Pick a template." and four cards, **Note** (`permanent/`),
      **Literature** (`literature/`), **Map of content** (`maps/`), **Person** (`people/`),
      each with a short detail; below them a disabled journal shortcut with "Adding a topic to
      today's journal arrives in a later build." (question 69).
- [ ] **Title step and preview**, for each template: tap the card, type a title. The path
      (`permanent/mulch_depth.org` for "Mulch depth") and the whole file appear below as you
      type, with `(new ID on create)` where the ID goes and `#+created:` at the device's current
      minute (Person: date only). Map of content adds ` (MOC)` to the title but not to the file
      name; typing `Soil topics (MOC)` does not double it (question 71).
- [ ] **Create**: tap **Create**: the note opens in **Edit** with the cursor at the end of the body
      (after `* Notes` for a map), the status goes Saving → Saved, and the file in the clone is
      exactly the preview with a real ID. Header **Back** goes to the template cards, not the title
      step (question 70). The note is in Find straight away.
- [ ] **Titles that cannot be created**: an empty title, `???` or `🌱` (no letter or digit):
      Create stays disabled and the reason is shown under the field (question 66).
- [ ] **Duplicate**: Note, title `Compost basics`: "“Compost basics” already has this file name
      (permanent/compost_basics.org). Nothing was created." with **Open “Compost basics”**.
      Nothing is committed. Try `COMPOST BASICS` too: the same (question 75).
- [ ] **Duplicate from elsewhere**: in the "Emacs" clone (`<temp root>/emacs`) add a file
      `permanent/mulch_depth.org`, commit it and push it to the temporary remote with git. Then,
      without reloading the app, create Note "Mulch depth": still refused, because the server
      pulls before it checks.
- [ ] **Offline**: DevTools offline (or airplane mode with the app open): the cards and Create are
      disabled and "Creating notes needs a connection" shows (question 81). Back online: enabled.
- [ ] **From Find**: search `worm bin` (no match), tap **Create note “worm bin”**: the template
      cards with the title carried; pick one: the title step with `worm bin` filled in.
- [ ] **From the link picker**: in Compost basics' editor, open the picker, type `Mulch depth`,
      tap **Create note “Mulch depth”**: a "New note" sheet with the cards; pick Note, Create: the
      sheet closes and `[[id:<new>][Mulch depth]]` is at the cursor. On a duplicate, **Open “X”**
      leaves the editor (saving it) and opens that note (question 76).
- [ ] **Missing link, direct**: open Compost basics (read view), tap the dashed **Worm Bin**:
      **Create as Note (permanent)**: the new note `permanent/worm_bin.org` opens in Edit; Back
      returns to Compost basics, where the link is now a normal link. One commit,
      `#pocket: UPDATE worm_bin.org, compost_basics.org - …`; in Compost basics only
      `[[roam:Worm Bin]]` changed, to `[[id:<new>][Worm Bin]]` (question 72).
- [ ] **Missing link with a description**: tap **leaf mould** (`[[roam:Leaf Mould][leaf mould]]`),
      **Choose a template…**, pick Literature: the title step says `Leaf Mould`; Create: the link
      becomes `[[id:<new>][leaf mould]]` (its description kept).
- [ ] **Same link twice** (by hand): in Edit, add a second `[[roam:Worm Bin]]` line, Done, then tap
      the second one and create: only that one changes (question 72).
- [ ] **Changed elsewhere**: open Compost basics, run the "Emacs" clone's `desktop-edit` on it
      (section 1), then tap **Worm Bin** and create without reloading: it still works, and the
      Emacs line and the new link are both in the file (merged). Overlapping edits are refused
      with "The note with this link changed elsewhere. Nothing was created. Open it again and
      retry." and nothing is committed; that case is hard to make by hand (test: "overlapping
      edits are never joined…" in `apps/api/test/create-api.test.ts`; question 73).
- [ ] **Remote down** (tests only: "an unreachable remote creates nothing (502)…" in
      `apps/api/test/create-api.test.ts`): unlike a save, nothing is created (question 74).
- [ ] **Not sure it was created** (test: "a push whose answer was lost (review L)" in
      `apps/api/test/create-api.test.ts`): a push that timed out after the remote took it answers
      created; if the remote does not show it (or cannot be checked), "Could not confirm whether
      the note was created. If it was, it appears after the next sync." (question 89). By hand,
      in `<temp root>/app` run
      `git remote set-url --push origin /nowhere`
      and create a note: that sentence, not "Nothing was created". Then run
      `git config --unset remote.origin.pushurl`
      and sync: nothing appears.
- [ ] **Ignored file name** (question 91): in the "Emacs" clone add `permanent/sample_hidden.org`
      to `.gitignore`, commit and push; create Note "Sample Hidden": "The notes repository
      ignores this file name (permanent/sample_hidden.org). Nothing was created."
- [ ] **One create at a time**: in Compost basics' editor, open the picker, start a create and
      close the sheet before it finishes, then create from the New tab straight away: "Another
      note is still being created. Nothing was sent. Try again when it is done." The status comes
      back to what it was (question 90). Hard to time by hand; test: "overlapping creates from two
      mounts (review M)" in `apps/web/src/create/useCreateNote.test.tsx`.

## 4e. Batch 9: journal and Today

Same start as section 1. `npm run dev` now also seeds four invented journal days
(`fixtures/journal-days/`): **21 November 2026**, **11 December 2026** (its file still has a UUID
ID), **14 December 2026** (two topics, headings at three levels) and **15 December 2026**. The kit
has no fixed clock: **Today is your real date**, which has no file yet. Open a fixture day
directly with `#/today/2026-12-14`. Each add is one `#pocket: UPDATE <date>.org - …` commit in the
temporary remote (`git -C <temp root>/notes.git log --stat -1 main`); the day's file is in
`<temp root>/app/journal/<date>.org`.

- [ ] **Start screen** (the day header, your decision of 2026-12-16): open the app's root URL.
      Today is the first screen: "TODAY", the title in the journal format
      (`December, 16 2026 (Wed)`), then one compact row: "‹ Tue 15 | **Today** | Thu 17 ›" (Today
      highlighted), a calendar icon and a quiet "Open as note" (an icon on the phone; only when the
      day has a file). There is no visible date field. "Nothing written today yet" with the file
      the first line will create, **Start a topic** and **Open yesterday**. The "Add to today…"
      composer is pinned just above the tab bar on the phone and the iPad, and sits under the day
      row, the width of the text, on a computer. Recently edited notes stay below (question 110).
- [ ] **One tap to type** (on the iPhone: the human check for task 9.2): from the home-screen
      icon (or a fresh load), tap the **Add to today…** composer above the tab bar. It has focus
      **and the keyboard is up**; count the taps (launch plus one). Write the count in the PR.
      The harness counts 1 in Chromium; iOS Safari's keyboard is what needs your hand. Check that
      the pinned composer stays above the tab bar with the keyboard up and in landscape (safe
      areas).
- [ ] **First topic creates the day**: in the composer type a topic, Shift+Enter (on the phone see
      question 119), some text, Enter. The day appears in
      the read view. In the clone `journal/<today>.org` starts with the `:ID:` drawer holding the
      date, `#+title:` in the same format, `#+filetags: :journal:daily:`, a blank line, then
      `* <topic>` and the text. Open it in your Emacs setup: the title and ID are what
      `org-roam-dailies` would make (question 95).
- [ ] **Append at the end**: add a second topic (type it, Enter): it goes after the last line of
      the file, no blank line added (question 95).
- [ ] **Add under any heading** (a plus on every heading, your decision of 2026-12-16): open
      `#/today/2026-12-14`. Every heading has a muted pencil and a muted plus after it. Tap the
      plus of "Beds" ("Add under Beds"): a composer opens after "North bed" (the end of Beds'
      subtree), indented to the third level with `***` in the margin, placeholder "New subtopic
      under Beds". Type `Netting`, Enter: `*** Netting` goes after "Fleece pegged down on both
      sides.", before `* Kitchen`. Then the plus of "Frost": `Fleece`, Shift+Enter, `Back on the
brassicas.`, Enter: `** Fleece` with that line goes after Netting. Nothing else in the file
      changes. Escape or **Cancel** closes a composer. With text in one, the other pluses and the
      pencils wait ("Finish adding under “Beds” first."); an empty one closes when another opens.
- [ ] **Heading hierarchy** (your design task of 2026-12-16): on `#/today/2026-12-14` "Frost",
      "Beds" and "North bed" are three visibly different levels (serif 22 / 18 / 17 italic, 20 / 17
      / 17 on the phone), each indented 20 px (12 px on the phone) from its parent, with body text
      at its heading's indent and the stars `*`, `**`, `***` muted in the margin. Switch Light,
      Sepia and Dark (More): nothing moves. With VoiceOver, the stars are not read and the headings
      are levels 2, 3 and 4. No blue "Add under" links remain. Open a note (`Compost basics`): the
      Read view uses the same levels; Edit is unchanged.
- [ ] **Day stepping**: ‹ and › move a day (their labels follow: "‹ Sun 13", "Tue 15 ›"); **Today**
      comes back and is highlighted only on today. Browser **Back** then leaves Today rather than
      walking back through the days (question 105). Tap the calendar icon: the native date picker
      opens (on the iPhone too). Pick **11 December 2026**: the kicker reads "JOURNAL", its topic
      shows, the composer reads "Add to Fri 11…" and adding to it writes to 11 December (question
      103); in the clone its `:ID:` is still the UUID (question 108).
- [ ] **Links**: on 15 December, **Pat Sample** opens the person. **Open as note** opens the day
      in the normal note view (Edit works there as for any note).
- [ ] **Structure refused**: in the composer, a topic whose text has a line starting `* ` or `#+`: refused
      with "A line cannot start with “* ” or “#+”: it would change the outline of the day.
      Nothing was added." (question 98).
- [ ] **Changed elsewhere**: open `#/today/2026-12-14`, then in the "Emacs" clone edit
      `journal/2026-12-14.org` by hand (add a line under `* Kitchen`), commit and push with git.
      Without reloading, **Add under Frost**: it still works (merged). Now edit the "Frost"
      heading line in the Emacs clone, push, and **Add under Frost** again without reloading:
      "This topic changed elsewhere since the day was loaded. Nothing was added; your text is
      kept." and nothing is committed (question 100).
- [ ] **New tab shortcut**: **New** → **Or add a topic to today's journal**: Today opens with the
      composer focused (on the iPhone the keyboard may need one more tap, question 109).
- [ ] **Edit in place** (your decision of 2026-12-16): on `#/today/2026-12-15` tap the pencil
      beside "Market" ("Edit “Market”"). A field opens in place holding `* Market` and its line
      only. Add a line, **Save**: one `#pocket: UPDATE 2026-12-15.org - …` commit whose diff is
      that line, and the day shows it. On `#/today/2026-12-14` the pencil beside "Frost" opens
      "Frost" without its "Beds" subheading, which has its own pencil. While a field is open, the
      other pencils, the pluses and the composer are disabled ("Finish editing “Frost” first."); **Cancel**
      discards. On the iPhone, note whether the keyboard comes up on the pencil's tap (the field
      loads after the tap, so iOS may need a second tap). Type `* New topic` on a line of its own
      and save: it becomes a heading of its own (question 115).
- [ ] **Edit in place: draft and conflict**: open "Market"'s field, go offline (DevTools), type,
      **Save**: "Not synced", the field closes, and Today says "“Market” has unsaved changes on
      this device…" with every pencil and plus disabled. Type in a field and wait: nothing is
      committed until **Save** (Cancel after a pause commits nothing). Reload while still offline, then go online:
      "Market"'s field is open again with your text and "Unsaved changes from this device."
      (**Open as note** → Edit shows the same draft). Then change "Market"'s line in the Emacs
      clone and push, and save an overlapping change from the field: the conflict message shows,
      the draft is kept and nothing is committed (question 116).
- [ ] **Offline**: DevTools offline (or airplane mode with the app open): the day still shows,
      the pencils and pluses and the composer's add button are disabled, and "Adding to or editing
      the journal needs a connection" shows under the composer (question 106). Back online:
      enabled.
- [ ] **Link to yesterday**: in a note's editor open the picker and type `December, 15`: the day
      is a row with its title; choose it: `[[id:2026-12-15][December, 15 2026 (Tue)]]`
      (question 107).
- [ ] **Midnight** (hard by hand; tests "spec: Written offline before midnight, synced after" in
      `apps/web/test/today.test.tsx` and `apps/web/src/journal/clock.test.ts`): a form opened at
      23:50 and sent at 00:10 goes to the earlier day; with no form open, Today turns over at
      local midnight (question 102).

## 4f. Batch 10: sync status, conflict view, error states

Start the kit with `npm run dev` (section 1). The app now syncs live: it pulls when it opens, when
you come back to it, and every 60 seconds while visible. A pull never pushes. The kit prints a
second address, `/__kit`, with three buttons that act on the kit's temporary remote only:
**Make a conflict**, **Refuse pushes** and **Accept pushes**.

Screenshots: `docs/screenshots/batch10/` (390, 820 and 1280 px, Light and Dark; harness captures).

### Status (task 10.1)

- [ ] With nothing pending, the header (phone) or sidebar (wide) shows only the dot: Saved.
- [ ] Edit a Today section and tap Save: the status shows Saving, then the dot. No toast.
- [ ] With a screen reader on: Saving and Saved are read politely; Conflict and Not synced are
      read at once (assertive), once each time the status becomes one of them.
- [ ] "N queued" has nothing behind it until batch 11 (the story page shows it).

### Conflict view (task 10.2)

- [ ] Open `/__kit` and tap **Make a conflict**. Back in the app (switch tabs or wait up to a
      minute): the status shows Conflict. Tap it: the conflict view for "Compost basics".
- [ ] The heading reads "This note changed in Emacs · desktop while you were editing", with
      "pushed <time>". **Changed section** shows the place that differs; **Whole file** shows both.
- [ ] **Keep Emacs · desktop**: the note opens with the Emacs text and a 4-second toast "Kept
      Emacs · desktop." with Undo. Tap **Undo**: the conflict view is back with your text intact.
- [ ] **Keep mine**: the note opens with your text; `git log` on the temp remote shows one new
      `#pocket: UPDATE compost_basics.org - …` commit.
- [ ] Make another conflict, tap **Merge by hand**: the editor shows both versions between
      marker lines. **Done** stays disabled until every marker line is gone; then Done commits
      exactly the text left.
- [ ] Make a conflict, then before choosing, run the desktop-edit alias on the same file (section 1) and tap Keep mine: the app shows Conflict again (never a silent merge).
- [ ] From the editor: a save that conflicts shows "Open the conflict".
- [ ] A deleted note (round 1, JC): on `/__kit` tap **Refuse pushes**, save an edit to a note,
      tap **Accept pushes**, then delete that note on the temp remote with the desktop alias
      (section 1) and wait for a pull. The status shows Conflict; the view says "This note was
      deleted in Emacs · desktop while you were editing" and shows your version. **Restore mine**
      commits it back at the same path; **Accept deletion** asks first, then discards your version.

### Not synced (task 10.3)

- [ ] On `/__kit` tap **Refuse pushes**, then save a note: the toast "Couldn't push to the repo."
      with Retry appears, and the status shows Not synced.
- [ ] Tap the status: the Not synced detail names the cause in one sentence ("The repository
      rejected the push."), lists the file not pushed yet, and offers **Retry now**.
- [ ] Reload the page: still Not synced, and nothing is sent until you tap Retry (the temp
      remote's `git log` does not move).
- [ ] On `/__kit` tap **Accept pushes**, then **Retry now** (or the toast's Retry): pushed, the
      dot returns.

### More (task 10.4)

- [ ] More shows Last pull, Last push, Branch head, Remote head, Not pushed, Queued, Last error
      and **Sync now**.
- [ ] With no deploy key the server reports it and More says "Writes disabled: no deploy key"
      (the kit always has writes on; see the component test).

### Blocked server (Q94)

- [ ] Only on a real server: leave a change in no commit in the server's clone and restart it.
      Notes still open and search works; a banner says "The server needs attention, so saving is
      paused. You can still read your notes."; saves are refused; `/healthz` answers 503.

## 4g. Batch 12: link to MOC

Same start as section 1. `npm run dev` now also seeds the invented maps of
`fixtures/moc-link/before/` and starts the API with `ROOT_NOTE_PATH=maps/sample_root.org`, so
**Sample Index** is the root note. Its maps: **Herb Garden (MOC)** (lists Mint runners and Thyme
drying, then a `** To sort` subheading), **Kitchen Map (MOC)** (CRLF line breaks, no `* Notes`
heading), **Seed Map (MOC)** (no final line break), **Pantry Staples (MOC)** (`:moc:top:`, under
the root) and **Spice Rack (MOC)** (`:moc:kitchen:`). Notes to link: **Basil cuttings**, **Chive
flowers** (CRLF), **Mint runners** (parent Herb Garden), **Soup stock** (`:cooking:`), **Seed
saving**, **Sample seed tin**, **Thyme drying** and a note with no title (`plain_jar.org`). Each
link is one `#pocket: UPDATE <note>.org, <moc>.org - …` commit in the temporary remote
(`git -C <temp root>/notes.git log --stat -1 main`), and each Undo is one more. Screenshots:
`docs/screenshots/batch12/`.

- [ ] **Link to MOC** (spec "No parent yet"): open **Basil cuttings**. Under the tags, **Link to
      MOC** opens a picker titled "Link to MOC" that lists only maps: Sample Index first, then
      the MOCs A–Z (question 157). Choose **Herb Garden (MOC)**: the toast "Linked to Herb
      Garden (MOC)" with **Undo**; the header reads "in Herb Garden (MOC)" and Herb Garden lists
      "Basil cuttings" after Thyme drying, before "To sort". In the clone, `basil_cuttings.org`
      has `#+parent: [[id:…][Herb Garden (MOC)]]` after `#+filetags:`; nothing else changed in
      either file (questions 150, 153).
- [ ] **Undo**: link **Seed saving** to **Seed Map (MOC)** and tap **Undo** within 4 seconds:
      "Link undone." and a second commit; `git -C <temp root>/notes.git diff HEAD~2 HEAD` is empty
      (question 159). Change one of the two files in the Emacs clone between the link and the Undo:
      "The note or its MOC changed since it was linked. Nothing was undone."
- [ ] **Change the parent** (spec "Change the parent"): open **Mint runners**. **Link to MOC**
      opens its parent (Herb Garden); **Choose a different MOC** → **Seed Map (MOC)**: its
      `#+parent:` line is replaced, Seed Map gets the entry (the file ends with a line break now)
      and Herb Garden is **not** edited (it still lists Mint runners).
- [ ] **Missing heading** (spec "Missing heading"): link **Chive flowers** to **Kitchen Map
      (MOC)**: Kitchen Map gets a blank line, `* Notes` and the entry at the end, in CRLF like the
      rest of the file (`git show` and look for `^M`, or `file`).
- [ ] **Under the root** (specs "Link a MOC under root", "MOC under root becomes top"): open
      **Spice Rack (MOC)**, **Link to MOC** → **Sample Index**: its filetags become
      `:moc:kitchen:top:` and the root lists it under `* Maps of Content`. Link **Soup stock** to
      Sample Index: listed under `* Other Higher-Order Notes`, its `:cooking:` tag kept.
- [ ] **Relink a top MOC** (spec "Relink top MOC under another MOC"): **Pantry Staples (MOC)** →
      **Herb Garden (MOC)**: `:moc:top:` becomes `:moc:nest:`.
- [ ] **Refusals**: open **Herb Garden (MOC)**, **Link to MOC** and pick Herb Garden itself: "A
      note can't be its own MOC". Pick the MOC a note is already linked to (Mint runners, **Choose a different MOC** → Herb
      Garden): "This note is already linked to “Herb Garden (MOC)”." and nothing is committed
      (question 155).
- [ ] **Missing entry repaired** (question 155, decided 2026-12-17): open **Sauce Shelf (MOC)**
      (its parent is already Sample Index, which does not list it), **Choose a different MOC** →
      **Sample Index**: the toast "Linked to Sample Index" with Undo; one
      `#pocket: UPDATE sample_root.org - …` commit that adds only the entry under
      `* Maps of Content`; Sauce Shelf is unchanged. **Undo** removes only that entry.
- [ ] **Add a note to this map** (spec "Add a note to a map"): open **Herb Garden (MOC)**; under
      "Notes" tap **Add a note to this map**: a picker of every note (notes opened recently first,
      type chips). Choose **Soup stock**: same commit and toast as Link to MOC. On a note that is
      not tagged `moc` the button is disabled with "Only notes tagged moc can list notes."
      (question 158).
- [ ] **Parent when creating** (spec "Create a person under a MOC"): **New** → **Person**, a
      title, **Choose a parent MOC** → Herb Garden: the field shows it with **Change** and
      **Remove**, the preview has the `#+parent:` line; **Create**: one
      `#pocket: CREATE <new>.org, herb_garden.org - …` commit (question 113) with the new file
      and Herb Garden's entry. From a missing `roam:` link there is no parent field (question 160).
- [ ] **Link to “X” from the picker** (question 76): in a note's editor, Insert link, type
      `Mint runners!`, **Create note “Mint runners!”**, **Note**, **Create**: the file name is
      taken, so the sheet offers **Link to “Mint runners”**; it inserts
      `[[id:…][Mint runners]]` at the cursor and stays in the editor. Nothing is created.
- [ ] **Offline and one at a time**: DevTools offline: **Link to MOC** with no parent, **Choose a
      different MOC** and **Add a note to this map** are disabled with "Linking notes needs a
      connection" (an existing parent still opens; question 161).
- [ ] **Unsaved draft**: in Edit change Basil cuttings without saving (go offline, type, Done),
      back online before the draft is sent: **Link to MOC** waits for the save (the link is never
      sent over a draft).
- [ ] **Emacs comparison** (task 12.3, human): open the linked files in your Emacs setup and
      compare with what your own link-to-MOC command writes for the same note and MOC (the
      byte rules are questions 150 to 154). Only you can tick this.

## 4h. Batch 11: offline cache and queue

Same start as section 1. `npm run dev` has **no service worker** (the worker is generated by
`vite build` only and registered only in a production build): the review kit tries the IndexedDB
caches and the queue, not the installed app. To try the worker, build and run the image (or
`npm run e2e`, which serves the built app). In the browser's developer tools, **Network →
Offline** switches the network off; **Application → IndexedDB → orp-offline** shows the device's
stores (`kv`, `notes`, `texts`, `queue`). Each queued entry becomes one `#pocket:` commit in the
temporary remote whose body has `Pocket-Queue-Id: <entry id>`
(`git -C <temp root>/notes.git log -3 --format=%B main`). Screenshots:
`docs/screenshots/batch11/`. Questions 163 to 183.

- [ ] **Airplane mode read** (spec "Airplane mode read"): open **Pat Sample** online, wait a
      moment (More → Offline → "Notes on this device" shows a count), switch the network off and
      reload. The note opens with "From cache · saved on this device …"; tap **compost**:
      **Compost basics** opens from the device too, never opened before. Find → text search
      "compost" finds it, marked "From cache" (question 177).
- [ ] **Not yet cached** (spec "Not yet cached"): offline, open `#/note/` followed by any made-up
      ID: "This note is not available offline." and why (question 176).
- [ ] **Queue a topic / under a topic** (specs "Queue a topic", "Queue under an existing
      topic"): offline on Today, the header says "Offline. Reading from cache; new journal text
      is queued." and "Editing needs a connection."; the pencils are disabled, Add and the pluses
      are not. Add a topic: it shows at the end of the day marked `queued`, and the status reads
      "1 queued". Tap the plus on **Frost** and add a line: it shows under Frost marked
      `queued · under Frost`; the status reads "2 queued" (spec "Offline with two queued items").
- [ ] **Flush** (specs "Day file created by Emacs meanwhile", "Under-topic target is gone"):
      while offline with entries queued, change the day in the Emacs clone (rename `* Frost` to
      `* Weather`) and push; switch the network on. The topic is added at the end, and the
      Frost line comes back as a new topic `* Frost` at the end with the line under it (never
      merged into Weather). Queue a topic for a day with no file while Emacs creates that day:
      it is appended after Emacs's text. Queue a topic, then a line under the day's last topic:
      the line goes under that topic, not into a second copy of it (question 169).
- [ ] **Crash after push** (spec "Crash after push"): covered by `npm run e2e` (the page is
      closed after the server confirmed); reopening adds nothing twice.
- [ ] **Push fails on flush** (spec "Push fails on flush"): put a failing `pre-receive` hook in
      the temporary bare remote, queue a topic offline, go online: the status shows Not synced,
      the entry stays queued with its reason, and the Not synced detail lists it under "Queued on
      this device, not added yet". Remove the hook and tap **Retry now**: it is added once
      (question 180).
- [ ] **Delete a queued item** (spec "Delete a queued item"): tap "2 queued" (or More → Queued
      → Show): the list shows each entry's day, where it goes, its text and capture time. Delete,
      then "Delete this text": the count goes down; back online, only the kept one is added
      (question 173).
- [ ] **Storage** (11.4): after the first queued text, More → Offline → Storage says whether the
      browser keeps the site's data (question 172).
- [ ] **Create note offline** (spec "Create note offline"): New offline: the template cards
      are disabled with "Creating notes needs a connection"; "Or add a topic to today's journal"
      stays enabled.
- [ ] **Add instead** (spec "Add instead"): offline, open a note and tap Edit: "Editing needs a
      connection" with **Add to today's journal instead**: Today opens with
      `[[id:<ID>][<title>]] ` in the field (question 175).
- [ ] **Conflict actions offline**: with a conflict open, go offline: Keep mine, Keep the other
      side and Merge by hand are disabled with "Resolving a conflict needs a connection. Both
      versions are kept." (question 178).
- [ ] **iPhone home-screen app** (spec "iOS home-screen app"; a hand check, not done by an
      agent): add the deployed app to the home screen, open it once online, then in airplane mode
      open it from the home screen: Today and notes read from the device. Add a topic; turn
      airplane mode off and bring the app back to the front (or reopen it): the topic is added
      and the status returns to Saved. Deploy a new version: "A new version of the app is ready."
      with Reload (question 164).

## 4i. Batch 13: wide layouts and polish

Same start as section 1. Nothing new to write: this batch is layout, accessibility and CI. The
screens are the ones you know; the captures of every screen at 390, 820 and 1280 px in Light and
Dark are in `docs/screenshots/batch13/` (harness captures; the table in its README says what each
shows), batch 11's offline screens included. The earlier batches' captures were regenerated too
(several 1280 px ones were out of date since batch 9's wider columns).

- [ ] **Screenshots**: page through `docs/screenshots/batch13/`. At 1280 px the content column is
      now 896 px (the note view with its rail 1152 px), as batch 9 intended: it was 784 / 1008 px
      because the page's root text size was the UI size, not 16 px (question 199).
- [ ] **Larger text on the iPhone** (human): Settings → Accessibility → Display & Text Size →
      Larger Text, drag to the largest non-accessibility size, then turn on Larger Accessibility
      Sizes and go up two steps (about 200%). Open the installed app: Today, a note, Find, Edit,
      New, More. Text grows; nothing is cut off or overlaps; the day stepper and the theme control
      wrap onto two rows (questions 190 to 192). Set it back afterwards.
- [ ] **Larger text on a desktop browser**: Chrome → Settings → Appearance → Font size → Very large
      (or Firefox's default font size 32). Text grows with it; at 1280 px the sidebar keeps its
      width and wraps its text. On a note at 1024 or 1280 px, the outline and Linked from go below
      the note instead of squeezing it, and Read and Edit stay readable (question 200).
- [ ] **Keyboard** (human, desktop): reload, press Tab: "Skip to content" appears first; Enter moves
      to the screen. Tab on: Today, Find, New note, More in the sidebar, then the screen. Every stop
      has the 2 px accent ring; a click draws none. On a note, Tab to **Link to MOC**, Enter: the
      picker opens; Escape closes it and focus is back on **Link to MOC**. In Edit, Ctrl+K opens the
      link picker; Escape closes it and the caret is back in the text (question 193).
- [ ] **VoiceOver** (human, iPhone or Mac): walk Today, a note, Find and More. Every control has a
      name; the editor's toolbar reads "H minus, heading level down" and "H plus, heading level up"
      (question 195); saving announces Saved once.
- [ ] **Reduced motion**: macOS System Settings → Accessibility → Display → Reduce motion (or iOS
      Settings → Accessibility → Motion → Reduce Motion): sheets appear in place with no slide or
      fade, and nothing animates (question 194).
- [ ] **The `e2e` check** (human, GitHub): the PR shows a green `e2e` check. Add `e2e` to the
      required status checks of the "main protection" ruleset (Settings → Rules → Rulesets), so the
      list is the eight in the ci-pipeline spec and the README (question 197).
- [ ] Optional: `npm run e2e` locally (`npx playwright install chromium` once): builds the app and
      runs the Playwright suite against a temporary git remote, about four minutes.
- [ ] Optional: the published image no longer carries the component story page:
      `docker build -t orp-local . && bash scripts/docker-smoke.sh orp-local` prints
      "image listing: no component story page in /app/public" (question 196). Remove the image after.

## 4z. Batch 14: deployment (reference compose file, image publication)

Nothing in the app's screens changed. The image now also serves the PWA at `/` (follow-up for
question D1). What to check (no real values in the repo; use your own copies):

- [ ] Read the README section **Deployment**: run steps, volume layout, read-only mode, restart
      policy, `/healthz`, tunnel and Access, interrupted sync (no manual abort since batch 10) and
      the 14.3 hand-off checklist.
- [ ] Read `deploy/compose.yaml` and `.env.example`: placeholders only (`example-tunnel`,
      `git@github.com:example/notes.git`), no `ports:`, `restart: unless-stopped`.
- [ ] After the merge: the **publish** workflow run on `main` is green and
      `ghcr.io/masonfox/org-roam-pocket` has the merge commit's SHA tag and `latest`. Make the
      package public once (question D3, decided: public).
- [ ] Optional, on any Docker host: `docker build -t orp-local .` then
      `bash scripts/docker-smoke.sh orp-local` prints `pwa: / serves the app page`. `npm run dev` is
      unchanged (Vite). Remove the image afterwards.
- [ ] Optional, on any Docker host: copy `deploy/compose.yaml` and `.env.example` (as `.env`)
      into an empty directory, `docker network create example-tunnel`, then
      `docker compose config` prints the resolved file. Remove the network afterwards.

## 5. Still placeholders (expected, not bugs)

- Adding to the journal offline, including "Add to today's journal instead" (batch 11).
- Emacs-style tag column alignment (tags are appended with one space).
- The offline queue and cached full text (batch 11).

## 6. What was NOT verified by an agent

The automated tests and screenshot harness use desktop Chromium with an emulated keyboard height.
These need your eyes and hands:

- How typing feels with the real iPhone keyboard (autocorrect, autocapitalise, the bar's spacing,
  scroll jumps).
- `visualViewport` behaviour on real iOS Safari: whether the bar stays glued to the keyboard while
  it opens, closes, and when the QuickType row appears.
- Reaching `--lan` from a real phone on your Wi-Fi (firewall prompts, the printed address).
- The iOS Simulator route on the Mac mini.
- macOS in general (agents ran on Windows and Linux CI), including SQLite FTS5 on a Mac.
- Note creation on a real iPhone: the title field and keyboard on the title step (the screenshots do
  not emulate the keyboard), and that the new note's editor opens with the keyboard up and the
  cursor in the body.
- That the four goldens match your Emacs capture templates (section 4d; only you can check).
- The link picker on a real iPhone: that the sheet stays on the keyboard as it opens and when the
  QuickType row appears, that tapping a row inserts without the keyboard closing and reopening, and
  the popover position with an iPad's hardware keyboard.
- Today on a real iPhone: that one tap on **Add to today** from launch opens the keyboard in the
  new-topic field (the harness counts the tap and the focus, not the keyboard).

## 7. Open product questions (batches 4 to 10)

Each is a question for you, with what the app did when it was asked and where to look. Mason
decided them on 2026-12-15: each question has its decision below it (_Now:_ is the behaviour
before that decision), and `openspec/changes/org-roam-pocket-mvp/review-decisions-4-7.md` has
the table, what was built and the tests. Later batches' questions were decided on 2026-12-16
(`review-decisions-8.md`) and 2026-12-17 (`review-decisions-9-12.md`). Still open: question 16
(a hand check on the Mac mini), question 67 (the template goldens against your Emacs capture
templates) and task 12.3's comparison with your Emacs link-to-MOC command.

### From batch 4 (read view)

1. **Header date format.** Is `created Nov 5, 2026` the format you want?
   _Now:_ `Mon D, YYYY`. _Look:_ any note header, e.g. Pat Sample.
   _Decided 2026-12-15:_ Keep: `created Nov 5, 2026` (`Mon D, YYYY`) stays.
2. **"linked from N" in the header.** Keep the wording, and keep the count in the header at all
   when the Linked from section shows it too?
   _Now:_ `· linked from 5` in the header and `Linked from · 5` as the section title.
   _Look:_ Pat Sample header and bottom of the note.
   _Decided 2026-12-15:_ Keep: the wording, and the count stays in the header as well as on the section.
3. **Duplicate MOC rows.** A map that lists the same note twice: show both rows or one?
   _Now:_ both rows are shown. _Look:_ Sample Garden (MOC), "Notes" rows.
   _Decided 2026-12-15:_ Change now: a note listed twice is shown once, at its first place (deduplicated by its ID); the file is not changed. Done in this PR.
4. **Hidden property drawers.** Should file properties such as `ROAM_REFS` be visible in Read?
   _Now:_ every property drawer is hidden in Read (visible in Edit). _Look:_ any note in Read vs
   Edit.
   _Decided 2026-12-15:_ Keep: every property drawer stays hidden in Read (visible in Edit).
5. **Comment lines.** Should `# …` comment lines show in Read?
   _Now:_ shown as muted text (org export would hide them). _Look:_ a note with a `# ` line in
   Edit, then Read.
   _Decided 2026-12-15:_ Change now: `# …` comment lines are hidden in Read, as org export hides them; Edit still shows them. Done in this PR (comment blocks, `#+begin_comment`, are unchanged).
6. **Meaning of Recent.** "Recently opened on this device" or "recently edited (git)"?
   _Now:_ opened on this device, then other notes in index order (no date). _Look:_ sidebar /
   Today Recent and Find's empty state.
   _Decided 2026-12-15:_ Keep: Recent means recently opened on this device.
7. **Empty MOC wording.** Is "This map has no notes yet." right?
   _Now:_ that sentence with a disabled add action. _Look:_ a MOC without a `* Notes` heading
   (story page `apps/web/stories.html` or by deleting the heading in Edit and switching to Read).
   _Decided 2026-12-15:_ Keep: "This map has no notes yet."

### From batch 5 (Find)

8. **Chip counts.** Should a chip's count follow the current query or always be the total?
   _Now:_ follows the query (totals when empty). _Look:_ Find, type `sample`.
   _Decided 2026-12-15:_ Keep: chip counts follow the query.
9. **Heading nodes in results.** Should headings with their own ID be listed as results?
   _Now:_ yes, beside file notes (as org-roam does); full text groups by file. _Look:_ Find titles.
   _Decided 2026-12-15:_ Keep: heading nodes with their own ID are listed beside file notes.
10. **Full-text chip counts.** Counts cover only loaded result groups; should the server count
    every match per type? _Now:_ loaded groups only. _Look:_ Full text with many results.
    _Decided 2026-12-15:_ Keep: full-text chip counts cover the loaded groups only.
11. **Prefix matching.** Only the last word of a full-text query matches as a prefix; others must
    match whole. Right? _Now:_ as described. _Look:_ Full text `compo` vs `compo heap`.
    _Decided 2026-12-15:_ Keep: only the last word matches as a prefix.
12. **Offline full text.** Until the cached full text (batch 11), Full text offline just says it
    needs a connection. Acceptable interim? _Look:_ Find → Full text, offline.
    _Decided 2026-12-15:_ Keep: acceptable until the cached full text (batch 11).
13. **Create from search** is a disabled stub until batch 8. _Look:_ Find `worm bin`.
    _Decided 2026-12-15:_ Later: wired to real note creation in batch 8.
14. **"Sort: name"** is a static label with no other sort. Want other sorts? _Look:_ Find → MOCs
    chip with an empty field.
    _Decided 2026-12-15:_ Keep: name sort only.
15. **Wording choices** in Find: type nouns in the A–Z header (people, maps, notes, books, journal
    entries), the offline and error sentences, relative dates (`Today`, `Yesterday`, weekday,
    date). _Look:_ Find, each chip with an empty field; offline.
    _Decided 2026-12-15:_ Keep: the Find wordings stay.
16. **macOS FTS5.** Full text on the Mac mini is inferred to work from Node's build; please confirm
    `roadmap` returns 2 notes there.
    _Still open:_ Mason runs Full text `roadmap` on the Mac mini and expects 2 notes.

### From batch 6 (editor and save flow)

17. **H+ / H− on a non-heading line.** Turn it into a heading one level below its section, or do
    nothing? _Now:_ turns it into a heading. _Look:_ Edit, cursor on body text, tap H+.
    _Decided 2026-12-15:_ Keep: H+ / H− turn a body line into a heading.
18. **New sibling heading position.** After the current heading's whole subtree (children stay
    with their parent), or directly below the heading's own body as the spec words it?
    _Now:_ after the subtree. _Look:_ Compost basics has no child headings, so add one first: in
    Edit, on the blank line after the Ratios table (before `* TODO Turn the pile`), type
    `** Child` and a body line below it. Put the cursor back on `* Ratios` and tap `*` (or
    `⌘/Ctrl-Enter`): the new level-one heading comes after the child's body line, just before
    `* TODO Turn the pile`.
    _Decided 2026-12-15:_ Keep: the new sibling goes after the whole subtree.
19. **List item button rules.** Empty line → `- `; list line → next item with the same indent and
    bullet; other text → prefixed with `- `. Right? _Look:_ Edit, `-` on each kind of line.
    _Decided 2026-12-15:_ Keep: the list item rules stay.
20. **TODO keywords.** Only `TODO`/`DONE` cycle; custom `#+TODO:` sequences are ignored. Enough?
    _Look:_ Edit, TODO button.
    _Decided 2026-12-15:_ Keep: only `TODO`/`DONE` cycle. Mason checked: his config.el defines no custom TODO keywords, so this matches his Emacs.
21. **Tags.** Appended with one space, no Emacs column alignment; in the preamble they go into
    `#+filetags:`. Right? _Look:_ Edit, `:#:` on a heading and in the preamble.
    _Decided 2026-12-15:_ Keep: one space, no column alignment; `#+filetags:` in the preamble.
22. **Heading-level IDs.** Only the file-level `:ID:` is locked; IDs inside heading drawers are
    editable. Lock those too? _Look:_ Edit a note with a heading `:ID:`.
    _Decided 2026-12-15:_ Change now (option B, Mason): heading-level `:ID:` values are locked with the same rules as the file-level ID (value, drawer validity, server text bypasses). One change that removes the heading line together with its whole drawer is allowed: the heading and its node go, and links to that ID are left dangling, as in Emacs (no warning). Select all and delete or paste removes heading sections and keeps only the file drawer. Done in this PR.
23. **Shortcuts.** `⌘/Ctrl-K`, `Alt-←/→`, `⌘/Ctrl-Enter`, `⌘/Ctrl-Alt-T`, `⌘/Ctrl-S`: keep or
    change? _Look:_ wide layout, toolbar tooltips.
    _Decided 2026-12-15:_ Keep: the shortcuts stay.
24. **Restored draft.** A draft restored after reload is sent only by an explicit save (**Save**,
    **Done**, the Read toggle or `⌘/Ctrl-S`) or by an edit (any change to the text, typed or
    made with the toolbar, starts autosave); leaving the note and going offline/online do not send
    it (spec: "offered for saving"). One exception: if this device cannot store the draft (storage
    full or refused), the app saves at once instead. A draft restored as **Not synced** (its save
    had not reached the remote, review fix C07) is also sent by leaving the note, as decided on
    2026-12-14, but still not by going offline/online. Should it save on its own?
    _Look:_ step 4 "Reload restore".
    _Decided 2026-12-15:_ Keep: a restored draft is sent only by an explicit save or an edit (Not synced drafts also by leaving).
25. **Upstream text merged silently.** When a change from elsewhere merges into the open editor it
    appears with no notice. Add a notice? _Look:_ step 4 "Change made elsewhere".
    _Decided 2026-12-15:_ Later: a notice "Updated with changes from elsewhere" when upstream text merges into the open editor, in batch 10.
26. **After a conflict** the editor is read-only for that note until the conflict view (batch 10).
    Acceptable? _Look:_ step 4 stale base, same line.
    _Decided 2026-12-15:_ Keep: read-only after a conflict until the conflict view (batch 10).
27. **Drafts in localStorage** (survives a reload; written synchronously before iOS suspends the
    page) rather than IndexedDB as design D7 names for the offline queue. OK?
    _Look:_ dev tools → Application → Local Storage → `orp-draft:<id>`.
    _Decided 2026-12-15:_ Keep: drafts stay in localStorage.
28. **Large notes on leave.** Leaving a note writes the draft, then starts a save. When the save
    request (the note text as JSON with its base revision and device name, counted in UTF-8 bytes,
    so accented letters and emoji count more than once) is over 60 KiB, it cannot use `keepalive`
    (the browser's 64 KiB limit) and is sent as an ordinary request, which the browser may cut off
    as the page goes away. If it is cut off, the text is not lost: the next time the note opens it
    comes back as a restored draft, which is saved only by an explicit save (**Save**, **Done**,
    the Read toggle or `⌘/Ctrl-S`) or by an edit (typing or a toolbar change, which starts
    autosave; question 41), not by leaving or going offline/online, unless this device cannot
    store the draft (storage full or refused), when the app saves at once instead. OK? _Look:_ not reachable with the fixtures; code in
    `apps/web/src/editor/useSaveFlow.ts` (`leave`, `KEEPALIVE_MAX_BYTES`).
    _Decided 2026-12-15:_ Keep: as described.
29. **Wording.** The conflict placeholder, "Unsaved changes from …", "This draft was started from a
    version the server no longer has.", the storage-full message, "ID locked", "Link picker
    arrives in batch 7". _Look:_ Edit and the steps above.
    _Decided 2026-12-15:_ Change now (with 59): one word for alias hints everywhere, `aka <alias>` (Find's wording). The wordings listed here stay ("Link picker arrives in batch 7" is gone since batch 7; the conflict placeholder is reworded in batch 10, see 46).
30. **Linked from while editing on a phone.** Hidden below 1024 px while editing. Show it?
    _Look:_ Edit at phone width vs wide.
    _Decided 2026-12-15:_ Keep: Linked from stays hidden below 1024 px while editing.
31. **Review mode limits.** Review mode blocks `POST /api/sync` (no pull UI until batch 10), and a
    hard-killed review leaves its temp folder behind. Acceptable for review? _Look:_ step 1.
    _Decided 2026-12-15:_ Keep: acceptable for review.
32. **No service worker over `--lan`.** Plain http on a LAN address cannot register the service
    worker, so offline behaviour on the iPhone is not representative. Acceptable for review?
    _Look:_ iPhone with `--lan`.
    _Decided 2026-12-15:_ Keep: acceptable for review.
33. **Bundle size.** CodeMirror is loaded only when Edit is first opened (separate chunk); the PR
    reports its size. Acceptable? _Look:_ the PR description.
    _Decided 2026-12-15:_ Keep: the lazy CodeMirror chunk is acceptable.
34. **Editing inside the file's property drawer.** Enter on a line inside the top `:PROPERTIES:`
    drawer is refused, as is a partial edit that would make a drawer line invalid (a blank or
    malformed line ends the drawer, so the file would lose its ID); a new property has to be typed
    or pasted in one go. Acceptable? _Look:_ Edit, cursor on `:ID:`'s neighbour lines, Enter.
    _Decided 2026-12-15:_ Keep: Enter inside the file drawer stays refused; a new property is typed or pasted in one go.
35. **Select all, then paste.** With the drawer at the top of the file, select all then paste
    keeps only the three locked lines and drops the pasted text (the editor drops a replacement
    that starts inside the protected lines). Should the paste go below the drawer instead?
    _Look:_ Edit, ⌘/Ctrl-A, paste.
    _Decided 2026-12-15:_ Change now: select all then paste puts the pasted text below the file's ID drawer (the locked lines stay) instead of dropping it. Done in this PR.
36. **An empty `:ID:`** locks nothing until a value is typed into it, then that line locks. OK?
    _Look:_ a note whose drawer has `:ID:` with no value (none in the review fixtures).
    _Decided 2026-12-15:_ Keep: an empty `:ID:` locks nothing until it has a value (heading IDs too, decision 22).
37. **`-` on a heading line** inserts `- ` on a new line below the heading (instead of turning
    the heading into a list item); a numbered item counts up (`1.` → `2.`) and a checkbox item
    gets a new `[ ] `. Right? _Look:_ Edit, `-` on a heading, a numbered line, a checkbox line.
    _Decided 2026-12-15:_ Keep: as described.
38. **H+ / H− on an indented line** replaces the indentation with the stars. OK?
    _Look:_ Edit, an indented body line, H+.
    _Decided 2026-12-15:_ Keep: the indentation is replaced by the stars.
39. **`#+filetags:` placement** when the note has no `#+title:`: after the file drawer, else at
    the top. OK? _Look:_ `:#:` in the preamble of a note without a title (none in the review
    fixtures).
    _Decided 2026-12-15:_ Keep: after the file drawer, else at the top.
40. **TODO on a bare `*`** gives `* TODO`; DONE is removed with one following space; a tag that
    is already on the heading is not added again. OK? _Look:_ Edit, TODO and `:#:`.
    _Decided 2026-12-15:_ Keep: as described.
41. **A restored draft nobody touched** is not saved by leaving or going offline/online either,
    only by an explicit save (**Save**, **Done**, the Read toggle or `⌘/Ctrl-S`) or by an edit
    (any change to the text, typed or made with the toolbar, starts autosave); until then it stays
    a draft. The exception: if this device cannot store the draft (storage full or refused), the
    app saves at once instead (see question 42). A draft restored as **Not synced** (step 4 "Not
    synced survives a reload") is the other exception: leaving sends it. OK? _Look:_ step 4
    "Reload restore", then Back.
    _Decided 2026-12-15:_ Keep: as described.
42. **New wording**: "No connection. Your text is kept on this device." (offline save) and "This
    device could not keep a draft copy. Saving now." (storage full), and "Loading editor…".
    _Look:_ Edit offline.
    _Decided 2026-12-15:_ Keep: the wordings stay.
43. **LAN address list** includes link-local (`169.254.x.y`) and virtual-adapter addresses. Filter
    them out? _Look:_ the `--lan` banner.
    _Decided 2026-12-15:_ Change now: the `--lan` banner leaves out link-local (169.254.x.y) and virtual-adapter addresses (Hyper-V / WSL / Docker / VirtualBox / VMware and similar); if nothing is left it lists them all (never none). Done in this PR.
44. **Inline toolbar on narrow desktop windows.** Without an on-screen keyboard the inline toolbar
    shows at every width (the decision record placed it at 1024 px and wider), so a narrow desktop
    window has the actions too. OK? _Look:_ a desktop browser narrower than 1024 px, Edit.
    _Decided 2026-12-15:_ Keep: the inline toolbar shows at every width without an on-screen keyboard.
45. **What counts as an overlap** (review fix C03). Two changes overlap when they touch a common
    line, the unit git merges by: two edits of one line are a conflict even when they change
    different words, and edits on neighbouring lines merge. (The server's own merge of a save on
    an old base is stricter: git also stops at changes on neighbouring lines.) Right?
    _Look:_ step 4 "Overlap while a save is under way".
    _Decided 2026-12-15:_ Keep: a common line is an overlap.
46. **The placeholder after an overlap found in the app** says "Your text is kept on this device
    and on the server". After C03 the server holds the save that was under way, but what was typed
    after it is kept on this device only. Reword it for that case? _Look:_ step 4 "Overlap while
    a save is under way".
    _Decided 2026-12-15:_ Later: reworded to "Your saved text is on the server. What you typed after it is kept on this device." in batch 10.
47. **Retrying after a failed save.** Leaving the note does not send again a save that has just
    failed (Done ending in Not synced, then Read) while nothing was typed since (review fix C18);
    going back online, **Done**, **Save** or typing still retry. OK? _Look:_ step 4 "Offline".
    _Decided 2026-12-15:_ Keep: as described.
48. **New wording**: "This change has not synced yet. Save sends it again." (a draft restored as
    Not synced). _Look:_ step 4 "Not synced survives a reload".
    _Decided 2026-12-15:_ Keep: the wording stays.

### From batch 7 (link picker)

49. **What "recently opened" counts.** It is the same device list as Find's Recent: every note
    opened in the app (Read; Edit opens through Read too), newest first, up to 8 kept. The note
    being edited is left out. Should only notes you edited count, or only notes opened in Read?
    _Look:_ step 4b "Recent and related".
    _Decided 2026-12-15:_ Keep: every note opened in the app counts (the edited note is left out).
50. **Parent MOC.** Taken from the note's own `#+parent` link (the line Emacs' link-to-MOC
    command writes, and batch 12 will write), resolved by ID. A MOC that lists the note but is not
    its `#+parent` is not counted as its parent. Right? _Look:_ Compost basics, step 4b.
    _Decided 2026-12-15:_ Keep: the parent MOC is the note's own `#+parent`.
51. **Order inside "Recent and related".** Now: recently opened (newest first), then the parent
    MOC, then notes the text already links to (in text order, read from the editor text as it is
    now, so links just typed count), then yesterday's journal day; each note once, at its first
    place; capped at 12, so many recent notes can push the others out. Different order or a
    reserved place for the parent MOC and yesterday? _Look:_ step 4b.
    _Decided 2026-12-15:_ Change now: the parent MOC and yesterday's journal day always have their places when they exist; recent then linked notes fill the rest, up to 12. Order: parent MOC, recently opened (newest first), linked (text order), yesterday. Done in this PR.
52. **Yesterday's journal day** is shown only when that day's file exists (it is not created).
    Should the row offer to create it, or show the most recent journal day instead? _Look:_ step
    4b on any day other than 11 or 13 December 2026.
    _Decided 2026-12-15:_ Keep: yesterday's day is shown only when its file exists.
53. **Journal chip and date text.** The Journal chip searches journal titles
    (`December, 10 2026 (Thu)`), so `2026-12-10` or `10 dec` does not find a day (`December, 10`
    does). Should date text like `2026-12-10`, `dec 10` or `yesterday` match journal days?
    _Look:_ Journal chip, type `2026-12`.
    _Decided 2026-12-15:_ Change now: journal days also match date text: an ISO date `YYYY-MM-DD` or a prefix of one with the full year (`2026-12`), `today` and `yesterday` (device-local days), under All and the Journal chip, in the picker and in Find (one shared title search). `dec 10` is not matched. Done in this PR.
54. **A selection when inserting.** With text selected, the link goes after the selection and the
    selected text is kept (nothing you wrote is removed). Emacs' `org-roam-node-insert` instead
    replaces the selection and uses it as the description. Copy Emacs? _Look:_ select a word, ⌘K,
    pick.
    _Decided 2026-12-15:_ Change now: as Emacs' `org-roam-node-insert`: with text selected, the picker's search starts from the selected text (Emacs passes the region as the initial input), the selection is replaced by the link and the selected text is its description (read as `org-link-display-format` reads it: a link inside it becomes its description; line breaks become spaces). The ID lock still applies. Done in this PR.
55. **Cursor in the locked ID line.** Inserting there does nothing and the picker closes silently.
    Say why ("Links can't go in the ID line"), or insert on the next free line? _Look:_ step 4b
    "ID line".
    _Decided 2026-12-15:_ Change now: the toast "Links can't go in the ID line" (the existing toast) instead of closing silently. Done in this PR.
56. **Create row placement.** "Create note “…”" shows only when nothing matches under the current
    chip (with a hint when other types match). Offer it below the results too (a new note whose
    title is close to an existing one)? _Look:_ step 4b "No match", then type `Compost`.
    _Decided 2026-12-15:_ Change now: "Create note “…”" is also offered below the results, unless a result's title equals the query (case ignored). Still the batch 8 stub; offline rule unchanged. Done in this PR.
57. **The note itself and heading nodes.** Typed searches include the note being edited and
    headings that have their own ID (shown with "in <note>"); "Recent and related" leaves the note
    itself out. OK? _Look:_ search `compost` in Compost basics.
    _Decided 2026-12-15:_ Change now: typed results (and a chip's A–Z list) leave out the note being edited; heading nodes stay, its own headings included. Done in this PR.
58. **Popover vs sheet breakpoint.** The dialog/popover is used from 768 px wide (iPad portrait
    included), the bottom sheet below. The note-editor spec names 1024 px for the desktop layout.
    Right breakpoint? _Look:_ resize a desktop window across 768 px with the picker open.
    _Decided 2026-12-15:_ Keep: the popover from 768 px, the bottom sheet below.
59. **Wording**: "Insert link" (title), "Recent and related", "Search titles and aliases", "No
    titles or aliases match “…”", "Nothing recent or related yet. Type to search titles and
    aliases.", "Creating notes from the link picker arrives in batch 8.", "Could not create the
    note. Nothing was inserted.", `alias: <alias>` (Find says `aka <alias>`). _Look:_ step 4b.
    _Decided 2026-12-15:_ Change now: the alias hint reads `aka <alias>`, as in Find; the other wordings stay. Done in this PR.
60. **Brackets in titles.** A title ending in `]` or containing `]]` is written the way Emacs'
    `org-link-make-string` writes it (an invisible zero-width space after the `]`), so the link
    stays valid. OK to match Emacs here? _Look:_ unit tests in `apps/web/src/editor/link-insert.test.ts`.
    _Decided 2026-12-15:_ Keep: match Emacs.
61. **A chip with an empty search.** Tapping People, MOCs, Notes, Books or Journal before typing
    lists **every** note of that type A–Z (in pages of 50, as Find does), not the "Recent and
    related" rows narrowed to that type (which would be at most 12). Which do you want? _Look:_
    step 4b "Chips", MOCs with an empty search.
    _Decided 2026-12-15:_ Keep: a chip with an empty search lists every note of that type A–Z.
62. **Note list failed to load, in the picker.** It now says Find's sentences, "Could not load the
    note list." and "Check the connection and try again.", with a **Retry** button (focus stays in
    the search field). Same wording for the picker, or something about linking? _Look:_ hard to
    reach by hand (the note itself loads from the same server); see the test "a failed index shows
    the failure and Retry in the picker" in `apps/web/src/editor/EditorScreen.test.tsx`.
    _Decided 2026-12-15:_ Keep: Find's sentences with Retry.
63. **Line breaks in an alias or title.** A quoted alias such as `"Garden\n* New heading"`
    decodes to several lines. A link must stay on one line (a line starting `*` would become a
    heading), so each run of line breaks becomes one space: the description is
    `Garden * New heading`, not the alias exactly as written. OK, or something else (drop the
    rest after the first line, or refuse the pick)? _Look:_ the test "a quoted alias with escaped
    newlines is written on one line" in `apps/web/src/editor/link-insert.test.ts`.
    _Decided 2026-12-15:_ Keep: each run of line breaks becomes one space.
64. **Very short windows.** In a very short window the popover is small and scrolls: it stays at
    the cursor (as the spec says) on the side with more room, e.g. about 170 px tall at 1280 x 400
    with the cursor mid-window, with the field, chips and rows scrolling inside it. The alternative
    is the centred dialog whenever the room at the cursor is short. Which? _Look:_ step 4b "Open on
    a wide screen", with the browser window made short.
    _Decided 2026-12-15:_ Keep: the popover stays at the cursor and scrolls.

### From batch 8 (note creation)

Mason decided them on 2026-12-16 ("Agreed, go with your recommendations"): each question has its decision below it, and `openspec/changes/org-roam-pocket-mvp/review-decisions-8.md` has the table, what was built and the tests. Question 67 is still open; question 68 was decided on 2026-12-17.

65. **Clock and zone for `#+created`.** The device's local wall clock at the moment you tap
    Create, sent by the app; the server does not convert. OK? _Look:_ the preview in 4d.
    _Decided 2026-12-16:_ Keep: the device clock at the tap, not converted.
66. **Title rule.** Trimmed only. Refused: empty, a line break, a tab or other control character, no
    letter or digit (`🌱`, `???`), over 200 characters, or a file name over 255 bytes. Everything
    else kept as typed. OK? _Look:_ 4d "Titles that cannot be created".
    _Decided 2026-12-16:_ Keep: trimmed only, with the refusals listed.
67. **Bytes the spec does not pin.** One blank line between the header and the body; `#+source:`
    with no trailing space; `* Notes` with one final newline; Note, Literature and Person end with
    the blank line after the header and no body. Same as your capture templates? _Look:_ the four
    goldens in 4d.
    _Decided 2026-12-16:_ **Open**: Mason compares the four goldens with his Emacs capture templates byte for byte.
68. **Folder for Note:** `permanent/`. OK? (proposal question 1.)
    _Decided (Mason, 2026-12-17):_ `permanent/` confirmed.
69. **Journal shortcut** is a disabled stub until batch 9. OK?
    _Decided 2026-12-16:_ Keep (moot: batch 9 wired the journal shortcut).
70. **Back after create.** From New, Back goes to the cards (the title step is replaced); from a
    missing link, Back goes to the source note; from the picker you stay in the editor. OK?
    _Decided 2026-12-16:_ Keep.
71. **MOC suffix.** Recognised only when typed exactly as ` (MOC)` at the end; `x (moc)` becomes
    `x (moc) (MOC)` (file `maps/x_moc.org`). Spaces before a recognised suffix go. OK?
    _Decided 2026-12-16:_ Keep.
72. **Only the tapped roam link is rewritten**, to `[[id:<new>][<description or path>]]`. Emacs'
    `org-roam-link-replace-all` would rewrite every roam link to that title on save. Tapped only,
    or all of them?
    _Decided 2026-12-16:_ Keep: only the tapped link is rewritten.
73. **All or nothing.** The rewrite is in the create commit; if the source changed elsewhere in the
    same place, or the link cannot be told apart, nothing is created, also when the change arrives
    while the app is pushing (the create runs again). Or create the note anyway and leave the link?
    _Decided 2026-12-16:_ Keep: all or nothing.
74. **Remote unreachable:** nothing is created (a save would commit locally). OK?
    _Decided 2026-12-16:_ Keep.
75. **Duplicate check ignores case.** OK?
    _Decided 2026-12-16:_ Keep.
76. **Duplicate from the picker:** "Open “X”" opens the existing note rather than linking it. Link
    it instead?
    _Decided 2026-12-16:_ **Later, batch 12**: the picker offers "Link to “X”", which inserts `[[id:<id>][X]]` for the existing note and stays in the editor.
    _Built (batch 12):_ the sheet opened from the link picker offers "Link to “X”": it inserts
    `[[id:<id>][X]]` at the cursor and stays in the editor (Find and the New tab still offer
    "Open “X”"). _Look:_ 4g.
77. **Wording:** the duplicate sentence, the title-problem sentences, "Could not reach the notes
    repository. Nothing was created.", "The note with this link changed elsewhere. Nothing was
    created. Open it again and retry.", "This note is still saving. Try again in a moment.". OK?
    _Decided 2026-12-16:_ Keep.
78. **Parent MOC on create** waits for task 12.3. OK?
    _Decided 2026-12-16:_ Keep. _Now (batch 12):_ the title step has an optional "Parent MOC"
    (question 160).
79. **Commit message** for a missing-link create: `#pocket: UPDATE <new>.org, <source>.org - <time>`
    (one commit). Or a `CREATE` verb?
    _Decided 2026-12-16:_ Keep: `UPDATE`, one commit.
80. **Preview ID** shows `(new ID on create)`. OK?
    _Decided 2026-12-16:_ Keep.
81. **Cards disabled offline** as well as Create. OK?
    _Decided 2026-12-16:_ Keep.
82. **A roam link whose text also appears outside a link in the same paragraph** (for example in
    `~code~`) is refused rather than guessed. OK?
    _Decided 2026-12-16:_ Keep.
83. **Writes disabled** (no deploy key): the create buttons look enabled and a tap is refused with
    the server's message, as saves are. Disable them up front instead?
    _Decided 2026-12-16:_ Keep.
84. **Card names and order.** The New tab shows **Note**, **Literature**, **Map of content**,
    **Person**, in that order; the spec lists "Note (permanent), Person, MOC and Literature". The
    labels and order come from the `TEMPLATES` table in `packages/org/src/templates.ts` (its
    `label` fields and row order); the missing-link sheet says "Create as Note (permanent)". Keep,
    or use the spec's names and order? _Look:_ 4d "New tab".
    _Decided 2026-12-16:_ Keep: Note, Literature, Map of content, Person.
85. **Opening a note keeps Not synced / Conflict.** An editor with nothing of its own pending no
    longer shows Saved on opening while an unpushed commit or a conflict exists; the status stays
    until a save or sync changes it. OK? _Look:_ the test "Not synced from an earlier save stays
    when another note opens in Edit" in `apps/web/src/editor/EditorScreen.test.tsx`.
    _Decided 2026-12-16:_ Keep.
86. **Conflicts found by a create's pull** (for earlier unpushed saves) turn the status to
    Conflict after the create, also when the create itself was refused. OK?
    _Decided 2026-12-16:_ Keep.
87. **Under heavy contention a create fails rather than queues.** A create is never left
    unpushed: if the notes repository keeps changing through the first push and three retries,
    nothing is created and the app says "The notes repository kept changing while creating.
    Nothing was created. Try again." (a save would instead commit on the device and show Not
    synced). OK, or should a create wait and retry like a save? _Look:_ tests "every push
    rejected: a create is never left unpushed (review H)" in `apps/api/test/create-api.test.ts`.
    _Decided 2026-12-16:_ Keep.
    _Decided (Mason, 2026-12-17):_ Keep, confirmed with question 156: a create that cannot be pushed fails and nothing is created; it is never queued.
88. **Status after creating.** The spec says the status shows Saving then Saved. If Conflict, Not
    synced or a queued count was showing before (or the editor was saving), that comes back after
    the create's Saving instead of Saved, since it is still true, and the new note's editor does
    not cover it either (also a queued count or another note's save still running). OK? _Look:_
    `apps/web/test/create-status.test.tsx`.
    _Decided 2026-12-16:_ Keep.
89. **A create the app cannot confirm.** The app says "Nothing was created" only when it is
    sure: the create failed before sending, or the notes repository refused it. For any other push
    failure (it timed out, the connection dropped, git failed, a wrong push address or key) the
    server checks the notes repository: when it has the note, the create counts as done.
    Otherwise (or when even that check fails) the app says "Could not confirm whether the note was
    created. If it was, it appears after the next sync." and does not keep the note on the device;
    the same sentence shows for an answer the app cannot read. Is that wording right, and is it OK
    that a misconfigured push shows this rather than "Nothing was created"? _Look:_ the table in
    "Review round 4 fixes" in `openspec/changes/org-roam-pocket-mvp/batch8-decision.md` and the
    tests "(review P)" and "(review U)" in `apps/api/test/create-api.test.ts`.
    _Decided 2026-12-16:_ Keep.
90. **One create at a time.** While a note is being created (also from a sheet you already
    closed), any other create is refused with "Another note is still being created. Nothing was
    sent. Try again when it is done."; the buttons stay enabled. OK, or disable them instead?
    _Decided 2026-12-16:_ Keep.
91. **A file name the repository ignores** (in `.gitignore`) is refused: "The notes repository
    ignores this file name (path). Nothing was created." OK?
    _Decided 2026-12-16:_ Keep.
92. **A note created just before the server restarts.** The note is created. If the server's
    copy of the notes cannot take the new commit straight away (rare: a local file lock), the
    server answers that the note was created and then restarts itself, which pulls the note in.
    Meanwhile, opening the new note shows "The note was created. The app is reconnecting to the
    server." with "Try again in a moment." and Retry; anything else sent during the restart is
    refused with "The server is restarting. Try again in a moment." (a create adds "Nothing was
    created"). Is that wording right? _Look:_ "Review round 7 fixes" in
    `openspec/changes/org-roam-pocket-mvp/batch8-decision.md` and the tests "(review round 7)"
    in `apps/web/test/create-flow.test.tsx`. In `npm run dev` the API restarts in place.
    Since round 8 that restart first re-checks that the temporary clone still points only at the
    temporary remote; if it does not, the API stays down (stop and start `npm run dev` again). Also
    since round 8: the server serves only notes committed in its clone (a `.org` file dropped
    into the server's clone by hand, or one its ignore rules exclude, is not shown or found); after
    a restart whose pull fails, `/healthz` answers 503 until a pull succeeds; and while the
    server's clone needs attention, a save or create shows "The notes checkout on the server has
    changes that are in no commit. Nothing was saved or created." (not "not found"). _Look:_
    "Review round 8 fixes" in the same decision record.
    _Decided 2026-12-16:_ **Changed in batch 10**: opening the new note shows "Note created. Reconnecting to the server…" with Retry (no detail line); any other read shows "The server is restarting. Try again in a moment." (a create adds "Nothing was created.").
93. **An interrupted sync needs a manual abort on the NAS.** If the server is stopped while it
    is putting saves it could not push yet on top of the notes repository (rare: a reboot, power
    loss or a container stop at that moment), it never undoes that itself. It keeps its copy of
    the notes as it is, refuses saves and creates with "A git operation in the notes checkout on
    the server was interrupted. Nothing was saved or created. Someone must finish or abort it by
    hand in the server's clone.", and `/healthz` answers 503. You fix it on the NAS with
    `docker exec <container> git -C /data/notes rebase --abort` and then
    `docker restart <container>`; the restarted server sends those saves again. Is a manual step
    acceptable here? _Look:_ open item 29 and "Review round 9 fixes" in
    `openspec/changes/org-roam-pocket-mvp/batch8-decision.md`.
    _Decided 2026-12-16:_ **Changed in batch 10**: the sync rebuilds unpushed saves beside the branch (merge-tree and commit-tree) and moves the branch only when done, so a kill never leaves a rebase; there is no manual abort (open item 29 closed). A git operation the server did not start still blocks.
94. **Blocked server.** While the server's notes checkout needs a person (changes in no commit, or
    a git operation it did not start), should notes still be readable? _Before:_ nothing was
    served (no index). _Look:_ the banner screenshots in `docs/screenshots/batch10/`.
    _Decided 2026-12-16:_ **Changed in batch 10**: notes are served read-only from HEAD (index,
    search, note reads); saves, creates, journal writes and resolutions stay refused with the
    blocked message; a banner says "The server needs attention, so saving is paused. You can still
    read your notes."; `/healthz` stays 503.

### From batch 9 (journal and Today)

Decided by Mason: some on 2026-12-16, the rest on 2026-12-17 (`review-decisions-9-12.md`), each
under its question. Each matches an open item in `batch9-decision.md`. Question 94 (the blocked
server) is with batch 8 above.

95. **Appending keeps every byte.** A new topic goes right after the file's last byte: trailing
    blank lines stay and no blank line is added before it (Emacs `org-capture` with
    `:empty-lines 0` would drop them); a file with no final line break gets one first. OK?
    _Look:_ the goldens `fixtures/journal/before/` vs `fixtures/journal/notes/` (2026-11-21,
    2026-11-22).
    _Decided (Mason, 2026-12-17):_ accepted as built.
96. **Where "Add under" puts the text.** _Decided 2026-12-16:_ a subtopic (`** ` under a `* `
    topic; first line the heading, the rest its body) at the end of the topic's subtree, after its
    last descendant (2026-11-23 golden, "Frost" in 4e).
97. **Line breaks** follow the file's first line break: CRLF if that is CRLF, else LF. OK?
    _Decided (Mason, 2026-12-17):_ accepted as built.
98. **Lines that would change the outline** (`* ` at the start, or `#+` after spaces) are
    refused, not escaped. OK, or escape them (for example with a leading comma)?
    _Decided (Mason, 2026-12-17):_ accepted as built.
99. **Typed text cleanup.** The topic is trimmed and must be one line with no control
    characters; the text's line breaks are normalised and blank lines at both ends dropped. OK?
    _Decided (Mason, 2026-12-17):_ accepted as built.
100.  **Topic changed elsewhere.** Adding under a topic whose heading changed (or moved past
      another one with the same name) since the day was loaded is refused, the text kept. Edits
      elsewhere in the day are merged. Overlapping edits are never joined. OK?
      _Decided (Mason, 2026-12-17):_ accepted as built.
101.  **A new topic always lands on the latest day**, even when Emacs changed the day since you
      loaded it (a topic only appends). OK?
      _Decided (Mason, 2026-12-17):_ accepted as built.
102.  **Midnight.** A form keeps the day it was opened for: text typed at 23:50 and sent at
      00:10 goes to the earlier day (the spec's offline scenario, applied to online sends too).
      Today turns over at local midnight when no form is open. OK?
      _Decided (Mason, 2026-12-17):_ accepted as built.
103.  **Past and future days** can be added to like today. OK, or today only?
      _Decided (Mason, 2026-12-17):_ accepted as built.
104.  **Empty-day wording.** "Nothing written today yet" for today, "Nothing written on this day
      yet" for other days, with "The first line creates journal/<date>.org …" below. OK?
      _Decided (Mason, 2026-12-17):_ accepted as built.
105.  **Day stepping replaces history**: Back leaves Today rather than walking the days. OK?
      _Decided (Mason, 2026-12-17):_ accepted as built.
106.  **Offline** until batch 11: adding and editing in place are disabled with "Adding to or
      editing the journal needs a connection". The note view's offline sentence now reads "Adding to today's journal needs a
      connection too, until offline capture arrives." OK?
      _Decided (Mason, 2026-12-17):_ accepted as built.
107.  **Journal days in the picker** are always described by their title, even when an alias
      matched the query. OK?
      _Decided (Mason, 2026-12-17):_ accepted as built.
108.  **A day whose file has a UUID ID** keeps it (never rewritten). _Decided 2026-12-16:_ a link
      to a journal day always uses the date ID (`[[id:YYYY-MM-DD][<journal title>]]`), also while
      the file still has a UUID ID; such a link shows as missing until Emacs's hook repairs that
      file's ID. Reading, opening and resolving a day are unchanged.
109.  **New tab shortcut**: it opens Today with the field focused after the navigation; iOS may
      not open the keyboard then (one more tap). OK?
      _Decided (Mason, 2026-12-17):_ accepted as built.
110.  **Recently edited** stays on Today below the day. Keep?
      _Decided (Mason, 2026-12-17):_ accepted as built.
111.  **Missing links inside Today's read view** open the day as a note, where the missing-link
      sheet works, rather than opening the sheet on Today. OK?
      _Decided (Mason, 2026-12-17):_ accepted as built.
112.  **Wording**: "This topic changed elsewhere since the day was loaded. Nothing was added; your
      text is kept.", "Could not reach the notes repository. Nothing was added.", "The notes
      repository kept changing while adding. Nothing was added. Try again.", "Could not confirm
      whether the text was added. If it was, it appears after the next sync.", "Another note is
      still being created or added. Nothing was sent. Try again when it is done." OK?
      _Decided (Mason, 2026-12-17):_ accepted as built.
113.  **Commit message** `#pocket: UPDATE <date>.org - <time>`, also when the add creates the
      day. Or a `CREATE` verb for a new day?
      _Decided (Mason, 2026-12-17):_ **Changed**: a commit that creates a file uses `CREATE` (`#pocket: CREATE <file name[, file name]> - <time>`): a new day (its first topic), a create from the New tab or from a missing link, a create under a parent MOC, and Restore mine of a deleted note. Edits keep `UPDATE`. See `review-decisions-9-12.md`.
114.  **Typed lines join into one paragraph.** _Decided 2026-12-16:_ settled by question 96 ("Add
      under" writes a subtopic, so added text no longer continues the paragraph above). Typed lines
      are still written as typed.
115.  **Structure typed into a section is saved as typed.** A line like `* New topic` typed into
      a section's field becomes a heading of its own when saved; nothing is refused or rewritten.
      OK, or refuse with a message, or demote such lines?
      _Decided (Mason, 2026-12-17):_ accepted as built.
116.  **A draft that is not one section's.** A device draft of the day that changes two sections
      (or is in conflict) is never opened in a field: Today shows a notice pointing to the note
      view, and the pencils and pluses wait until it is saved or discarded there. A section field
      commits only on **Save** (no idle save; leaving keeps its draft on the device, unsent; Cancel
      discards it). A Save that could not be sent, or a conflict once closed, keeps the draft:
      Today says "“<heading>” has unsaved changes on this device…" (or the conflict notice), the
      pencils and pluses of that day wait, and the field reopens with the draft on the next load
      (a conflict goes to the note view). OK?
      _Decided (Mason, 2026-12-17):_ accepted as built.
117.  **The compact day stepper and pinned "Add to today…" composer.** _Decided 2026-12-16:_
      built (the day header and composer decision).
118.  **"Add under <heading>".** _Decided 2026-12-16:_ a plus on every heading named "Add under
      <heading>" (no quotes) replaces the per-topic text button; its composer is named and
      placeholdered "New subtopic under <heading>".
119.  **Shift+Enter on a phone.** _Decided 2026-12-16:_ on touch (a coarse pointer or an
      on-screen keyboard, as the editor decides) Return in either composer is a new line and the
      Add button sends; the hint says "The first line is the heading; Return starts its text. Tap
      Add to add." With a hardware keyboard nothing changes: Enter adds, Shift+Enter is a new
      line. The first line is the heading, further lines its body.
120.  **One at a time.** A subtopic composer holding text makes the other pluses and the pencils
      wait; an empty one closes when another opens. An open section always makes the pluses and
      the "Add to today…" composer wait (even with no change in it). The "Add to today…" composer
      itself is independent of a subtopic composer (both may hold text). OK?
      _Decided (Mason, 2026-12-17):_ accepted as built.
121.  **Which day the composer writes to.** The day is captured when the composer first holds
      text (the day shown, or today at that moment) and kept, with its text, until it is sent or
      emptied, also when you step to another day and back (Today and dated days alike); a note
      "Adds to <day>." then says where it goes. A subtopic composer keeps its day and heading the
      same way. At midnight the live Today stays on the day it shows while a composer or a section
      field holds text ("Adds to <day>."), and moves on once nothing is held. OK?
      _Decided (Mason, 2026-12-17):_ accepted as built.
122.  **"Open as note" on phones** is an icon (named "Open as note") so the row fits on one line at
      390 px; the words show from 640 px. OK?
      _Decided (Mason, 2026-12-17):_ accepted as built.

### From batch 10 (sync status, conflict view, error states)

Decided by Mason on 2026-12-17 (`review-decisions-9-12.md`), each under its question. Each
matches an open item in `batch10-decision.md`. Batch 12 uses 150 and up.

123. **Status priority.** One status from everything pending: Conflict, then Saving, then Not
     synced, then N queued, then Saved. Saving shows over Not synced while a write is out. OK?
     _Decided (Mason, 2026-12-17):_ accepted as built.
124. **A pull never pushes.** The periodic pull (open, foreground, 60 s) only fetches and merges;
     unpushed saves wait for Retry, Sync now or the next save (rule 7). Startup still pushes
     (spec "Container restart"). OK?
     _Decided (Mason, 2026-12-17):_ accepted as built.
125. **Keep the other side and reloads.** The choice commits nothing. For the 4-second Undo
     toast your text is set aside in its own slot in this device's storage (not the note's draft
     slot, so typing in the note meanwhile cannot replace it), and the server's
     conflict record keeps its copy too. A reload during those 4 seconds shows the conflict again
     (a server conflict and one found only on this device alike); nothing is lost. When the toast
     ends the set-aside text is deleted, only if it is still exactly the one the view showed, and the
     server record is discarded (a write: refused while blocked or with writes disabled, and then
     the conflict shows again). OK?
     _Decided (Mason, 2026-12-17):_ accepted as built.
126. **Resolutions are all or nothing.** Keep mine and Merge by hand use their own route and never
     leave a commit unpushed: with no connection, "Nothing was saved; both versions are kept."
     (not Not synced). OK?
     _Decided (Mason, 2026-12-17):_ Keep, the same rule as question 156: a resolution that cannot be pushed commits nothing, and you can try again.
127. **Overtaken resolutions.** If the note changed again since the conflict view loaded, even in
     another part of the file, the choice becomes a new conflict rather than a merge. OK?
     _Decided (Mason, 2026-12-17):_ accepted as built.
128. **The app's own tag.** A conflict with another device of this app (`#pocket:`) is labelled
     "Pocket". OK?
     _Decided (Mason, 2026-12-17):_ accepted as built.
129. **Pushed time.** 24-hour, "pushed 9:41"; on another day "pushed Dec 14, 9:41". OK?
     _Decided (Mason, 2026-12-17):_ accepted as built.
130. **Merge by hand at the end of a file.** A side whose last line has no line break gets one
     before the next marker line; deleting only the markers keeps it. OK?
     _Decided (Mason, 2026-12-17):_ accepted as built.
131. **What counts as a marker line.** Exactly seven `<`, `=` or `>` at the start of a line, then
     a space, tab or the line end. A note that really has such a line cannot be merged by hand
     (Keep mine still works). OK?
     _Decided (Mason, 2026-12-17):_ accepted as built.
132. **Changed section context.** Two shared lines before and after each changed place. OK?
     _Decided (Mason, 2026-12-17):_ accepted as built.
133. **Where the status shows.** Only the shell's indicator (header on phones, sidebar on wide
     screens), which every screen that writes has; no second indicator inside screens. OK?
     _Decided (Mason, 2026-12-17):_ accepted as built.
134. **When the error toast shows.** After a save the server committed but could not push, and
     after Sync now or Retry leaves saves unpushed. A save that never reached the server shows
     Not synced without a toast. OK?
     _Decided (Mason, 2026-12-17):_ accepted as built.
135. **Retry in the toast** closes it at once; failing again shows a new toast. OK?
     _Decided (Mason, 2026-12-17):_ accepted as built.
136. **Saves kept only on this device** (they never reached the server) are listed on Not synced
     with Open; the app does not resend them by itself. OK?
     _Decided (Mason, 2026-12-17):_ accepted as built.
137. **The Not synced sentence.** In order: the blocked message, "Writes disabled: …", the
     server's last push error, "The last push did not complete. Your changes are kept.", or, when
     the server cannot be reached, "This device could not reach the server. Your changes are kept
     here." OK?
     _Decided (Mason, 2026-12-17):_ accepted as built.
138. **The last error stays** through pulls while saves are unpushed; it clears when a push
     succeeds. OK?
     _Decided (Mason, 2026-12-17):_ accepted as built.
139. **More's rows.** A Remote head row was added; Queued shows 0 until batch 11; times use the
     device's date and time format. OK?
     _Decided (Mason, 2026-12-17):_ accepted as built.
140. **Writes disabled** shows the server's own sentence, "Writes disabled: <reason>". OK?
     _Decided (Mason, 2026-12-17):_ accepted as built.
141. **The blocked banner** shows on every screen, and the status shows Not synced while blocked.
     OK?
     _Decided (Mason, 2026-12-17):_ accepted as built.
142. **An open note follows a pull** in Read mode (refetched once when the branch head moves);
     Edit mode is left to the save flow. OK?
     _Decided (Mason, 2026-12-17):_ accepted as built.
143. **Where Undo's bytes live.** In the device draft itself, set aside in its own storage slot
     keyed by the conflict during the toast (not a copy held in memory); Undo puts it back when
     the note has no newer draft, and otherwise keeps both: the newer typing stays, and your
     version is offered through its conflict. For a server conflict the record's `mine` also keeps the bytes until the toast ends.
     OK?
     _Decided (Mason, 2026-12-17):_ accepted as built.
144. **The kit's `/__kit` page** is reachable over `--lan` like the app; it acts on the temporary
     remote only. OK?
     _Decided (Mason, 2026-12-17):_ accepted as built.
145. **The editor after a conflict** stays read-only with "Open the conflict"; it does not open the
     conflict view by itself. OK?
     _Decided (Mason, 2026-12-17):_ accepted as built.
146. **Kill points (Q93).** The rebuild is made, the branch moved, then pushed; the kill tests are
     after the rebuild, after the worktree switch and after the branch moved (before the push),
     rather than "after push". OK?
     _Decided (Mason, 2026-12-17):_ accepted as built.
147. **Bundle size.** The main chunk grew from 225.71 kB to 250.92 kB (83.36 kB gzip); the
     conflict view is in it, Merge by hand loads on demand. OK?
     _Decided (Mason, 2026-12-17):_ accepted as built.
148. **Address of a conflict found on this device** is `#/conflict/note:<id>` (a server conflict
     uses its record id). OK?
     _Decided (Mason, 2026-12-17):_ accepted as built.
149. **A conflict whose note the other side deleted** (review round 1, JC): the view says "This
     note was deleted in <other side> while you were editing", shows your version whole, and
     offers **Restore mine** (a normal `#pocket:` commit at the same path, only if nothing is
     there now; otherwise Conflict again) and **Accept deletion**, which asks "Your version will
     be discarded and the note stays deleted." with **Discard mine** / **Cancel**. Accept
     deletion goes to Home. Is that wording and pair right? Look at
     `apps/web/src/sync/ConflictScreen.tsx` (`DeletedView`). The same view opens for a
     conflict kept only on this device whose note is deleted (review round 3, NA): Restore mine
     commits it at its path, Accept deletion discards only this device's version.
     _Decided (Mason, 2026-12-17):_ accepted as built (the wording and the Restore mine / Accept deletion pair).

### From batch 12 (link to MOC)

Decided by Mason on 2026-12-17 (`review-decisions-9-12.md`), each under its question. Each
matches an open item in `batch12-decision.md`. Numbered from 150 (batch 10
uses 123 to 149).

150. **Where `#+parent:` goes** when a note has none: after the last of its `#+title:`,
     `#+created:` and `#+filetags:` header lines; with none of those, after the file's property
     drawer; with no drawer, at the very start. Is that where your Emacs command puts it?
     _Look:_ goldens `fixtures/moc-link/before/` vs `fixtures/moc-link/notes/`.
     _Decided (Mason, 2026-12-17):_ accepted as built. The byte-for-byte comparison with your Emacs command stays open as task 12.3's hand check.
151. **Changing the parent** replaces the first `#+parent:` header line whole (with the new
     MOC's ID and title) and leaves any later `#+parent:` lines alone. OK?
     _Decided (Mason, 2026-12-17):_ accepted as built.
152. **`top` and `nest`.** Only on files tagged `moc`: `top` or `nest` is removed from every
     `#+filetags:` line that has one and the right one appended once, at the end of the last
     `#+filetags:` line (`:moc:kitchen:top:`), the spacing before the value kept. Other tags are
     never touched, and a line with no level tag (other than the last) keeps its bytes. OK?
     _Decided (Mason, 2026-12-17):_ accepted as built.
153. **Where the entry goes.** Under the first heading (any level, no TODO keyword) whose text
     is exactly `Notes` (or, in the root, `Maps of Content` / `Other Higher-Order Notes`): after
     the last non-blank line of that heading's own text, so before a subheading such as
     `** To sort`. A missing heading is appended at the end of the file after one blank line, as
     `* Notes`. OK?
     _Decided (Mason, 2026-12-17):_ accepted as built.
154. **The entry** is `- [[id:<id>][<title>]]`; a note with no title gets `- [[id:<id>]]`. New
     lines use the file's first line break; a last line with no break gets one first. OK?
     _Decided (Mason, 2026-12-17):_ accepted as built.
155. **Already linked** (the note's parent is already this MOC) is refused with "This note is
     already linked to “X”." even when the MOC does not list the note. Or should it add the
     missing entry instead?
     _Decided (Mason, 2026-12-17):_ **Changed**: the missing entry is added to the MOC and the note is left as it is (a one-file commit, the toast "Linked to X", Undo removes only that entry). With both sides in place it is still refused with "This note is already linked to “X”.".
156. **Push rejected.** The spec's scenario says the link stays local as "Not synced". It is
     built like note creation (your brief): nothing is written, the commit is built beside the
     branch and dropped, and the answer is "The notes repository kept changing while linking.
     Nothing was linked. Try again." OK, or queue it (batch 11)?
     _Decided (Mason, 2026-12-17):_ Keep the refusal: nothing is written, both files stay as they were, and you can try again. The spec scenario now says so.
157. **The root note** is `ROOT_NOTE_PATH`; it is offered as a parent even without the `moc` tag.
     Without `ROOT_NOTE_PATH` there is no root: an untagged index note is not a MOC. OK?
     _Decided (Mason, 2026-12-17):_ accepted as built.
158. **Untagged maps.** "Add a note to this map" is enabled on notes tagged `moc` and on the
     root; any other note shows it disabled with "Only notes tagged moc can list notes.". OK?
     _Decided (Mason, 2026-12-17):_ accepted as built.
159. **Undo** is only offered in the toast (4 seconds), only undoes a Pocket link commit
     (`Pocket-Action: link` trailer) and is refused if either file changed since. After that,
     edit by hand. OK, or a longer window / an undo in the note's menu?
     _Decided (Mason, 2026-12-17):_ accepted as built.
160. **Parent on create** is offered for every template but not when creating from a missing
     `roam:` link (that already writes two files). If the MOC changed where the entry goes since
     the index was loaded: "The MOC changed elsewhere where the new note would be listed.
     Nothing was created. Try again." OK?
     _Decided (Mason, 2026-12-17):_ accepted as built.
161. **Offline** until batch 11: picking a MOC is disabled with "Linking notes needs a
     connection"; an existing parent still opens. OK?
     _Decided (Mason, 2026-12-17):_ accepted as built.
162. **Wording:** "Linked to X" / "Link undone." and the refusals "This note or its MOC changed
     elsewhere. Nothing was linked. Open the note again and retry.", "Another note is still being
     created or linked. Nothing was sent. Try again when it is done.", "A note can't be its own
     MOC". OK?
     _Decided (Mason, 2026-12-17):_ accepted as built.

### From batch 11 (offline cache and queue)

Each matches an open item in `batch11-decision.md`. Numbered from 163 (batch 12 uses 150 to
162).

163. **Service worker written by hand**, not Workbox (design D7 names Workbox). About 100 lines
     generated by a Vite plugin: precache the build, network first for the page, cache first for
     `/assets/*`, never `/api/*`, `/healthz` or `/sw.js`. OK? _Look:_ `apps/web/sw-plugin.ts`.
164. **Updates**: a new deploy installs in the background and waits; the app shows "A new version
     of the app is ready." with **Reload** (no forced reload, so nothing typed is lost). The page
     itself is fetched network first (4 seconds, then the cached one). OK?
165. **Fonts** (the six Latin woff2 files, about 1.2 MB) are precached, so the app looks the same
     offline from the first offline open. OK, or leave fonts to the browser cache?
166. **Size limits** (conservative, for a phone): the note cache keeps the 300 notes opened most
     recently; the full-text copy holds up to 20 million characters (files past it are left out
     and say "not available offline"); the copy is fetched again, whole, when the index has moved
     and the copy is at least 15 minutes old. OK? (A copy of only the changed files is known
     debt.)
167. **The Query cache stays in memory** (design D14 rule 5): the IndexedDB caches sit below the
     API client, so a restart reads from the device without persisting Query. OK?
168. **"Already applied" looks through the whole history** of the branch for the entry's id
     (`git log --grep` over the body trailer), not a window. OK?
169. **Under-topic fallback**: a queued line whose topic is gone, or whose topic's lines changed
     where the line would go, becomes a new topic named after the original at the end of the day
     (never merged into the changed lines). When the topic reads the same, subtree and all, the
     line goes under it even if topics were added after it meanwhile. OK?
170. **Order**: while entries wait, new text queues behind them even online, so nothing overtakes
     older text. OK?
171. **An online send with no answer** is queued with the same id, so a write that did happen is
     found ("already applied") and not added twice. OK?
172. **Persistent storage** is asked for with the first queued text (the moment the text depends
     on the device); More shows the answer and "Ask the browser to keep it". OK?
173. **Delete** asks once ("Delete this text? It cannot be undone."), and is refused while that
     entry is being sent ("This entry is being sent. Try again when it is done."). OK?
174. **Where the queue opens**: tapping "N queued", More → Queued → Show, and the Not synced
     detail's "Show queued items", all to `#/queue`. OK?
175. **Edit offline**: the Read/Edit switch stays tappable; Edit shows "Editing needs a
     connection" with "Add to today's journal instead" and "Back to Read". The link goes into
     Today's field with a space after it; text already in the field is kept and the link is
     added after it. OK?
176. **Not yet cached** wording: "This note is not available offline." with "It was added after
     this device last synced, so it is not on this device yet. It opens once you are online.";
     a day not on the device: "This day is not available offline. Text added to it is queued."
     OK?
177. **Offline Find** searches the device copy: every word must appear, ranked more simply than
     the server's search, marked "From cache · updated …". OK?
178. **Conflict actions offline** are disabled with "Resolving a conflict needs a connection.
     Both versions are kept." OK?
179. **Two tabs** may both try to send the same entry; the server's id check makes the second
     "already applied" (one write). A lock between tabs is known debt. OK?
180. **A failed replay's reason** reuses the batch 9 sentences (a refused push reads "Could not
     reach the notes repository. Nothing was added."), shown with the entry still queued. OK, or
     a queue-specific wording?
181. **Today offline** says "Offline. Reading from cache; new journal text is queued." and, when
     the day exists, "Editing needs a connection." on the next line; no banner. OK?
182. **No attempt while the browser says it is offline**; the `online` event, opening the app,
     bringing it to the front and Retry flush. No timer retries. OK?
183. **Status**: an entry being sent shows Saving; one whose replay failed shows Not synced
     (ahead of N queued). OK?

### From batch 14 (deployment)

Numbered D1 to D3 so they do not collide with batch 9's numbers; the coordinator may renumber.

D1. ~~**The image does not serve the app yet.**~~ **Resolved** (coordinator: fix in this
batch). The image builds the PWA in a `web` stage and copies it to `/app/public`; the server
serves `/` (no-cache) and `/assets/*` (immutable) from a new module wired from `main.ts`,
with `server.ts` untouched. Nothing to decide. _Look:_ `apps/api/src/static.ts`, "Follow-up:
PWA serving" in `openspec/changes/org-roam-pocket-mvp/batch14-decision.md`.
D2. ~~**Which CPU the NAS has.**~~ **Decided** (Mason): amd64 only is fine; the single platform
stays. Was: The image is published for x86-64 (amd64) only, the GitHub runner's
own architecture. An ARM NAS (arm64) cannot run it. Is the NAS x86-64? _Look:_
`.github/workflows/publish.yml`.
D3. ~~**Public package.**~~ **Decided** (Mason): the image is public. After the first publish on
`main`, the coordinator and Mason change the package visibility to public once in the GitHub
package settings (14.3 checklist in the README). Was: The spec says a public registry. GHCR creates the package private on the
first push; someone with admin rights must set it to public once (Package settings). Until
then the NAS needs a GHCR login to pull. Make it public? _Look:_ the 14.3 checklist in the
README.

### From batch 13 (wide layouts and polish)

190. **Text follows the device's text size.** Every type token and fixed text size is now "N px
     at the default size" and grows with the user's setting: the browser's font size on desktop,
     and on iPhone and iPad the Dynamic Type size (the page's root takes the system body size, 17 px
     at the default setting, so nothing changes until you change Larger Text). The layout (space,
     columns, touch targets) stays in px. OK? _Look:_ `--type-unit` in
     `apps/web/src/styles/tokens.css`, the `@supports (font: -apple-system-body)` block and the
     `fs-*` utility in `apps/web/src/app.css`.
191. **Icons do not grow with text.** At 200% text the icons (16 to 22 px: Today's pencil and plus,
     the day stepper's chevrons, the tab bar) keep their size; their tap areas stay 44 px. OK, or
     should icons grow too? _Look:_ the `-text200` captures in `docs/screenshots/batch13/`; the e2e test
     "dynamic type: nothing clipped or overlapping at 200% text" checks the layout.
192. **Wrapping at large text.** When they no longer fit on one line, the day stepper ("‹ Sun 13 |
     Today | Tue 15 ›") wraps onto a second row inside its box, the calendar and "Open as note" go
     under it, and segmented controls (the theme setting, Read/Edit, Titles/Full text) wrap two by
     two. At the default size nothing changed. OK? _Look:_ `DayNav.tsx`, `SegmentedControl.tsx`.
193. **The editor's focus.** The note text in Edit shows its caret, not the 2 px ring (a ring
     around the whole editor would also show on a tap, which the spec rules out). Today's section
     field and every other field show the ring. OK? _Look:_ `apps/web/src/editor/setup.ts`
     (`&.cm-focused`).
194. **Reduced motion is now "none".** With the OS asking for reduced motion, every animation and
     transition is removed (before, they ran in 0.01 ms). Sheets appear in place. OK? _Look:_ the
     `prefers-reduced-motion` block in `apps/web/src/app.css`.
195. **Toolbar names.** axe flagged H− and H+ (the name did not contain the visible text, which
     voice control needs). They are now "H−, heading level down" and "H+, heading level up"
     (tooltips too). OK, or other words? _Look:_ `ACTIONS` in `apps/web/src/editor/commands.ts`.
196. **No story page in production.** `npm run build`, the image and `npm run e2e` build the app page
     only; the component story page stays in `npm run dev` and in `npm run screenshots` (built
     with `--mode stories`). The image's `/app/public/assets` lost the `stories-*.js` chunk. OK?
     _Look:_ `buildInputs` in `apps/web/vite.shared.ts`, `apps/web/test/dev-reload-build.test.ts`.
197. **The `e2e` check** runs the Playwright suite (axe, layout, 200% text, reduced motion,
     keyboard, the smoke path, and batch 11's offline tests) in about five minutes on CI. It is in
     the spec and README as the eighth required check; making it required in the ruleset is your
     step. OK? _Look:_ the `e2e` job in `.github/workflows/ci.yml`, `apps/web/e2e/`.
198. **Heading order.** Two screens skipped a heading level (New's title step: "Preview" was an h3
     under the h1; the conflict view: "Your edit" and "Emacs · desktop" were h3). Both are now h2,
     with the same look. Nothing to decide unless you see a difference. _Look:_ `CreateFlow.tsx`,
     `ConflictScreen.tsx`.
199. **Wider columns at 1024 px and up.** The page's root text size was the UI size (15 px on
     phones, 14 px from 1024 px), so the rem-based column widths were smaller than batch 9's
     comment says: 784 px (896 meant) and 1008 px for the note view (1152 meant); at 820 px the
     column was 630 px (672 meant). With the root at the device's text size (16 px) they are now as
     written. Keep the wider columns, or go back to the narrower ones? _Look:_ `AppShell.tsx`
     (`max-w-2xl lg:max-w-4xl`), the 1280 px captures in `docs/screenshots/batch13/`.
200. **The note view at large text.** The outline and Linked from sit beside the note only while
     the note keeps at least 18 of the user's text-size units (40 for the whole view). At 200% text
     on a 1024 or 1280 px screen they go below the note, in Read and in Edit (the note-editor spec
     asks for the outline and backlinks from 1024 px, so Edit keeps them too); before, Read and Edit
     were squeezed into about 32 px at 1024 px. Below 1024 px nothing changes (no outline, as
     before), and at the default text size nothing changes. OK? _Look:_ the `rail` variant in
     `apps/web/src/app.css`, `13-read-note-desktop-1280-light-text200.png`.
