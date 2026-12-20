# Proposal

## Why

The link picker only writes `[[id:<ID>][...]]` links to org-roam notes. A web, mail or phone link has to be typed by hand, which needs the org bracket syntax and its escaping, and an existing link of either kind cannot be edited except by retyping it. Link entry should be a single path in the toolbar.

## What Changes

- The picker accepts a URL (`http`, `https`, `mailto`, `tel`, or any typed scheme) in its search field and offers a first "Web link" row that inserts `[[<url>]]` or `[[<url>][<text>]]`.
- A URL in the field gets an optional Text field. With text selected, the selection is the description and no Text field is shown (same rule as note links).
- Pasting or typing a URL while text is selected needs no extra step: Mod-k, paste, Enter yields `[[<url>][<selection>]]`.
- Opening the link action with the cursor inside an existing bracket link opens an "Edit link" sheet: change target and text, switch the target to a note, or Remove (keeps the description as plain text). Works for `id:` and external links.
- The search field placeholder reads "Search notes or paste a link".
- No new toolbar button and no network title fetching.

## Capabilities

### New Capabilities

### Modified Capabilities
- `link-picker`: adds external-link insertion and link editing; note-link behaviour is unchanged.

## Impact

- `apps/web/src/editor`: `LinkPicker.tsx`, `link-insert.ts`, `commands.ts` / `EditorToolbar.tsx` (link action finds a link at the cursor), new link-at-cursor helper.
- `packages/org`: a generic bracket-link writer beside `orgIdLink`, reusing the existing escaping.
- Out of scope: `file:` and `attachment:` pickers (valid only when typed), title fetching, angle and plain link forms.
