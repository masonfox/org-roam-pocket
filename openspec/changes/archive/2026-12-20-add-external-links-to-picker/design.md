# Design

## Context

`LinkPicker` returns a `LinkTarget {id, description}`; `linkInsertion` builds the text with `orgIdLink` and applies it as one transaction (ID lock, CRLF and surrounding bytes untouched). The `[[` trigger and Mod-k both end in `insertLink`. `packages/org` already has the bracket-link regex, `classifyLink`, `linkDisplayFormat` and escaping in `link-make.ts`.

## Goals / Non-Goals

**Goals:** one entry point; the common note-link flow costs no extra taps; edits and inserts stay single atomic transactions under the ID lock.

**Non-Goals:** `file:` / `attachment:` pickers, fetching page titles, editing angle or plain links, a separate toolbar button.

## Decisions

1. **Same picker, URL detection in the query.** A query matching `^[a-z][a-z0-9+.-]*:\S` (and `www.` promoted to `https://`) yields a Web link row. Alternatives: a second button (crowds the 4-slot section toolbar), or Notes/Web tabs (adds a tap to the common case).
2. **Generalise the target type.** `LinkTarget` becomes a union of `{kind:'id', id, description}` and `{kind:'url', url, description}`; add `orgLink({path, description})` in `packages/org` and make `orgIdLink` call it, so escaping stays in one place.
3. **Link-at-cursor from the parser.** A helper finds the bracket link spanning the selection head using the shared regex, returning its range, unescaped target and description. If none, the insert flow runs. Multi-line or nested cases fall back to insert.
4. **Edit is a mode of the sheet.** `LinkPicker` gets an `edit` prop (range, target, text); Save dispatches one replacement over the link range, Remove replaces it with the description. Same lock check as insert (all or nothing).
5. **Descriptions** keep the existing `cleanDescription` rules. A blank text writes `[[url]]`.
6. **No fetch.** Works offline and sends no URL to the server.

## Risks / Trade-offs

- Text that looks like a URL but is a note search (`re: something`) → the Web link row is an offer, notes still list below, and Enter on a note row is one arrow press away. Require a non-space after the colon and ignore a single-letter scheme.
- Edit mode doubles the sheet's states → keep it a separate small component so the insert picker's tests stay as they are.
- Unusual existing links (abbreviations, `file:` with `::`) → edit shows the raw target and round-trips it unchanged unless changed.
