# Batch 4 screenshots (read view)

These are **harness captures, not device captures**: Playwright Chromium (headless) against the
built app served by `vite preview`, with `/api` proxied to the real API (`buildApp`, `NotesRepo`,
`ServedIndex`) over a local bare remote seeded from `fixtures/read-view/`. Regenerate with
`npm run screenshots` (script: `apps/web/scripts/screenshots-read.ts`). Viewports are 390×844
(phone, device scale 2) and 1280×800 (desktop, scale 1). The theme is set the way a user sets it
(the saved setting in localStorage). Reduced motion is on. Headless Chromium reports zero
safe-area insets. All content is invented sample text from `fixtures/read-view/`.

To open the same notes in a browser yourself (`npm run dev:fixtures`), see
[`docs/run-read-view.md`](../../run-read-view.md).

| File                                    | Task         | Width  | Theme | Shows                                                                                                                                                                      |
| --------------------------------------- | ------------ | ------ | ----- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `4-person-390-light.png`                | 4.2          | 390px  | light | Person note: "Person · in Sample Garden (MOC)", aka and created line, tag chip, checklist, Linked from with journal snippets                                               |
| `4-person-390-sepia.png`                | 4.2          | 390px  | sepia | Person note: "Person · in Sample Garden (MOC)", aka and created line, tag chip, checklist, Linked from with journal snippets                                               |
| `4-person-390-dark.png`                 | 4.2          | 390px  | dark  | Person note: "Person · in Sample Garden (MOC)", aka and created line, tag chip, checklist, Linked from with journal snippets                                               |
| `4-person-1280-light.png`               | 4.2, 4.4     | 1280px | light | Person note: "Person · in Sample Garden (MOC)", aka and created line, tag chip, checklist, Linked from with journal snippets; outline column and backlinks beside the body |
| `4-person-1280-sepia.png`               | 4.2, 4.4     | 1280px | sepia | Person note: "Person · in Sample Garden (MOC)", aka and created line, tag chip, checklist, Linked from with journal snippets; outline column and backlinks beside the body |
| `4-person-1280-dark.png`                | 4.2, 4.4     | 1280px | dark  | Person note: "Person · in Sample Garden (MOC)", aka and created line, tag chip, checklist, Linked from with journal snippets; outline column and backlinks beside the body |
| `4-moc-390-light.png`                   | 4.2          | 390px  | light | MOC note: Notes · 5 as rows with type labels, disabled "Add a note to this map"                                                                                            |
| `4-moc-390-sepia.png`                   | 4.2          | 390px  | sepia | MOC note: Notes · 5 as rows with type labels, disabled "Add a note to this map"                                                                                            |
| `4-moc-390-dark.png`                    | 4.2          | 390px  | dark  | MOC note: Notes · 5 as rows with type labels, disabled "Add a note to this map"                                                                                            |
| `4-moc-1280-light.png`                  | 4.2, 4.4     | 1280px | light | MOC note: Notes · 5 as rows with type labels, disabled "Add a note to this map"; outline column and backlinks beside the body                                              |
| `4-moc-1280-sepia.png`                  | 4.2, 4.4     | 1280px | sepia | MOC note: Notes · 5 as rows with type labels, disabled "Add a note to this map"; outline column and backlinks beside the body                                              |
| `4-moc-1280-dark.png`                   | 4.2, 4.4     | 1280px | dark  | MOC note: Notes · 5 as rows with type labels, disabled "Add a note to this map"; outline column and backlinks beside the body                                              |
| `4-missing-link-390-light.png`          | 4.1/4.3      | 390px  | light | Note with missing links (dashed): table, TODO heading with tag chip and SCHEDULED date, DONE heading, quote, external link                                                 |
| `4-missing-link-390-sepia.png`          | 4.1/4.3      | 390px  | sepia | Note with missing links (dashed): table, TODO heading with tag chip and SCHEDULED date, DONE heading, quote, external link                                                 |
| `4-missing-link-390-dark.png`           | 4.1/4.3      | 390px  | dark  | Note with missing links (dashed): table, TODO heading with tag chip and SCHEDULED date, DONE heading, quote, external link                                                 |
| `4-missing-link-1280-light.png`         | 4.1/4.3, 4.4 | 1280px | light | Note with missing links (dashed): table, TODO heading with tag chip and SCHEDULED date, DONE heading, quote, external link; outline column and backlinks beside the body   |
| `4-missing-link-1280-sepia.png`         | 4.1/4.3, 4.4 | 1280px | sepia | Note with missing links (dashed): table, TODO heading with tag chip and SCHEDULED date, DONE heading, quote, external link; outline column and backlinks beside the body   |
| `4-missing-link-1280-dark.png`          | 4.1/4.3, 4.4 | 1280px | dark  | Note with missing links (dashed): table, TODO heading with tag chip and SCHEDULED date, DONE heading, quote, external link; outline column and backlinks beside the body   |
| `4.3-missing-link-sheet-390-light.png`  | 4.3          | 390px  | light | Missing roam: link sheet: "“Worm Bin” doesn't exist yet", Create and Choose a template disabled with the reason, Cancel                                                    |
| `4.3-missing-link-sheet-1280-light.png` | 4.3          | 1280px | light | Missing roam: link sheet: "“Worm Bin” doesn't exist yet", Create and Choose a template disabled with the reason, Cancel                                                    |
| `4.3-missing-link-sheet-390-dark.png`   | 4.3          | 390px  | dark  | Missing roam: link sheet: "“Worm Bin” doesn't exist yet", Create and Choose a template disabled with the reason, Cancel                                                    |
| `4.3-missing-link-sheet-1280-dark.png`  | 4.3          | 1280px | dark  | Missing roam: link sheet: "“Worm Bin” doesn't exist yet", Create and Choose a template disabled with the reason, Cancel                                                    |
