# Batch 3 screenshots

These are **harness captures, not device captures**: Playwright Chromium (headless) against the
built app served by `vite preview`, regenerated with `npm run screenshots` (script:
`apps/web/scripts/screenshots.ts`). Viewports are 390×844 (phone), 820×1180 (iPad portrait) and
1280×800 (desktop); 390 and 820 are captured at device scale 2. The theme is set the way a user
sets it (the saved setting in localStorage), so the pre-paint script applies it. Reduced motion is
on so nothing is captured mid-animation. Headless Chromium reports zero safe-area insets, so the
notch and home-indicator padding is not visible here. All content is invented sample text.

| File                      | Task | Width | Shows                                                                     |
| ------------------------- | ---- | ----- | ------------------------------------------------------------------------- |
| `3.1-theme-390-light.png` | 3.1  | 390px | Theme setting (System / Light / Sepia / Dark) at 390px, light theme saved |
| `3.1-theme-390-sepia.png` | 3.1  | 390px | Theme setting (System / Light / Sepia / Dark) at 390px, sepia theme saved |
| `3.1-theme-390-dark.png`  | 3.1  | 390px | Theme setting (System / Light / Sepia / Dark) at 390px, dark theme saved  |
