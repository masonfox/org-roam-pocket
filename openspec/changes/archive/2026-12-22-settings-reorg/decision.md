# Decision: settings-reorg

Classification: `user-facing` (layout and navigation of the Settings screen; Mason approved the mockup on 2026-12-22, card t_72c012fe)

## Context

Appearance comes first on Settings and its eleven tiles push Sync below the fold on a phone.

## Decisions

Fixed by the card (approved design). The dev bot checked them against the code and specs and found no contradiction. There is no second coordinator in the Orca-free path, so the recorded verdict is the card's decisions plus that check. Disposition: `proceed`.

1. Three stacked layers: L1 tiles and this change; L2 phone root and sub-screens; L3 desktop layout. Each has its own PR and ticks its own tasks.
2. Phone root order: status card, then Display (Appearance, Sidebar title), Data (Sync details, Offline copy), About (Version). Appearance's row reads "<Family> · <System|Light|Dark>".
3. Phone sub-screens are routes `#/settings/{appearance,sidebar,sync,offline}`; `#/settings` and `#/more` behave as before; unknown sub-routes show the root.
4. Sidebar title and Offline sub-screens reuse today's controls with unchanged behaviour.
5. Wide breakpoint is 1024px (`lg`), where the sidebar rail shows. There Settings is one page with a sticky section nav. `#/settings/about` is a section address only there; below 1024px it is an unknown sub-route and shows the root.
6. The mockup is a layout reference only. Components, tokens and copy come from the app ("Sepia (light only)" stays; no invented "Light only" caption).
7. L1 departure from the mockup: the checkmark sits on the preview's corner, not beside the label. At three columns a tile is about 111px wide, and a mark in the label row would wrap "Catppuccin" or "Tokyo Night" only while selected.
8. L1: `grid-auto-rows: 1fr` gives every tile one height, so captions and two-line labels cannot misalign rows. A column is never narrower than 5rem, so at 200% text the grid drops to two columns at 390px.
9. L1 departure from the mockup: tile names are centred, with 6px between tiles and 2px inside them. At 320px "Catppuccin" is 82px wide at 15px text and at 390px 165px at 200% text; wider padding broke the word in two.
10. L1: each tile is `h-full`. Without it WebKit (Safari, iPhone) shrank a tile to its content once selecting it added the mark.

11. L3: choosing a section in the nav scrolls and focuses it without changing the address or adding a history entry (a route change would remount the page). `#/settings/<section>` still opens on that section.
12. L3: the desktop Sync section shows the phone card's reasons (writes disabled, offline, queued, conflict, not synced with no error text) and no Status row, which its header already is. Sync now is disabled offline.
13. L3: the columns follow the width of the content column, not the window. Where large text leaves it narrower than 42rem, the nav is a row above the page and does not stick.

## Acceptance criteria

- AC1: Theme tiles are three per row below 1024px and four at 1024px and above, at the default text size.
- AC2: The picker stays one radio group named "Theme" with the same names, order, checked state, arrow-key behaviour, `tile-preview-<id>` ids and previews following Appearance.
- AC3: The selected tile has a checkmark and a 2px outline; every tile is at least 44px by 44px; all tiles have equal height, selection changes no size, and no label is clipped or overflows at 100% or 200% text, down to 320px.
- AC4: In the Appearance section the order is control, tiles, explanatory note; in L1 the rest of Settings is unchanged.
- AC5: The phone root shows the status card, Display, Data and About in that order, with the current values on the rows.
- AC6: The status card surfaces conflict, not synced, queued, offline and the writes-disabled reason when not Saved; offline disables Sync now.
- AC7: The four sub-routes open with a back link and the tab bar; browser Back works; `#/settings` and `#/more` are unchanged; an unknown sub-route shows the root.
- AC8: Sidebar title and Offline behave as before; Sync details shows dashes while loading and wraps a long last error.
- AC9: At 1024px and above Settings is one page with the sticky section nav, the Sync header, two-column details, the inline Appearance control, the inline Sidebar field and Offline and About on one row.
- AC10: `#/settings/<section>` at 1024px and above scrolls to and focuses the section, without animation under reduced motion.
- AC11: Keyboard order follows visual order, every control keeps its accessible name, and axe is clean at 390px and 1280px in Light and Dark.
- AC12: Each layer has real before and after captures in Light and Dark at 390px and 1280px, including the states that apply to it.
- AC13: Each layer's PR is green on its head and bumps the version.

## Test plan

| AC | Verification |
|---|---|
| AC1 | `e2e/theme-picker.spec.ts` "tiles are three across on a phone and four on a desktop" (320, 390, 820, 1023, 1024, 1280). |
| AC2 | `ThemeSwitcher.test.tsx` "theme family tiles" group (unchanged); `e2e/theme-picker.spec.ts`, `theme-families.spec.ts` "Settings with the picker". |
| AC3 | `e2e/theme-picker.spec.ts` "tiles keep one height, whole labels and 44px targets" (100% and 200% text, 320 and 390), "the checkmark sits on the selected tile's preview" and "iPhone WebKit: selecting tiles changes no tile size"; `ThemeSwitcher.test.tsx` "marks the selected tile with a checkmark"; captures `docs/screenshots/settings-reorg/l1/`. |
| AC4 | `SettingsScreen.test.tsx` "Appearance reads control, tiles, then the note". |
| AC5 | L2: `SettingsScreen.test.tsx` "phone root lists the card and groups in order"; capture `l2/`. |
| AC6 | L2: `SettingsScreen.test.tsx` "the status card says why it is not Saved" and "offline disables Sync now"; captures `l2/`. |
| AC7 | L2: `router.test.tsx` settings sub-routes; `e2e/settings-reorg.spec.ts` "drill in, back link and browser Back". |
| AC8 | L2: the existing `SettingsScreen.test.tsx` Sidebar title and Offline tests on the sub-screens, plus "Sync details shows dashes while loading and wraps a long error". |
| AC9 | L3: `e2e/settings-reorg.spec.ts` "one page on a desktop"; capture `l3/`. |
| AC10 | L3: `e2e/settings-reorg.spec.ts` "section address scrolls and focuses". |
| AC11 | L1: `e2e/theme-picker.spec.ts` axe run in Light, Sepia and Dark; `e2e/a11y.spec.ts` (L2 adds the sub-screens); `e2e/settings-reorg.spec.ts` "the desktop page is axe clean in Light and Dark" (L3). |
| AC12 | `e2e/settings-reorg-shots.spec.ts` (L1), `settings-reorg-phone-shots.spec.ts` (L2) and `settings-reorg-desktop-shots.spec.ts` (L3) with `ORP_SHOTS_DIR`, run on the base build (before) and the branch (after). |
| AC13 | `gh pr checks` on the exact head; root `package.json` version. |
