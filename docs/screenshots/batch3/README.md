# Batch 3 screenshots

These are **harness captures, not device captures**: Playwright Chromium (headless) against the
built app served by `vite preview`, regenerated with `npm run screenshots` (script:
`apps/web/scripts/screenshots.ts`). Viewports are 390×844 (phone), 820×1180 (iPad portrait) and
1280×800 (desktop); 390 and 820 are captured at device scale 2 (story pages at 1). The theme is set the way a user
sets it (the saved setting in localStorage), so the pre-paint script applies it. Reduced motion is
on so nothing is captured mid-animation. Headless Chromium reports zero safe-area insets, so the
notch and home-indicator padding is not visible here. All content is invented sample text.

| File                       | Task | Width  | Shows                                                                                                                                                                                                                         |
| -------------------------- | ---- | ------ | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `3.1-theme-390-light.png`  | 3.1  | 390px  | Theme setting (System / Light / Sepia / Dark) on More at 390px, light saved                                                                                                                                                   |
| `3.1-theme-390-sepia.png`  | 3.1  | 390px  | Theme setting (System / Light / Sepia / Dark) on More at 390px, sepia saved                                                                                                                                                   |
| `3.1-theme-390-dark.png`   | 3.1  | 390px  | Theme setting (System / Light / Sepia / Dark) on More at 390px, dark saved                                                                                                                                                    |
| `3.2-shell-390-light.png`  | 3.2  | 390px  | Navigation shell on Today at 390px, light: header with sync status, bottom tab bar, Add to today                                                                                                                              |
| `3.2-shell-390-sepia.png`  | 3.2  | 390px  | Navigation shell on Today at 390px, sepia: header with sync status, bottom tab bar, Add to today                                                                                                                              |
| `3.2-shell-390-dark.png`   | 3.2  | 390px  | Navigation shell on Today at 390px, dark: header with sync status, bottom tab bar, Add to today                                                                                                                               |
| `3.2-shell-820-light.png`  | 3.2  | 820px  | Navigation shell on Today at 820px, light: header with sync status, bottom tab bar, Add to today                                                                                                                              |
| `3.2-shell-820-sepia.png`  | 3.2  | 820px  | Navigation shell on Today at 820px, sepia: header with sync status, bottom tab bar, Add to today                                                                                                                              |
| `3.2-shell-820-dark.png`   | 3.2  | 820px  | Navigation shell on Today at 820px, dark: header with sync status, bottom tab bar, Add to today                                                                                                                               |
| `3.2-shell-1280-light.png` | 3.2  | 1280px | Navigation shell on Today at 1280px, light: sidebar (Today, Find, New note, More, Recent, sync status)                                                                                                                        |
| `3.2-shell-1280-sepia.png` | 3.2  | 1280px | Navigation shell on Today at 1280px, sepia: sidebar (Today, Find, New note, More, Recent, sync status)                                                                                                                        |
| `3.2-shell-1280-dark.png`  | 3.2  | 1280px | Navigation shell on Today at 1280px, dark: sidebar (Today, Find, New note, More, Recent, sync status)                                                                                                                         |
| `3.3-stories-light.png`    | 3.3  | 820px  | Story page, full length, light: status and org syntax colours on each background (for 3.5), status indicator, org sample, buttons, Read/Edit toggle, search field, chips, list rows, backlink rows, empty state, toast, sheet |
| `3.3-stories-sepia.png`    | 3.3  | 820px  | Story page, full length, sepia: status and org syntax colours on each background (for 3.5), status indicator, org sample, buttons, Read/Edit toggle, search field, chips, list rows, backlink rows, empty state, toast, sheet |
| `3.3-stories-dark.png`     | 3.3  | 820px  | Story page, full length, dark: status and org syntax colours on each background (for 3.5), status indicator, org sample, buttons, Read/Edit toggle, search field, chips, list rows, backlink rows, empty state, toast, sheet  |
