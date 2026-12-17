# Batch 11 screenshots (offline cache and queue)

These are **harness captures, not device captures**: Playwright Chromium (headless) against the
built app (with its service worker) served by `vite preview`, with `/api` proxied (review proxy)
to the real API (`buildApp`, `NotesRepo`, `ServedIndex`, writes enabled) over a temporary local
bare remote seeded from `fixtures/read-view/` and `fixtures/journal-days/` and deleted afterwards.
Regenerate with `npm run screenshots` (script: `apps/web/scripts/screenshots-offline.ts`).

- **390×844** (scale 2, touch), **820×1180** (scale 2, no touch), **1280×800** (scale 1).
- The device clock is fixed to 14 December 2026, 09:30.
- Each capture is a fresh browser: the app is opened online once (the service worker installs,
  the device copy of the notes is made), then the network is switched off and the state is made
  as a person would. The failed flush is made with the temporary remote refusing pushes.
- Animations are finished before each capture; reduced motion is on. The harness checks every
  visible control is at least 44×44 px. All content is invented sample text.

| File                                     | Task | Width  | Theme | Shows                                                                                                                                                                                                                                                                                           |
| ---------------------------------------- | ---- | ------ | ----- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `11-today-queued-phone-390-light.png`    | 11.2 | 390px  | light | Today offline with two queued entries: the sentence "Offline. Reading from cache; new journal text is queued." and "Editing needs a connection.", the pencils disabled, a subtopic under Frost marked "queued · under Frost", a new topic at the end marked "queued", and the status "2 queued" |
| `11-today-queued-phone-390-dark.png`     | 11.2 | 390px  | dark  | Today offline with two queued entries: the sentence "Offline. Reading from cache; new journal text is queued." and "Editing needs a connection.", the pencils disabled, a subtopic under Frost marked "queued · under Frost", a new topic at the end marked "queued", and the status "2 queued" |
| `11-today-queued-ipad-820-light.png`     | 11.2 | 820px  | light | Today offline with two queued entries: the sentence "Offline. Reading from cache; new journal text is queued." and "Editing needs a connection.", the pencils disabled, a subtopic under Frost marked "queued · under Frost", a new topic at the end marked "queued", and the status "2 queued" |
| `11-today-queued-ipad-820-dark.png`      | 11.2 | 820px  | dark  | Today offline with two queued entries: the sentence "Offline. Reading from cache; new journal text is queued." and "Editing needs a connection.", the pencils disabled, a subtopic under Frost marked "queued · under Frost", a new topic at the end marked "queued", and the status "2 queued" |
| `11-today-queued-desktop-1280-light.png` | 11.2 | 1280px | light | Today offline with two queued entries: the sentence "Offline. Reading from cache; new journal text is queued." and "Editing needs a connection.", the pencils disabled, a subtopic under Frost marked "queued · under Frost", a new topic at the end marked "queued", and the status "2 queued" |
| `11-today-queued-desktop-1280-dark.png`  | 11.2 | 1280px | dark  | Today offline with two queued entries: the sentence "Offline. Reading from cache; new journal text is queued." and "Editing needs a connection.", the pencils disabled, a subtopic under Frost marked "queued · under Frost", a new topic at the end marked "queued", and the status "2 queued" |
