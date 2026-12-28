# Decision record: composer-desktop-toolbar

Card: t_fe0fafa7. Base: origin/main 1bcb874d. Class: user-facing. Disposition: proceed (Mason chose the option on 2026-12-27; no open prerequisite).

`[[` before this change: not wired for composers on any device (only `editor/setup.ts` used `linkTrigger`).

Overlap: PR #134 is design documents only. PR #162 does not touch the files changed here.

## Acceptance criteria

- AC1: at 1280px both composers show the toolbar above their field.
- AC2: in both composers, toolbar Link, `Mod-k` and `[[` each write `[[id:…][title]]` at the caret; a selection becomes the link text.
- AC3: `[[` opens the picker in composers on touch.
- AC4: Enter, Shift+Enter, Escape and offline behaviour hold; Escape in the picker or tag prompt keeps the composer and its text.
- AC5: the toolbar chunk stays lazy, the entry stays within budget, and composers work if the chunk fails.

## Test plan

| AC | Verification |
|---|---|
| AC1 | `e2e/composer-toolbar.spec.ts` desktop tests; light and dark captures |
| AC2 | `e2e/composer-toolbar.spec.ts` desktop link tests; `ComposerToolbar.test.tsx` |
| AC3 | `e2e/composer-toolbar.spec.ts` phone `[[` test |
| AC4 | `e2e/composer-toolbar.spec.ts` desktop Escape, Enter and offline tests; `ComposerToolbar.test.tsx` |
| AC5 | `e2e/bundle-size.spec.ts`; `e2e/composer-toolbar.spec.ts` failed-chunk test |
