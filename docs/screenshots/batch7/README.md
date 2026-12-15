# Batch 7 screenshots (link picker)

These are **harness captures, not device captures**: Playwright Chromium (headless) against the
built app served by `vite preview`, with `/api` proxied (default proxy: GET and HEAD only) to
the real API (`buildApp`, `NotesRepo`, `ServedIndex`, writes disabled) over a temporary local
bare remote seeded from `fixtures/read-view/`. Regenerate with `npm run screenshots` (script:
`apps/web/scripts/screenshots-picker.ts`).

- **390×844** (scale 2, touch): the on-screen keyboard is **emulated** (`visualViewport` reports
  a 336 px shorter height; a grey block marks it). The picker opens from the accessory
  bar and sits on the keyboard. Real iOS keyboard behaviour is not verified by these images.
- **820×1180** (scale 2, no touch) and **1280×800** (scale 1): opened with Ctrl+K, a popover
  at the cursor.

The note is "Compost basics" in Edit, cursor at the end of its first paragraph. Before it,
"Seed starting indoors" and "Pat Sample" were opened on this device (the Recent store is
seeded), and the device clock is fixed to 13 December 2026, so "yesterday" is the fixture
journal day of 12 December. The theme is set the way a user sets it (localStorage). Reduced
motion is on. All content is invented sample text. The harness checks every visible control
is at least 44×44 px and that the picker sends no write request.

| File                                     | Task | Width  | Theme | Shows                                                                                                                                                                                                                                     |
| ---------------------------------------- | ---- | ------ | ----- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `7-picker-empty-phone-390-light.png`     | 7.1  | 390px  | light | empty query: "Recent and related" (two notes opened before, the parent MOC, linked notes, yesterday's journal day), type chips; bottom sheet with grab handle, on an emulated 336 px keyboard (grey block), opened from the accessory bar |
| `7-picker-empty-phone-390-dark.png`      | 7.1  | 390px  | dark  | empty query: "Recent and related" (two notes opened before, the parent MOC, linked notes, yesterday's journal day), type chips; bottom sheet with grab handle, on an emulated 336 px keyboard (grey block), opened from the accessory bar |
| `7-picker-empty-ipad-820-light.png`      | 7.1  | 820px  | light | empty query: "Recent and related" (two notes opened before, the parent MOC, linked notes, yesterday's journal day), type chips; popover at the cursor, opened with Ctrl+K                                                                 |
| `7-picker-empty-ipad-820-dark.png`       | 7.1  | 820px  | dark  | empty query: "Recent and related" (two notes opened before, the parent MOC, linked notes, yesterday's journal day), type chips; popover at the cursor, opened with Ctrl+K                                                                 |
| `7-picker-empty-desktop-1280-light.png`  | 7.1  | 1280px | light | empty query: "Recent and related" (two notes opened before, the parent MOC, linked notes, yesterday's journal day), type chips; popover at the cursor, opened with Ctrl+K                                                                 |
| `7-picker-empty-desktop-1280-dark.png`   | 7.1  | 1280px | dark  | empty query: "Recent and related" (two notes opened before, the parent MOC, linked notes, yesterday's journal day), type chips; popover at the cursor, opened with Ctrl+K                                                                 |
| `7-picker-alias-phone-390-light.png`     | 7.1  | 390px  | light | query `Pat S.` matching only an alias: the title with `alias: Pat S.` beneath; bottom sheet with grab handle, on an emulated 336 px keyboard (grey block), opened from the accessory bar                                                  |
| `7-picker-alias-phone-390-dark.png`      | 7.1  | 390px  | dark  | query `Pat S.` matching only an alias: the title with `alias: Pat S.` beneath; bottom sheet with grab handle, on an emulated 336 px keyboard (grey block), opened from the accessory bar                                                  |
| `7-picker-alias-ipad-820-light.png`      | 7.1  | 820px  | light | query `Pat S.` matching only an alias: the title with `alias: Pat S.` beneath; popover at the cursor, opened with Ctrl+K                                                                                                                  |
| `7-picker-alias-ipad-820-dark.png`       | 7.1  | 820px  | dark  | query `Pat S.` matching only an alias: the title with `alias: Pat S.` beneath; popover at the cursor, opened with Ctrl+K                                                                                                                  |
| `7-picker-alias-desktop-1280-light.png`  | 7.1  | 1280px | light | query `Pat S.` matching only an alias: the title with `alias: Pat S.` beneath; popover at the cursor, opened with Ctrl+K                                                                                                                  |
| `7-picker-alias-desktop-1280-dark.png`   | 7.1  | 1280px | dark  | query `Pat S.` matching only an alias: the title with `alias: Pat S.` beneath; popover at the cursor, opened with Ctrl+K                                                                                                                  |
| `7-picker-moc-phone-390-light.png`       | 7.1  | 390px  | light | MOCs chip with an empty query: only maps, A–Z; bottom sheet with grab handle, on an emulated 336 px keyboard (grey block), opened from the accessory bar                                                                                  |
| `7-picker-moc-phone-390-dark.png`        | 7.1  | 390px  | dark  | MOCs chip with an empty query: only maps, A–Z; bottom sheet with grab handle, on an emulated 336 px keyboard (grey block), opened from the accessory bar                                                                                  |
| `7-picker-moc-ipad-820-light.png`        | 7.1  | 820px  | light | MOCs chip with an empty query: only maps, A–Z; popover at the cursor, opened with Ctrl+K                                                                                                                                                  |
| `7-picker-moc-ipad-820-dark.png`         | 7.1  | 820px  | dark  | MOCs chip with an empty query: only maps, A–Z; popover at the cursor, opened with Ctrl+K                                                                                                                                                  |
| `7-picker-moc-desktop-1280-light.png`    | 7.1  | 1280px | light | MOCs chip with an empty query: only maps, A–Z; popover at the cursor, opened with Ctrl+K                                                                                                                                                  |
| `7-picker-moc-desktop-1280-dark.png`     | 7.1  | 1280px | dark  | MOCs chip with an empty query: only maps, A–Z; popover at the cursor, opened with Ctrl+K                                                                                                                                                  |
| `7-picker-create-phone-390-light.png`    | 7.3  | 390px  | light | query with no match: `Create note “Mulch depth”` (tapped: the batch 7 stub says creation arrives in batch 8); bottom sheet with grab handle, on an emulated 336 px keyboard (grey block), opened from the accessory bar                   |
| `7-picker-create-phone-390-dark.png`     | 7.3  | 390px  | dark  | query with no match: `Create note “Mulch depth”` (tapped: the batch 7 stub says creation arrives in batch 8); bottom sheet with grab handle, on an emulated 336 px keyboard (grey block), opened from the accessory bar                   |
| `7-picker-create-ipad-820-light.png`     | 7.3  | 820px  | light | query with no match: `Create note “Mulch depth”` (tapped: the batch 7 stub says creation arrives in batch 8); popover at the cursor, opened with Ctrl+K                                                                                   |
| `7-picker-create-ipad-820-dark.png`      | 7.3  | 820px  | dark  | query with no match: `Create note “Mulch depth”` (tapped: the batch 7 stub says creation arrives in batch 8); popover at the cursor, opened with Ctrl+K                                                                                   |
| `7-picker-create-desktop-1280-light.png` | 7.3  | 1280px | light | query with no match: `Create note “Mulch depth”` (tapped: the batch 7 stub says creation arrives in batch 8); popover at the cursor, opened with Ctrl+K                                                                                   |
| `7-picker-create-desktop-1280-dark.png`  | 7.3  | 1280px | dark  | query with no match: `Create note “Mulch depth”` (tapped: the batch 7 stub says creation arrives in batch 8); popover at the cursor, opened with Ctrl+K                                                                                   |
