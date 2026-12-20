# Today view redesign (rows, header, nesting T2)

Approved by Mason, 2026-12-20 (mockups `1-rows-header.html`, `2-nesting-T2.html`).
Code: `apps/web/src/app.css` (`[data-today]` rows), `components/IconButton.tsx`
(`RowActions`, `RowAction`), `journal/DayNav.tsx`, `styles/tokens.css`
(`--today-*`). Checks: `apps/web/e2e/today-rows.spec.ts`.

- **Rows.** Every heading is one row, at least 56 px tall. The marker gutter is
  a fixed 34 px (tightened from 48 px after the device check; mockup
  `3-gutter.html` variant B; it just fits `***`), so `*`, `**` and `***` titles start at one x per level (+6 px
  per level). The title wraps and never runs under the controls.
- **Row controls.** Edit (pencil) and add-child (indent arrow) are ghost icons
  at 55% opacity in a fixed right-hand column, each 44 by 44 px with a 4 px gap.
- **Header.** The date pill (‹ Sat 19 · Today · Mon 21 ›) is on the left; the
  calendar (jump to date) and the note icon are on the right, 44 px, same ghost
  style. The sync dot and the note icon's meaning are unchanged.
- **Bottom.** The quick-add field with its round + stays the only top-level add.
- **Nesting (T2).** One 3 px rail (`--today-rail`, 80% opacity) per top-level
  group spanning the parent and all descendants. Levels 2 and 3 (and deeper)
  share one tint (`--today-tint`) with hairlines (`--today-hair`). Every level is
  one size; the top line is `--today-top`, all lower levels `--today-low`.
- **Colors.** Pocket dark uses the mockup's exact values (#d9743a, #1a1d24,
  #21252c, #d9c8a5, #b3a68a). Light and sepia use a darker orange (#b4501c);
  every themed family derives the tokens from its own palette.

## Contrast notes (not changed, flagged)

Ghost icons at 55% opacity measure 2.2:1 (light), 2.3:1 (sepia), 2.9:1 (dark)
against the ground, below the 3:1 non-text guideline; the spec asks for about
55%. The rail at 80% is 4.0:1 on dark. Judge both on a real device.

Screenshots (390 px, 2x): `docs/screenshots/today-redesign/`. Regenerate with
`TODAY_SHOTS=1 npx playwright test e2e/today-rows.spec.ts` (from `apps/web`).
