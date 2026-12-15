# Batch 6 screenshots (editor)

These are **harness captures, not device captures**: Playwright Chromium (headless) against the
built app served by `vite preview`, with `/api` proxied (review-mode proxy: GET, HEAD and the
save path only) to the real API (`buildApp`, `NotesRepo`, `ServedIndex`) over a temporary local
bare remote seeded from `fixtures/read-view/`. Regenerate with `npm run screenshots` (script:
`apps/web/scripts/screenshots-edit.ts`).

- **390×844** (scale 2, touch): the on-screen keyboard is **emulated**: `visualViewport` reports
  a 336 px shorter height and a grey block marks the keyboard. Real iOS keyboard behaviour
  is not verified by these images (see `docs/review-batches-4-6.md`, "What was NOT verified").
- **820×1180** (scale 2, no touch): iPad width with a hardware keyboard.
- **1280×800** (scale 1): desktop.

The note is "Compost basics"; on the phone the cursor is at the end of its last line, on the
wider views at the top of the note. The theme is set the
way a user sets it (the saved setting in localStorage). Reduced motion is on. All content is
invented sample text from `fixtures/read-view/`. The harness also types one character and taps
Done once, checking that this is the only non-GET request and that it lands in the temporary
remote as one `#pocket:` commit.

| File                              | Task     | Width  | Theme | Shows                                                                                                                                                                                                                                 |
| --------------------------------- | -------- | ------ | ----- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `6.6-edit-keyboard-390-light.png` | 6.3, 6.6 | 390px  | light | Edit on a phone with an emulated 336 px on-screen keyboard (grey block): raw org text with highlighting, muted ID line with "ID locked", the accessory bar (link, H−, H+, *, -, TODO, :#:) on the keyboard, cursor line above the bar |
| `6.6-edit-keyboard-390-dark.png`  | 6.3, 6.6 | 390px  | dark  | Edit on a phone with an emulated 336 px on-screen keyboard (grey block): raw org text with highlighting, muted ID line with "ID locked", the accessory bar (link, H−, H+, *, -, TODO, :#:) on the keyboard, cursor line above the bar |
| `6.6-edit-ipad-820-light.png`     | 6.3, 6.6 | 820px  | light | Edit at iPad width with a hardware keyboard: header with Read/Edit and Done, the inline toolbar, the editor filling the note body (Linked from hidden while editing below 1024 px)                                                    |
| `6.6-edit-ipad-820-dark.png`      | 6.3, 6.6 | 820px  | dark  | Edit at iPad width with a hardware keyboard: header with Read/Edit and Done, the inline toolbar, the editor filling the note body (Linked from hidden while editing below 1024 px)                                                    |
| `6.6-edit-desktop-1280-light.png` | 6.3, 6.6 | 1280px | light | Edit on a desktop: inline toolbar (shortcuts in tooltips), editor in the main column, Outline and Linked from beside it                                                                                                               |
| `6.6-edit-desktop-1280-dark.png`  | 6.3, 6.6 | 1280px | dark  | Edit on a desktop: inline toolbar (shortcuts in tooltips), editor in the main column, Outline and Linked from beside it                                                                                                               |
