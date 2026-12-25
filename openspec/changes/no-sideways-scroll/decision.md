# Keep the page from scrolling sideways (t_1099a318)

Bug fix, user-facing. Mason saw the installed iOS app pan left and right.

## Acceptance criteria

- AC1: On a touch device every focusable text field computes to 16px or more at
  the default text size, and still grows with the user's text size.
- AC2: A long unbroken string in a heading, paragraph, list, link or row title
  wraps; it does not widen the page. Code blocks and tables keep their own
  horizontal scrollers.
- AC3: Pinch zoom stays enabled, and nothing hides overflow on `html` or `body`.

## Test plan

| AC | Verification |
| --- | --- |
| AC1 | `e2e/no-sideways-scroll.spec.ts` (WebKit, 390px): computed size of every field on each screen is 16px or more. |
| AC2 | Same spec: the long string is put in each text node in turn; document and dialog overflow stay 0. |
| AC3 | Diff review: `index.html` viewport unchanged; no `overflow-x` rule added. |

Manual, on an iPhone (Mason): tap a field, close the keyboard, swipe sideways;
the page does not move.

## Decisions

- The zoom cause is likely, not confirmed on a device. The long-text cause is
  confirmed by measurement.
- The 16px floor also applies when the user's text size is below the default,
  because a smaller field would bring the zoom back.
- The floor is keyed on `any-pointer: coarse`, so an iPad with a trackpad gets
  it and desktop sizes do not change.
- `overflow-wrap: anywhere` is set once on `body` and reset on `table`.
- No version bump: the README makes releases separate, version-only pull
  requests. The card asked for a bump.
