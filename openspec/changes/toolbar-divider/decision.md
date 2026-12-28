# toolbar-divider (t_36053b3b)

Mason asked to remove the line under the inline formatting toolbar, on Today's "Add to today"
composer and in the note editor (Edit mode).

Base: `92ec15fd` (main, 0.17.0). No spec delta: no spec asks for the divider.

## Decision

- `InlineToolbar` loses its bottom border. It is shared by both surfaces and every other
  inline-toolbar host.
- Not changed: the editor card's outline (1024px and above) and its top hairline (below
  1024px). In the note editor the toolbar's border sat directly on that edge, so two 1px lines
  become one: the card's edge stays visible under the toolbar. Restyling the card is a separate
  design choice for Mason.
- Not changed: the touch accessory bar, the link picker, other dividers.
- Forced-colors mode loses the line too. It only separated the toolbar from the field; the
  buttons' labels and the focus ring do not depend on it, so no replacement outline is added.
  Not checked in a forced-colors render.

## Acceptance criteria

- AC1: The inline formatting toolbar has no bottom border on Today's composer.
- AC2: The inline formatting toolbar has no bottom border in the note editor; the editor card
  keeps its own border.

## Test plan

| Id  | Verification |
| --- | ------------ |
| AC1 | `apps/web/e2e/composer-toolbar.spec.ts`, "desktop: no rule under the inline toolbar" and before/after captures at 1280px and 820px |
| AC2 | The same e2e test, and before/after captures of `/note` Edit at 1280px and 820px |
