# A tap on Quick Add's "Add" must land (t_80406b62)

Bug fix, user-facing. The intermittent `e2e/date-picker.spec.ts` failure "picking a day without a
file" (Pixel 7 Chromium) was an app bug: the composer dock moved while a tap on Add was in flight,
so the tap did nothing and the text stayed in the composer.

## Causes (captured before the fix)

1. On touch, focus moves after `pointerup`; the dock dropped 45 px before the click.
2. The 53 px lift lived in the lazy toolbar chunk, so the dock jumped up when the chunk arrived.

## Decisions

- A blur outside a press drops the dock one task later, after that tap's click.
- Today lifts the dock as soon as the field has the focus; `liftOntoBar` moves into the entry
  chunk, with its own bundle allowance (`apps/web/e2e/bundle-allowances/dock-lift.json`).
- No retry or timeout added or raised.
- Quick Add's dock staying visible during Move is present on main and not changed here
  (follow-up t_a49762fe).

## Acceptance criteria

- AC1: A tap on Add still lands when the field's blur arrives after `pointerup`.
- AC2: Add does not move when the toolbar chunk arrives after the field has the focus.
- AC3: The dock is lifted while the field has the focus, with or without the toolbar loaded.
- AC4: The flaky test passes on repeated runs.

## Test plan

| AC | Verification |
| --- | --- |
| AC1 | `TodayScreen.composer.test.tsx`: "a tap on Add keeps the dock still when its blur comes late, after pointerup" |
| AC2 | `e2e/composer-toolbar.spec.ts`: "phone: Add does not move when the toolbar arrives after the field has the focus" |
| AC3 | `TodayScreen.dockLift.test.tsx` and `dock-lift.test.tsx` |
| AC4 | `--repeat-each 150` of the test on the Mac mini: 32 of 150 failed on main (1f0bc14), 0 of 150 with the fix (8359f51e) |

Not verified: a real iOS or Android device.
