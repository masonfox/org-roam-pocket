# Today view redesign (rows, header, nesting)

Approved by Mason, 2026-12-20 (mockups `1-rows-header.html`, `2-nesting-T2.html`).
Code: `components/IconButton.tsx` (`RowActions`, `RowAction`),
`journal/DayNav.tsx`. Checks: `apps/web/e2e/today-rows.spec.ts`.

**Superseded in part, 2026-12-21:** Today no longer has its own heading styles
(the `[data-today]` rows, the 34 px gutter, 56 px rows, +6 px indent and the
`--today-*` tokens are gone). Headings, stars, indent, spacing and body text
come from the note view's rules, so the same org text looks the same in both;
`e2e/today-rows.spec.ts` has a parity test. The stars use `--org-star`, set to
the orange below in the pocket themes. The row controls, header and composers
below still stand.

- **Rows (superseded).** Every heading is one row, at least 56 px tall. The marker gutter is
  a fixed 34 px (tightened from 48 px after the device check; mockup
  `3-gutter.html` variant B; it just fits `***`), so `*`, `**` and `***` titles start at one x per level (+6 px
  per level). The title wraps and never runs under the controls.
- **Row controls.** Edit (pencil) and add-child (indent arrow) are ghost icons
  at 55% opacity in a fixed right-hand column, each 44 by 44 px with a 4 px gap.
- **Header.** The date pill (‹ Sat 19 · Today · Mon 21 ›) is on the left; the
  calendar (jump to date) and the note icon are on the right, 44 px, same ghost
  style. The sync dot and the note icon's meaning are unchanged.
- **Bottom.** The quick-add field with its round + stays the only top-level add.
- **Nesting (superseded).** Indent alone shows depth (+6 px per level). There is no rail,
  no tint and no hairlines (removed after the device check): every level has the
  same background, the same size and the same text color (`--today-text`).
  The markers stay orange (`--today-marker`).
- **Colors (markers only now: `--org-star`).** Pocket dark: markers #d9743a.
  Light and sepia use a darker orange (#b4501c) for the markers; every themed
  family sets `--org-star` from its own palette. Heading text is `ink` in every
  view (the tan `#d9c8a5` text is gone). The old sizes and spacing quoted under
  "Rows" and "Nesting" are history, not rules.

## Contrast notes (not changed, flagged)

Ghost icons at 55% opacity measure 2.2:1 (light), 2.3:1 (sepia), 2.9:1 (dark)
against the ground, below the 3:1 non-text guideline; the spec asks for about
55%. Judge it on a real device.

Screenshots (390 px, 2x): `docs/screenshots/today-redesign/`. Regenerate with
`TODAY_SHOTS=1 npx playwright test e2e/today-rows.spec.ts` (from `apps/web`).
