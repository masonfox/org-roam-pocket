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
- `golden/edge-notes.json`: the indexer's output for `edge-notes/`
  (`npm run golden` regenerates it after an oracle-checked change).

Constructs with no fixture are untested and must get one before they are
relied on: inline source blocks, LaTeX fragments, macros, inlinetasks, CRLF
files, multi-line bracket links, function-valued link abbreviations,
`.gitignore`d notes, unusual whitespace in aliases.
