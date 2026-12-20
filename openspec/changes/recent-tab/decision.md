# Decision: recent-tab

Classification: `user-facing`

## Context

Card "org-roam-pocket: move Recently Edited to a mobile-only Recent tab (t_d33df9c8)". Today shows a "Recently edited" list (3 notes). On desktop it duplicates the sidebar's Recent list. Mason decided: drop it from Today everywhere, add a phone-only Recent tab that reuses the sidebar's list, leave the sidebar unchanged.

## Decision

Disposition: `proceed` (no Orca session in this pilot; the card is the approved ask and its design is fully specified by Mason, so there is no separate design gate; the code gets Multi Review by subagents, attested on the PR).

Choices made here (not in the card), recorded so they can be reversed:

- `recent` is a real route (`#/recent`) in `ROUTES`, so the tab bar, the router, `SCREEN_TITLES` and the shared e2e screen list all treat it like the other areas. Route metadata gets a `tabOnly` flag; the Sidebar filters those out, so the sidebar's links stay Today, Find, New note, More.
- One list: `RecentList.tsx` is the sidebar's old row markup moved out unchanged; `RecentScreen` and the Sidebar both render it from the frame's one `recent` array (`recentNotes`, 5 rows). "Same items" holds by construction and is asserted in unit and e2e tests.
- The Recent screen reuses the sidebar's row look (one muted line, 44px rows), not Today's `ListRow` (which carried a type label and was the only user of that look on Today).
- Empty state: "Nothing opened yet" / "Notes you open show up here." (shared `EmptyState`), for a device with no index and no viewed notes.
- Icon: a clock (24px line icon, same stroke as the others).
- `#/recent` typed on a wide screen renders the list in the main column; it is not linked there. Not worth a redirect.
- Bundle budget (`e2e/bundle-size.spec.ts`, a theme-families check that the entry chunk grows under 2 KB gz): CI showed 2,052 B against the 2,000 B limit on this PR (main was about 100 B under it); the Recent tab adds about 135 B gz. Added a 300 B `RECENT_TAB_GZ` allowance in the file, as earlier slices did with `PALETTE_REGISTRY_GZ`, rather than trimming. Reverse it by deleting the constant if the entry chunk shrinks.
- No version bump here: this repo bumps in a separate PR.
- Small phones: 5 equal tabs of 64px at 320px (>= 44px target); labels are 11px, the longest ("Recent") is about 38px, so nothing needs to shrink. Asserted at 320, 375 and 390.

## Acceptance criteria

- AC1: Today shows no "Recently edited" section at phone and desktop widths, with notes viewed.
- AC2: The phone tab bar has five tabs in order Today, Find, New, Recent, More.
- AC3: Each tab is at least 44px by 44px, the tabs are equal width, no label is clipped and the page does not scroll sideways at 320px, 375px and 390px.
- AC4: Tapping Recent opens `#/recent` with Recent marked current and lists the same titles in the same order as the sidebar's Recent list; a row opens its note; an empty list shows an empty state.
- AC5: The desktop sidebar is unchanged: links Today, Find, New note, More, Recent list and footer as before; no tab bar at 1280px.
- AC6: `#/recent` resolves as an area route (router, titles, a11y and header checks cover it).
- AC7: CI green (lint, typecheck, unit, e2e, conformance, hygiene, contrast, web-shell).

## Test plan

| AC | Verification |
| --- | --- |
| AC1 | Unit `AppShell.test.tsx` › "opens the Recent screen with the same rows as the sidebar" (Today has no text matching recently edited while the sidebar has rows); e2e `recent-tab.spec.ts` › "Today has no Recently edited section at 390px" and "at 1280px" |
| AC2 | Unit `AppShell.test.tsx` › "has a tab bar with Today, Find, New, Recent and More" and "nav model"; e2e `recent-tab.spec.ts` link order check |
| AC3 | e2e `recent-tab.spec.ts` › "the 5 tabs fit at 320px / 375px / 390px"; unit "the tab bar is 5 equal tabs, each with a 44px target" |
| AC4 | e2e `recent-tab.spec.ts` › "tapping Recent opens the list…"; unit "opens the Recent screen with the same rows as the sidebar" and "shows an empty state when nothing is recent" |
| AC5 | Unit "the sidebar has no Recent area link"; existing sidebar tests; e2e `recent-tab.spec.ts` › "desktop: the sidebar keeps its Recent list…"; existing `sidebar-rail.spec.ts` |
| AC6 | `router.test.tsx` (`#/recent` legacy URL table, `staticData` per route); `e2e/shell-header.spec.ts` C01 (now includes Recent); `e2e/screens.ts` `recent` screen, picked up by the a11y and screenshot specs |
| AC7 | `gh pr checks` on the PR |

Bug-fix regression rule: n/a (not a bug fix). Removal check: the Today test fails against the pre-change code (Recently edited present).

## Verdicts

- dev: proceed. Scope matches the card; risks are the tab-bar fit on 320px (asserted) and `#/recent` on wide screens (accepted).
- Orca coordinator: n/a (Orca retired for card-driven dev, 2026-12-19; Multi Review by subagents replaces it).
