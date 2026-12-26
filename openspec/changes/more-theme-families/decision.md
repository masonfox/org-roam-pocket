# Decision: more-theme-families

Classification: `user-facing`. Card: t_1b99fe36. Scope and theme defaults were decided on the card; disposition `proceed`.

## Mapping decisions (dev)

- Values are published ones. Tokens nudged for the floor are listed in `floorLifted`: Kanagawa Lotus and Material Lighter, each saved, queued and conflict. The other seven halves lift nothing.
- Kanagawa muted is springViolet1 / lotusViolet2 (the theme's `special`), not `fg_dim`, so muted stays distinct from ink.
- Material uses the published Blue as accent (not the Accent Color, which reads at about 2:1 as link text on Lighter), and its Lighter/Oceanic `Text` value as muted. White on-accent in Lighter.
- Material Lighter is pale by design: muted text and tags are about 2.4:1. Allowed by the themed-palette floor.
- Flexoki Dark uses `ui-2` for borders, because `ui` is the sunken ground.
- OLED sits in the floor tier like every generated half; its Pocket Dark foregrounds are pinned by a test.
- A missing half falls back to pocket's theme of the same half, so Sepia is unchanged (pocket Dark) and OLED shows pocket Light.

## Acceptance criteria

- AC1: The picker offers 16 families; the five new ones are selectable and the choice survives a reload.
- AC2: Theme and Appearance apply before first paint, including Sepia in Dark and OLED in Light.
- AC3: OLED is `#000000` with Pocket Dark foregrounds and differs from Modus Vivendi.
- AC4: `npm run contrast` passes with every new block in a tier; lifted tokens are recorded.
- AC5: The picker keeps one tile height, whole labels and 44px targets at 320, 390 and 1280px, also at 200% text.
- AC6: `docs/themes.md` matches the shipped list and counts.

## Test plan

| AC | Verification |
| --- | --- |
| AC1 | `ThemeSwitcher.test.tsx` (16 names in order, OLED persists); e2e `theme-families.spec.ts` (every new half), `theme-picker.spec.ts` (OLED reload) |
| AC2 | `theme.test.ts` and `prepaint.test.ts` (resolution and parity over every family); e2e `theme-picker.spec.ts` no-flash cases with scripts blocked |
| AC3 | `palette-floor-lifted.test.ts` OLED case; screenshots |
| AC4 | `npm run contrast`; `contrast.test.ts`; `palette-floor-lifted.test.ts` |
| AC5 | e2e `theme-picker.spec.ts` tile geometry cases |
| AC6 | Manual: compare the table and counts with `themes.generated.ts` |
