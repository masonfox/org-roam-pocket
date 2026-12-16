# Batch 9 screenshots (journal and Today)

These are **harness captures, not device captures**: Playwright Chromium (headless) against the
built app served by `vite preview`, with `/api` proxied (review proxy: reads and writes) to the
real API (`buildApp`, `NotesRepo`, `ServedIndex`, writes enabled) over a temporary local bare
remote seeded from `fixtures/read-view/` plus `fixtures/journal-days/` and deleted afterwards.
Regenerate with `npm run screenshots` (script: `apps/web/scripts/screenshots-today.ts`).

- **390×844** (scale 2, touch), **820×1180** (scale 2, no touch), **1280×800** (scale 1).
- The on-screen keyboard is **not** emulated in this set.
- The device clock is fixed to Monday 14 December 2026, 09:30 (the empty state: Wednesday
  16 December 2026, a day with no file).
- Offline is Playwright `setOffline(true)` after the page loaded.
- Nothing is written: the forms are opened and filled but never sent; the harness checks no
  write request was made and the remote's branch did not move. Animations are finished before
  each capture; reduced motion is on. The harness checks every visible control is at least
  44×44 px. All content is invented sample text.
- Tap count (390 px, touch): launch at `/` (Today), then 1 tap on "Add to today" (full width under the title): the "New topic for today" field has focus and a typed key lands in it (spec: at most two taps). The harness fails when it takes more.

| File                                   | Task | Width  | Theme | Shows                                                                                                                                                                   |
| -------------------------------------- | ---- | ------ | ----- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `9-today-phone-390-light.png`          | 9.2  | 390px  | light | Today (Monday 14 December 2026): title, day stepper, date input, "Open as note", the two topics in the read view with "Add under" each, "Add to today", recently edited |
| `9-today-phone-390-dark.png`           | 9.2  | 390px  | dark  | Today (Monday 14 December 2026): title, day stepper, date input, "Open as note", the two topics in the read view with "Add under" each, "Add to today", recently edited |
| `9-today-ipad-820-light.png`           | 9.2  | 820px  | light | Today (Monday 14 December 2026): title, day stepper, date input, "Open as note", the two topics in the read view with "Add under" each, "Add to today", recently edited |
| `9-today-ipad-820-dark.png`            | 9.2  | 820px  | dark  | Today (Monday 14 December 2026): title, day stepper, date input, "Open as note", the two topics in the read view with "Add under" each, "Add to today", recently edited |
| `9-today-desktop-1280-light.png`       | 9.2  | 1280px | light | Today (Monday 14 December 2026): title, day stepper, date input, "Open as note", the two topics in the read view with "Add under" each, "Add to today", recently edited |
| `9-today-desktop-1280-dark.png`        | 9.2  | 1280px | dark  | Today (Monday 14 December 2026): title, day stepper, date input, "Open as note", the two topics in the read view with "Add under" each, "Add to today", recently edited |
| `9-empty-today-phone-390-light.png`    | 9.2  | 390px  | light | Today on a day with no file (Wednesday 16 December 2026): "Nothing written today yet", the file it will create, "Start a topic" and "Open yesterday"                    |
| `9-empty-today-phone-390-dark.png`     | 9.2  | 390px  | dark  | Today on a day with no file (Wednesday 16 December 2026): "Nothing written today yet", the file it will create, "Start a topic" and "Open yesterday"                    |
| `9-empty-today-ipad-820-light.png`     | 9.2  | 820px  | light | Today on a day with no file (Wednesday 16 December 2026): "Nothing written today yet", the file it will create, "Start a topic" and "Open yesterday"                    |
| `9-empty-today-ipad-820-dark.png`      | 9.2  | 820px  | dark  | Today on a day with no file (Wednesday 16 December 2026): "Nothing written today yet", the file it will create, "Start a topic" and "Open yesterday"                    |
| `9-empty-today-desktop-1280-light.png` | 9.2  | 1280px | light | Today on a day with no file (Wednesday 16 December 2026): "Nothing written today yet", the file it will create, "Start a topic" and "Open yesterday"                    |
| `9-empty-today-desktop-1280-dark.png`  | 9.2  | 1280px | dark  | Today on a day with no file (Wednesday 16 December 2026): "Nothing written today yet", the file it will create, "Start a topic" and "Open yesterday"                    |
| `9-add-focused-phone-390-light.png`    | 9.2  | 390px  | light | "Add to today" tapped: the "New topic for today" field has focus, with "Text (optional)", Add and Cancel (the on-screen keyboard is not emulated)                       |
| `9-add-focused-phone-390-dark.png`     | 9.2  | 390px  | dark  | "Add to today" tapped: the "New topic for today" field has focus, with "Text (optional)", Add and Cancel (the on-screen keyboard is not emulated)                       |
| `9-add-focused-ipad-820-light.png`     | 9.2  | 820px  | light | "Add to today" tapped: the "New topic for today" field has focus, with "Text (optional)", Add and Cancel (the on-screen keyboard is not emulated)                       |
| `9-add-focused-ipad-820-dark.png`      | 9.2  | 820px  | dark  | "Add to today" tapped: the "New topic for today" field has focus, with "Text (optional)", Add and Cancel (the on-screen keyboard is not emulated)                       |
| `9-add-focused-desktop-1280-light.png` | 9.2  | 1280px | light | "Add to today" tapped: the "New topic for today" field has focus, with "Text (optional)", Add and Cancel (the on-screen keyboard is not emulated)                       |
| `9-add-focused-desktop-1280-dark.png`  | 9.2  | 1280px | dark  | "Add to today" tapped: the "New topic for today" field has focus, with "Text (optional)", Add and Cancel (the on-screen keyboard is not emulated)                       |
| `9-add-under-phone-390-light.png`      | 9.2  | 390px  | light | "Add under" tapped on the topic "Frost": its field opens below the topic (after the "Beds" subheading, where the text will go), with focus                              |
| `9-add-under-phone-390-dark.png`       | 9.2  | 390px  | dark  | "Add under" tapped on the topic "Frost": its field opens below the topic (after the "Beds" subheading, where the text will go), with focus                              |
| `9-add-under-ipad-820-light.png`       | 9.2  | 820px  | light | "Add under" tapped on the topic "Frost": its field opens below the topic (after the "Beds" subheading, where the text will go), with focus                              |
| `9-add-under-ipad-820-dark.png`        | 9.2  | 820px  | dark  | "Add under" tapped on the topic "Frost": its field opens below the topic (after the "Beds" subheading, where the text will go), with focus                              |
| `9-add-under-desktop-1280-light.png`   | 9.2  | 1280px | light | "Add under" tapped on the topic "Frost": its field opens below the topic (after the "Beds" subheading, where the text will go), with focus                              |
| `9-add-under-desktop-1280-dark.png`    | 9.2  | 1280px | dark  | "Add under" tapped on the topic "Frost": its field opens below the topic (after the "Beds" subheading, where the text will go), with focus                              |
| `9-past-date-phone-390-light.png`      | 9.2  | 390px  | light | A past date picked with the date input (Friday 11 December 2026, a day whose file has a UUID ID): its title, its topic in the read view, "Add a topic"                  |
| `9-past-date-phone-390-dark.png`       | 9.2  | 390px  | dark  | A past date picked with the date input (Friday 11 December 2026, a day whose file has a UUID ID): its title, its topic in the read view, "Add a topic"                  |
| `9-past-date-ipad-820-light.png`       | 9.2  | 820px  | light | A past date picked with the date input (Friday 11 December 2026, a day whose file has a UUID ID): its title, its topic in the read view, "Add a topic"                  |
| `9-past-date-ipad-820-dark.png`        | 9.2  | 820px  | dark  | A past date picked with the date input (Friday 11 December 2026, a day whose file has a UUID ID): its title, its topic in the read view, "Add a topic"                  |
| `9-past-date-desktop-1280-light.png`   | 9.2  | 1280px | light | A past date picked with the date input (Friday 11 December 2026, a day whose file has a UUID ID): its title, its topic in the read view, "Add a topic"                  |
| `9-past-date-desktop-1280-dark.png`    | 9.2  | 1280px | dark  | A past date picked with the date input (Friday 11 December 2026, a day whose file has a UUID ID): its title, its topic in the read view, "Add a topic"                  |
| `9-offline-phone-390-light.png`        | 9.2  | 390px  | light | Today with the device offline: the day still reads, "Add to today" and "Add under" disabled, and "Adding to the journal needs a connection"                             |
| `9-offline-phone-390-dark.png`         | 9.2  | 390px  | dark  | Today with the device offline: the day still reads, "Add to today" and "Add under" disabled, and "Adding to the journal needs a connection"                             |
| `9-offline-ipad-820-light.png`         | 9.2  | 820px  | light | Today with the device offline: the day still reads, "Add to today" and "Add under" disabled, and "Adding to the journal needs a connection"                             |
| `9-offline-ipad-820-dark.png`          | 9.2  | 820px  | dark  | Today with the device offline: the day still reads, "Add to today" and "Add under" disabled, and "Adding to the journal needs a connection"                             |
| `9-offline-desktop-1280-light.png`     | 9.2  | 1280px | light | Today with the device offline: the day still reads, "Add to today" and "Add under" disabled, and "Adding to the journal needs a connection"                             |
| `9-offline-desktop-1280-dark.png`      | 9.2  | 1280px | dark  | Today with the device offline: the day still reads, "Add to today" and "Add under" disabled, and "Adding to the journal needs a connection"                             |
