# Proposal

## Why

The link picker writes `[[tel:...]]` links (since 0.3.8), but the read view only follows `http`, `https`, `mailto` and `ftp`, so a phone link renders as dead text. Review of that change also left four small nits.

## What Changes

- The read view shows `[[tel:<number>]]` and `[[tel:<number>][text]]` as a tappable link (`href="tel:..."`, no new tab).
- The web-link option in the picker is named "Link to <host>" for assistive tech (the visible "Link" label no longer doubles it).
- While the note index loads, the Edit link sheet's Target field for an `id:` link is empty with a "Loading note…" placeholder instead of the raw `id:` path; Save still works.
- Edit link's Cancel is an explicit `type="button"`.
- Spec examples use a reserved `.invalid` domain.

## Capabilities

### Modified Capabilities
- `read-view`: `tel:` links are links.
- `link-picker`: the web-link option's accessible name; the Target field while the index loads.

## Impact

- `apps/web/src/read/OrgView.tsx`, `apps/web/src/editor/LinkEdit.tsx`, `apps/web/src/editor/LinkPicker.tsx`, `openspec/specs/link-picker/spec.md`, tests.
- Non-goal: `packages/org` `LINK_TYPES` is NOT changed. It mirrors the link types of a Doom + org 9.8 session, in which `tel` is not registered (`[[tel:...]]` is a `fuzzy` link), and the index and conformance suite must keep agreeing with Emacs. The read view recognizes `tel:` among `fuzzy` links instead. Plain `tel:...` text (no brackets) is not a link in Emacs and stays text.
