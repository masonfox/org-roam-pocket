# quick-add-blank-lines (t_0b4262f5)

Mason, 2026-12-23: "Can we make sure that quick adds have a trailing space, regardless of their
level... We should also have a space between them." A new `* ` topic sat directly against the
last body line of the previous `** ` subtopic.

Base: `91807f1` (main, 0.12.6).

## Decision

- Every added block has a blank line before its heading and one after its last line, also at the
  end of the file. This **reverses** batch9's "No blank line is added before an appended topic",
  which kept appends minimal; in use, entries added one after another ran into each other.
- An existing blank or whitespace-only line counts, so nothing is doubled. No existing byte is
  changed or removed (several blank lines stay several).
- One rule in `packages/org/src/journal.ts` serves the API (online, queued and replayed adds)
  and the web's "Add under" preview, so the previewed and saved bytes stay the same.
- A queued subtopic's fallback topic and its subtopic are two headings, so they are also
  separated by a blank line.
- An empty file gets no leading blank line. A new day's header already ends with one.
- Accepted consequence: in the "Add under" composer on a heading, the new subtopic is also one
  blank line away from the heading line when the heading has no body.

## Acceptance criteria

- AC1: Exact bytes for a topic after body text, a subtopic mid-file and at end of file, two
  appends in a row, an already separated file, CRLF, no final newline and a new day.
- AC2: A queued add replayed twice adds its content and blank lines once.
- AC3: The journal-today spec states the rule.

## Test plan

| Id  | Verification                                                                        |
| --- | ----------------------------------------------------------------------------------- |
| AC1 | `packages/org/test/journal.test.ts`, "spec: A blank line around every added block"  |
| AC2 | `apps/api/test/journal-api.test.ts`, "queued adds replayed, each sent twice"        |
| AC3 | `openspec/specs/journal-today/spec.md`, "A blank line around every added block"     |
