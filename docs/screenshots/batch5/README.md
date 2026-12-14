# Batch 5 screenshots (Find)

These are **harness captures, not device captures**: Playwright Chromium (headless) against the
built app served by `vite preview`, with `/api` proxied to the real API (`buildApp`, `NotesRepo`,
`ServedIndex`, an in-memory SQLite FTS5 store) over a local bare remote seeded from
`fixtures/read-view/`. Regenerate with `npm run screenshots` (script:
`apps/web/scripts/screenshots-find.ts`). Viewports are 390×844 (phone, device scale 2) and
1280×800 (desktop, scale 1). The clock is fixed at 2026-12-14 09:30 and three notes are marked
as opened on this device (Recent dates). The theme is set the way a user sets it (the saved
setting in localStorage). Reduced motion is on. All content is invented sample text from
`fixtures/read-view/`.

To try the same searches in a browser yourself (`npm run dev:fixtures`), see the "Search"
section of [`docs/run-read-view.md`](../../run-read-view.md).

| File                                | Task | Width  | Theme | Shows                                                                                                                                          |
| ----------------------------------- | ---- | ------ | ----- | ---------------------------------------------------------------------------------------------------------------------------------------------- |
| `5.3-find-recent-390-light.png`     | 5.3  | 390px  | light | Find on open: field focused, Titles selected, chips with counts in one row, Recent with "<relative date> · <n> backlinks" (a MOC: "<n> notes") |
| `5.3-find-recent-390-dark.png`      | 5.3  | 390px  | dark  | Find on open: field focused, Titles selected, chips with counts in one row, Recent with "<relative date> · <n> backlinks" (a MOC: "<n> notes") |
| `5.3-find-recent-1280-light.png`    | 5.3  | 1280px | light | Find on open: field focused, Titles selected, chips with counts in one row, Recent with "<relative date> · <n> backlinks" (a MOC: "<n> notes") |
| `5.3-find-recent-1280-dark.png`     | 5.3  | 1280px | dark  | Find on open: field focused, Titles selected, chips with counts in one row, Recent with "<relative date> · <n> backlinks" (a MOC: "<n> notes") |
| `5.3-find-titles-390-light.png`     | 5.3  | 390px  | light | Titles results for "sample": prefix match first, then word-start matches; chip counts follow the query                                         |
| `5.3-find-titles-390-dark.png`      | 5.3  | 390px  | dark  | Titles results for "sample": prefix match first, then word-start matches; chip counts follow the query                                         |
| `5.3-find-titles-1280-light.png`    | 5.3  | 1280px | light | Titles results for "sample": prefix match first, then word-start matches; chip counts follow the query                                         |
| `5.3-find-titles-1280-dark.png`     | 5.3  | 1280px | dark  | Titles results for "sample": prefix match first, then word-start matches; chip counts follow the query                                         |
| `5.3-find-full-text-390-light.png`  | 5.3  | 390px  | light | Full text for "roadmap": "2 notes", groups with type label and title, snippets with the matched word marked, heading name over a heading hit   |
| `5.3-find-full-text-390-dark.png`   | 5.3  | 390px  | dark  | Full text for "roadmap": "2 notes", groups with type label and title, snippets with the matched word marked, heading name over a heading hit   |
| `5.3-find-full-text-1280-light.png` | 5.3  | 1280px | light | Full text for "roadmap": "2 notes", groups with type label and title, snippets with the matched word marked, heading name over a heading hit   |
| `5.3-find-full-text-1280-dark.png`  | 5.3  | 1280px | dark  | Full text for "roadmap": "2 notes", groups with type label and title, snippets with the matched word marked, heading name over a heading hit   |
| `5.3-find-no-result-390-light.png`  | 5.3  | 390px  | light | No title match for "worm bin": the sentence, "Search full text for …" and the disabled "Create note …" with its reason                         |
| `5.3-find-no-result-390-dark.png`   | 5.3  | 390px  | dark  | No title match for "worm bin": the sentence, "Search full text for …" and the disabled "Create note …" with its reason                         |
| `5.3-find-no-result-1280-light.png` | 5.3  | 1280px | light | No title match for "worm bin": the sentence, "Search full text for …" and the disabled "Create note …" with its reason                         |
| `5.3-find-no-result-1280-dark.png`  | 5.3  | 1280px | dark  | No title match for "worm bin": the sentence, "Search full text for …" and the disabled "Create note …" with its reason                         |
