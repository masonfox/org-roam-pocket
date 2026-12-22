# Fixtures

Invented content only (see the repository README). IDs are synthetic
(`aaaaaaaa-0000-4000-8000-0000000000NN`, and a date ID for the journal day).

- `edge-notes/`: the conformance corpus. The TypeScript indexer and the Emacs
  org-roam oracle must agree on it exactly (`npm run conformance`).
  - `aliases.org`, `parent.org`, `sub/`, `.hidden/`, `readme.txt`: the spike's
    edge cases (titles, drawers, exclusions, link types and skipped contexts).
  - `journal/`, `people/`, `maps/`, `literature/`, `permanent/`: one file per
    template shape, for type classification, backlinks and journal snippets
    (`permanent/tagged_map.org`: a tag beats the directory).
  - `constructs/headings.org`: heading keywords, priorities, planning lines,
    lowercase drawers, `crypt` on a heading, multiple `#+filetags`, alias
    quoting and `ROAM_ALIASES+`, links in heading drawers, duplicate links, a
    child of an excluded heading.
  - `constructs/blocks.org`: a source block and a comment inside a quote,
    closer case and trailing prose, an inner opener whose closer is outside
    its quote, a verse block, a heading inside a would-be block, an
    opener with no closer followed by an ID heading, bare `*` / `*<TAB>`
    lines (not headings) inside and outside blocks, and blocks inside
    drawers and dynamic blocks whose closers lie outside them, and a dynamic-block
    opener with no closer (paragraph text, verbatim masked), and dynamic-block
    openers whose name follows U+200B (Org whitespace: a keyword) or starts
    with U+000B / U+2028 (not Org whitespace: a block), and drawer names with
    Org word syntax (a combining mark, `$`) or without it (U+02C7) around a
    source block that closes after the drawer.
  - `constructs/drawers.org`: property drawers cut off by a heading, with prose
    or a blank line before `:END:`, closed by a lowercase `:end:`, and with a
    property name holding U+1680 (not Org whitespace) before `:END:`.
  - `constructs/file-links.org`: `file+sys` / `file+emacs` in bracket, angle and
    plain form (stored as `file`), and an unknown `file+` prefix (fuzzy).
  - `.dotfile.org`: a hidden file, not indexed.
- `read-view/`: a small invented garden corpus for the read view (batch 4): a
  person with aliases and a parent MOC, a MOC with five `* Notes` entries, a
  note with a table, TODO/DONE headings with planning lines, a quote, missing
  `roam:` links and an id link to an unknown ID, and journal days that link to
  them (backlink snippets). Not part of the conformance corpus; it uses only
  constructs `edge-notes/` covers. The API tests, read-view tests and the
  batch 4 screenshots run against a fixture remote seeded from it.
- `journal/`: the journal goldens (batch 9, task 9.1). `before/journal/` holds
  invented days as Emacs might have left them (trailing blank lines, no final
  newline, nested subheadings, CRLF line breaks, a UUID ID);
  `notes/journal/` holds each one after the app's writes, plus a new day
  (2026-12-05, single-digit day). The cases are in
  `packages/org/test/journal-cases.ts`; regenerate with
  `npx tsx packages/org/test/write-journal-golden.ts` and inspect the diff.
  `npm run conformance` indexes `notes/` with the Emacs oracle (title, date ID
  and tags must agree). The two CRLF files are `-text` in `.gitattributes`.
- `journal-days/`: four invented journal days (2026-11-21, 2026-12-11 with a
  UUID ID, 2026-12-14 with two topics, a subheading and a sub-subheading (three heading levels), 2026-12-15) layered on
  `read-view/` for the Today tests, the batch 9 screenshots and `npm run dev`.
- `journal-parity/`: one invented journal day (2026-12-09) with heading levels 1 to 4, a checkbox
  list with a nested item, a source block and a table, layered on the default seed for
  `apps/web/e2e/today-note-parity.spec.ts` (the same day on Today and as a note).
- `quick-search/`: sixteen invented garden notes (a long title, an alias, near-duplicate
  titles, a person, a map) for the quick search captures
  (`apps/web/scripts/screenshots-cmdk.ts`, `docs/screenshots/cmdk-search/`).
- `render-snapshots/`: the read view's rendered markup of every note in
  `edge-notes/` and `read-view/` (`apps/web/test/org-render.test.tsx`; update
  with `npx vitest run apps/web/test/org-render.test.tsx -u`). Kept under
  `fixtures/` because they carry the fixtures' synthetic IDs.
- `golden/edge-notes.json`: the indexer's output for `edge-notes/`
  (`npm run golden` regenerates it after an oracle-checked change).

Constructs with no fixture are untested and must get one before they are
relied on: inline source blocks, LaTeX fragments, macros, inlinetasks, CRLF
files outside the journal goldens, multi-line bracket links, function-valued link abbreviations,
`.gitignore`d notes, unusual whitespace in aliases.
