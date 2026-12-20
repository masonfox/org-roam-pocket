# Proposal: composer-formatting-toolbar

## Why

Mason (iPhone, Today view, 2026-12-20): the full-note editor shows the formatting toolbar above the keyboard, but the Quick Add field ("Add to today…") and the subtopic field ("New subtopic under <heading>") do not. Their text is the same kind of org text (first line = heading, further lines = body), so they should offer the same actions.

## What Changes

- On a touch device (on-screen keyboard in use), while Quick Add or the subtopic field has focus, the same accessory bar the note editor uses (role `toolbar`, name "Formatting", 44px targets) is fixed directly above the keyboard.
- Actions: link, list item, TODO, tag (the section field's four; the heading moves H−, H+ and "new sibling heading" are left out, as for the section field: the field is one heading's text, and body lines may not start with `* `). Offline the link button is left out (the picker is online-only), as for the section field.
- The actions act on the field's text as org text whose first line is the heading: TODO cycles the first line's keyword, the tag goes at the end of the first line, the list item and the link work at the caret. The link button opens the same link picker (and the "Edit link" sheet when the caret is in a link), the tag button the same tag prompt.
- Quick Add's dock sits above the bar while the bar is shown, so the bar never covers the field; the subtopic form's scroll margin leaves room for the bar.
- Implementation: the fields stay plain `<textarea>`s (Today does not load the editor chunk). A small adapter presents a textarea as the editor surface the existing toolbar hook already drives, and the toolbar is a lazy chunk loaded the first time a composer is used on a touch device. No new toolbar component, no change to the editor's actions.
- Root version 0.3.10 → 0.3.11.

## Out of scope

- Desktop / wide layout (no on-screen keyboard): the composers stay as they are (no inline toolbar).
- Heading moves and "new sibling heading" in a composer.
- Replacing the textareas with CodeMirror.

## Capabilities

### Modified Capabilities

- `journal-today`: "Add a topic" and "Add under an existing topic" gain a formatting-toolbar scenario each.

## Impact

- New: `apps/web/src/editor/textarea-view.ts` (adapter), `apps/web/src/journal/ComposerToolbar.tsx` (lazy).
- Changed: `apps/web/src/journal/TodayScreen.tsx` (mount, dock offset), `apps/web/src/editor/useEditorToolbar.ts` (`trackFocus` notices a field already focused at mount).
- Tests: unit for the adapter and the composer toolbar; e2e in `today-composer.spec.ts` with the emulated keyboard.
- No API, data or token changes. Not verifiable here: the real iOS keyboard (device pass).
