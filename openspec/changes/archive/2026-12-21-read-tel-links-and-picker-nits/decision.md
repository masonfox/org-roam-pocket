# Decision: read-tel-links-and-picker-nits

Classification: `user-facing`

## Context

Follow-ups from the review of PR #72 (external links in the picker), card t_f096ab8f. Small scope, no new features. Authored in the Orca-free pilot: a plain git worktree, Multi Review by subagents pinned to the head SHA.

## Verdicts

- **dev (author)**: `proceed`. Scope is five small, independent edits, each with a test.
- **Independent plan review**: Multi Review subagents review the diff at the head SHA and are attested on the PR (no Orca in this repo's pilot). No outstanding disagreement on the plan.

## Decisions

1. **`LINK_TYPES` is not changed** (the card suggested adding `tel` there). The list mirrors a Doom + org 9.8 session, where `tel` is not a registered type and `[[tel:...]]` is a `fuzzy` link. Adding it would make the index and parser disagree with Emacs (the conformance baseline) and would turn bare `tel:` text into links Emacs does not see. The read view recognizes `tel:` among `fuzzy` links instead; the parser output is untouched.
2. `tel:` opens in the same tab, like `mailto:` (a dialer is not a page).
3. Only bracket links are made tappable. A bare `tel:` with no digits (`[[tel:]]`) stays text.
4. Loading state of the Target field: empty with the placeholder "Loading note…". If the index never loads (offline, failed) the placeholder stays and Save keeps the id link; typing replaces the target as before. When the index is loaded but the note is absent, the raw target is still shown (existing behavior).
5. The "Link" label in the web link option is hidden from assistive tech (`aria-hidden`), rather than adding an `aria-label`, so the visible text and the spoken name stay one source.
6. Cancel is explicitly `type="button"`. `Button` already defaults to it; the explicit attribute is for the review nit and documents intent. Its test asserts the attribute and that Cancel does not save.

## Acceptance criteria

- AC1: A `[[tel:<number>]]` or `[[tel:<number>][text]]` link renders in the read view as a link with `href="tel:<number>"`, with no new tab.
- AC2: Other link types render as before (http opens in a new tab, mailto does not, other fuzzy links stay text).
- AC3: The web link option's accessible name is "Link to <host>".
- AC4: Edit link on an `id:` link with no index yet shows an empty Target with "Loading note…" and Save keeps the id link.
- AC5: Edit link's Cancel is a `type="button"` and does not save.
- AC6: Spec examples use `.invalid` hosts; `openspec validate --all` passes.

## Test plan

| AC | Verification |
| --- | --- |
| AC1 | `apps/web/src/read/OrgView.tel.test.tsx` › "spec: Tel link: ..." and "a tel: link with no description shows its target as the link text" |
| AC2 | `OrgView.tel.test.tsx` › "other links render as before: ..."; existing `apps/web/test/read-view.test.tsx` and `OrgView.*.test.tsx` run unchanged and green |
| AC3 | `apps/web/src/editor/LinkPicker.external.test.tsx` › "the Web link option is named \"Link to <host>\", not \"Link Link to <host>\"" |
| AC4 | `LinkPicker.external.test.tsx` › "spec: Target while the index loads: ..." and "while the index loads, typing a URL replaces the target and clearing it disables Save" |
| AC5 | `LinkPicker.external.test.tsx` › "Cancel is a plain button: it never submits the form" |
| AC6 | `npx openspec validate --all` in CI-equivalent run; review of the spec diff |

## Disposition

`proceed`.

## Log

- 2026-12-20: change folder and code committed in the card's worktree from `origin/main` a2e1253 (0.3.14).
