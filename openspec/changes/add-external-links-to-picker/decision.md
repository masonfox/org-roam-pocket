# Decision: add-external-links-to-picker

Classification: `user-facing`

## Context

Mason approved the design on 2026-12-20 ("looks great") from the static mockup of four states (opened, URL typed or pasted, text selected then paste, cursor in an existing link). The proposal, design, delta spec for `link-picker` and tasks were drafted before the build card (Build external links in the link picker (insert + edit) (t_3748cb39)) and are committed here unchanged as the first commit. This record carries the acceptance criteria and test plan, the decisions the build had to make where the mockup was silent, and the verdicts.

## Verdicts

- **dev (author)**: `proceed`. The delta spec, design and tasks cover the ask (a URL in the picker, optional text, selection as description, edit/remove/retarget of an existing bracket link); note-link behaviour is a stated non-change and is covered by a regression test. The scope is bounded: no toolbar button, no title fetching, no `file:`/`attachment:` pickers.
- **Independent plan review**: this repo runs the Orca-free pilot, so there is no Orca verdict. The design was approved by Mason on 2026-12-20; the code is independently reviewed by Multi Review subagents (correctness, test quality, a11y, conventions) pinned to the head SHA, attested on the PR. No disagreement outstanding on the plan.

## Decisions made in the build (assumptions where the mockup was silent)

1. **`LinkTarget` is a union told apart by `url`, not by a `kind` tag** (design decision 2 said `{kind: 'id'}` / `{kind: 'url'}`). A note target stays `{id, description}` and a URL target is `{url, description}`. Reason: every existing note call site, test and `toEqual` expectation stays byte-identical, which is what "note-link behaviour must not change" asks for. Same shape of union, no behaviour difference.
2. **Edit finds a link when the cursor is strictly inside it, or the selection lies within it.** A cursor at either edge, or a selection reaching outside, opens the insert picker. A link across a line break, or inside `=verbatim=` / `~code~`, is not found (insert runs). CRLF: the carriage return is never part of a link.
3. **Retarget to a note keeps the text field's value as the description; when it is blank the note's title is written** (otherwise a note link would show a raw `id:` path).
4. **A Save that changes neither target nor text writes nothing**, so an unusual link (abbreviation, `file:` with `::`) round-trips byte for byte. Changing only the text re-writes the link canonically (escapes as `org-link-make-string`).
5. **Pasting a URL over the unedited selected text the field opened with replaces it** (select a word, Mod-k, paste). Any other paste is the browser's default. Typing a URL after the selected text is not taken as a URL (the query must begin with the scheme).
6. **No "Create note" offer for a URL query.** The Web link row is first and highlighted; notes still search below it.
7. **The Edit sheet's target field takes any text**; a typed `www.` host is promoted to `https://` as in the picker. Blank disables Save.
8. **The Web link row and the Text field work with no index** (offline, loading, failed): nothing is fetched, nothing about the URL goes to the server.
9. **`Sheet` gained an optional `action` slot** in its title row (the Edit link sheet's Remove). Other sheets are unchanged.
10. **Section fields keep their existing offline gate**: `[[` and Mod-k in a Today or note section field do nothing offline (they search the index); the toolbar button still opens the picker, where the Web link flow works offline. Not changed here; flagged as an open item.

## Acceptance criteria

- AC1: Pasting or typing a URL into the picker offers a first, highlighted "Web link" row; picking it writes `[[<url>]]` at the cursor and leaves the cursor after the link; CRLF and surrounding bytes are untouched.
- AC2: With text typed in the Text field, picking the row writes `[[<url>][<text>]]`.
- AC3: With text selected, the selection is the description (`[[<url>][<selection>]]`), no Text field is shown, and Mod-k, paste, Enter needs no other step.
- AC4: Brackets and trailing backslashes in a URL or description are escaped as `org-link-make-string` does, and the link parses back to the same URL.
- AC5: With the cursor in the locked `:ID:` line (or a selection reaching into it), a web link changes nothing and the toast "Links can't go in the ID line" is shown.
- AC6: Plain words in the field offer no Web link row; `re: something` and single-letter schemes are not URLs; `www.` is promoted to `https://`; note results are still searched below the row; the placeholder is "Search notes or paste a link".
- AC7: With the cursor or selection inside a bracket link, the link action (button and Mod-k) opens "Edit link" showing target and text; Save replaces only that link's characters in one transaction under the ID lock.
- AC8: An `id:` target is shown as the note's title; "Link to a note instead" retargets to a picked note, writing `[[id:<ID>][<kept text>]]`.
- AC9: Remove replaces the link with its description (its target when it has none); Cancel, Escape and the close button leave the document untouched.
- AC10: With the cursor outside any link (or inside a link that cannot be edited: multi-line, verbatim), the insert picker opens as before.
- AC11: Note-link insertion is unchanged: by title, alias, selection, `[[` trigger, journal day, create-note, the MOC chooser, and the ID-line refusal.
- AC12: Web links and the edit flow need no network: no URL is fetched or sent, and the picker's Web link row works with no index.
- AC13: On a phone (390) and a desktop (1280) a very long URL wraps inside the picker and the edit sheet, with no horizontal overflow, and both sheets pass axe.
- AC14: One saved session persists an inserted and an edited link to the remote file exactly (Done).

## Test plan

| AC | Verification |
| --- | --- |
| AC1 | `apps/web/src/editor/link-external.test.ts` › "spec: Paste a URL: [[url]] at the cursor, the cursor after it, CRLF kept"; `LinkPicker.external.test.tsx` › "spec: Paste a URL: a Web link row comes first and is highlighted; Enter picks it as [[url]]"; `EditorScreen.test.tsx` › "spec: Paste a URL: Mod-k, paste, Enter writes [[url]] at the cursor and the cursor after it"; e2e `external-links.spec.ts` › "insert, phone: paste a URL with no selection, add text, Enter gives [[url][text]]; without text [[url]]" |
| AC2 | `link-external.test.ts` › "spec: URL with text: [[url][text]]"; `LinkPicker.external.test.tsx` › "spec: URL with text: the Text field supplies the description"; `EditorScreen.test.tsx` › "spec: URL with text: the Text field becomes the description"; e2e "insert, desktop: paste a URL with no selection, add text, Enter gives [[url][text]]; without text [[url]]" |
| AC3 | `link-external.test.ts` › "spec: Selection becomes the description (the selection replaced, no text given)" and "the selection wins over any text typed (the picker hides the Text field)"; `LinkPicker.external.test.tsx` › "spec: Selection becomes the description: no Text field, the link row says so"; `EditorScreen.test.tsx` › "spec: Selection becomes the description: select a word, Mod-k, paste a URL, Enter"; e2e "insert, phone: select a word, Mod-k, paste a URL, Enter gives [[url][word]] and no Text field" (and the desktop twin) |
| AC4 | `packages/org/test/link-make.test.ts` › "spec: Brackets in a URL: they are backslash-escaped and the link parses back to the same URL" and "doubles backslashes before a bracket and at the end of the path"; `link-external.test.ts` › "spec: Brackets in a URL: escaped when written, and read back as the same URL"; `packages/org/test/link-at.test.ts` › "unescapes brackets and backslashes in the path" |
| AC5 | `link-external.test.ts` › "spec: Cursor in the ID line: the document is unchanged" and "a selection reaching into the ID line writes nothing (all or nothing)"; `EditorScreen.test.tsx` › "spec: Cursor in the ID line: a web link changes nothing and the toast says why"; e2e "insert, phone: the ID line refuses a web link, shows why and changes nothing" (and desktop) |
| AC6 | `link-url.test.ts` › "spec: Not a URL: plain words are not links", "a colon followed by a space, or by nothing, is note search text", "ignores a single-letter scheme (a drive, not a link)", "promotes www. to https://"; `LinkPicker.external.test.tsx` › "the search field says "Search notes or paste a link"", "spec: Not a URL: plain words offer no Web link row, only the usual note matches", "www. is promoted to https://", "notes are still searched below the row; arrow down then Enter picks a note (the note flow is unchanged)", "with notes under the row, ArrowDown highlights the first note and Enter picks it" |
| AC7 | `packages/org/test/link-at.test.ts` › "finds the link around a cursor and returns its range, path and description"; `link-external.test.ts` › "finds the link under the cursor or a selection inside it", "spec: Edit an external link: only the link changed, CRLF and surrounding bytes untouched", "is one transaction: a single dispatch changes the link", "the ID lock applies: an edit that would touch the locked ID line changes nothing"; `LinkPicker.external.test.tsx` › "opens as "Edit link" with the target and the text, Remove, Cancel and Save", "spec: Edit an external link: Save sends the new target with the same text"; `EditorScreen.test.tsx` › "spec: Edit an external link: the sheet opens on the link, Save changes only that link", "the Link button opens the same Edit link sheet when the cursor is in a link"; e2e "edit, phone: Mod-k inside an external link opens Edit link; Save changes only that link" (and desktop) |
| AC8 | `LinkPicker.external.test.tsx` › "an id: target is shown as the note title and saved as the same id when untouched", "spec: Retarget to a note: pick a note instead keeps the text", "retargeting a link that had no text writes the note title"; `link-external.test.ts` › "spec: Retarget to a note: [[id:<ID>][<kept text>]]", "an id link is retargeted to a URL as well"; `EditorScreen.test.tsx` › "spec: Retarget to a note: Link to a note instead writes [[id:..][kept text]]", "an id link opens as Edit link with the note title as its target"; e2e "edit, phone: Link to a note instead keeps the text; Remove keeps the description; Cancel changes nothing" (and desktop) |
| AC9 | `link-external.test.ts` › "spec: Remove: the link is replaced by its description", "Remove on a link with no description leaves its target as text", "spec: Cancel: no edit is applied, the document is unchanged"; `LinkPicker.external.test.tsx` › "spec: Remove sends the remove change", "spec: Cancel and the close button dismiss without an edit", "Escape dismisses the edit sheet"; `EditorScreen.test.tsx` › "spec: Remove: the link is replaced by its description", "spec: Cancel: the document is unchanged"; e2e "edit, phone: Link to a note instead keeps the text; Remove keeps the description; Cancel changes nothing" |
| AC10 | `packages/org/test/link-at.test.ts` › "a cursor at either edge of the link is outside it", "only looks at the cursor line: a link across a line break is not found", "hides a link inside =verbatim= or ~code~ as org-element does"; `link-external.test.ts` › "spec: Cursor outside any link: nothing is found, so the insert picker opens", "a link across a line break falls back to insert"; `EditorScreen.test.tsx` › "spec: Cursor outside any link: the insert picker opens as before", "typing [[ inside text still opens the insert picker (not the edit sheet)" |
| AC11 | existing `link-insert.test.ts`, `LinkPicker.test.tsx`, `EditorScreen.test.tsx`, `AccessoryBar.test.tsx` and `MocPicker` tests run unchanged and green; `packages/org/test/link-make.test.ts` › "orgIdLink is orgLink with an id: path (no output change)"; `LinkPicker.external.test.tsx` › "the MOC chooser is unchanged: no Web link row, its own placeholder"; `EditorScreen.test.tsx` › "note insert regression: a note picked by title still writes [[id:..][title]]"; e2e "insert, phone: a note is still inserted by title, with no Web link row (regression)" (and desktop) |
| AC12 | `LinkPicker.external.test.tsx` › "works with no index (offline, loading, or failed): the Web link row is still offered"; e2e "the link works with no connection: a pasted URL is inserted with the network off" (asserts no request mentions the URL); no fetch code exists (review of the diff: no `fetch` in the changed files) |
| AC13 | e2e "insert, phone: the picker with a long URL stays inside the screen and passes axe" (and desktop), "edit, phone: a long target stays inside the Edit link sheet and the sheet passes axe" (and desktop); `LinkPicker.external.test.tsx` › "a very long URL stays inside the sheet: the row wraps it (no horizontal overflow classes)"; QA pass at phone width with screenshots (card evidence) |
| AC14 | e2e "an inserted web link and an edited one are saved to the remote file on Done" |

## Disposition

`proceed`.

## Log

- 2026-12-20: change folder committed unchanged as the first commit; build started from `origin/main` 573050831c70 (0.3.7).
- 2026-12-20: Multi Review round 2 (head 2157eda): both round-1 blockers confirmed fixed. One narrow follow-on fixed (a trailing space after the unchanged note title no longer turns an id link into plain text; test added). Not fixed, logged as follow-ups: `tel:` links are written correctly but the read view does not classify or open them (pre-existing reader allowlist, out of scope); the combobox `aria-controls` names two listboxes (to look at in the VoiceOver pass); the Target field shows the raw `id:` path until the note index loads.
