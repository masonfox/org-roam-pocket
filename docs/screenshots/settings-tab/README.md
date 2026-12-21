# Settings tab and sidebar title (OpenSpec `settings-tab-and-sidebar-title`)

Harness captures, not device captures: Playwright Chromium against the built app served by `vite preview`, with `/api` proxied to the real API over a temporary local remote seeded from fixtures. All text is invented sample text. Regenerate with `e2e/settings-tab-shots.spec.ts`:

```
# after (this branch)
ORP_SHOTS_DIR=docs/screenshots/settings-tab/after npx playwright test settings-tab-shots
# before (main): the same file, opening the old address
ORP_SHOTS_HASH='#/more' ORP_SHOTS_DIR=docs/screenshots/settings-tab/before npx playwright test settings-tab-shots
```

Every capture opens a **fresh browser context with empty storage**; the custom title ("Garden Notes") is set on the server first, so the captures that show it also show that a second device reads it from the server.

| Capture                           | Shows                                                                                               |
| --------------------------------- | --------------------------------------------------------------------------------------------------- |
| `before/tabbar-390-default.png`   | Main: the phone tab bar (Today, Find, New, Tasks, More with the three-line icon) on the More screen |
| `before/sidebar-1280-default.png` | Main: the sidebar at 1280px, titled "Notes", with More                                              |
| `after/tabbar-390-default.png`    | This change: the tab bar with Settings and a gear, on the Settings screen                           |
| `after/sidebar-1280-default.png`  | This change: the sidebar with no title set, "Notes", and Settings with a gear                       |
| `after/sidebar-1280-custom.png`   | This change: the sidebar titled "Garden Notes" (set on the server, read by this fresh context)      |
| `after/settings-field-390.png`    | This change: the Sidebar title field, Reset and hint on Settings at 390px                           |
| `after/settings-field-1280.png`   | This change: the same at 1280px, beside the sidebar that shows the title                            |

The tab bar is the same with or without a custom title (the title shows only in the sidebar, at 1024px and above), so there is one 390px capture each.

Earlier per-slice screenshot sets (batch3 to batch13, theme families) show the old More tab: they are dated records of those slices and are not regenerated.
