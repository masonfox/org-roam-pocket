# Theme picker, before and after (theme-families slice 2)

Harness captures of the More tab (Chromium, fixture notes only; not device captures), made with
`ORP_SHOTS_DIR=<dir> npx playwright test theme-picker-shots` in `apps/web`.

- `before/`: main at 0.2.8, one four-way control (System, Light, Sepia, Dark). Light, Sepia and Dark saved.
- `after/`: this change. Appearance (System, Light, Dark) plus the Theme tiles (Pocket, Sepia (light only)).
  `more-*-sepia-dark.png` is the Sepia family with Dark in effect: the page shows pocket Dark and both tiles preview Dark.

Widths: 390 px (phone, full page at 2x) and 1280 px (desktop).
