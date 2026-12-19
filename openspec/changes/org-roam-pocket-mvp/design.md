# Design

## Context

org-roam-pocket is a one-user companion to Emacs. Emacs (WSL on the maintainer's PC) auto-commits to `main` of a private notes repo with `#desktop:` messages; the app reads and writes the same repo from a phone. See `proposal.md` for motivation and the decisions already made.

An indexer spike (plain parser versus an Emacs and org-roam sidecar) found both match org-roam's own database exactly on the real corpus (about 100 files, zero mismatches), the plain parser about 20 times faster and 12 times smaller. The spike's recommendation, adopted here: the plain indexer is the runtime path; the Emacs sidecar is a CI-only conformance oracle. Findings the spec relies on:

- org-roam quirks the plain parser must copy: a file without `#+title` has an empty title; a `COMMENT` heading keeps `COMMENT` in its title; a heading with an `:ID:` and an empty title is not a node and its links vanish; links inside verbatim, code, comments, fixed-width, source and example blocks are skipped; heading nodes inherit file tags except `crypt`.
- Writing notes directly is safe: indexers agree on files written by the app, and Emacs re-syncs on its next autosync with no database hand-off.
- The conformance harness found three divergences on its first run and all are fixed, which is why fixtures plus the oracle are the gate for the TypeScript port.

Authoritative conventions come from the maintainer's Emacs config (`config.el`): capture templates, journal date-ID hook, and the MOC linking helpers. Where the visual design disagrees with `config.el`, `config.el` wins (fold-ins F1 to F7 in `proposal.md`).

## Goals / Non-Goals

**Goals:**
- Files the app writes are indistinguishable from files Emacs writes (same drawer, headers, spacing, tags, commit format apart from the tag).
- One to two taps from launch to typing in today's journal.
- Safe concurrent use with Emacs: no force-push, no lost edits, conflicts surfaced not hidden.
- Read and search work with no connection; new journal text can be queued.
- A single accent-colored, calm UI in three themes, with AA contrast enforced by a check.

**Non-Goals:**
- Auth in the app, multi-user, sharing, collaboration.
- Editing existing notes offline; creating notes offline.
- Delete, rename or move of notes; agenda or task views; git history, branch or diff UI.
- Image attachments (phase 2), extract-heading-to-note (phase 2).
- Running Emacs or org-roam at runtime.
- Replacing Emacs's own database; the app never writes `org-roam.db`.

## Decisions

### D1. TypeScript end to end, one repo, npm workspaces
`apps/api` (Node, Fastify), `apps/web` (Vite, React, Tailwind v4, CodeMirror 6), `packages/org` (indexer, parser, templates, MOC linking, merge helpers; pure functions, no I/O) shared by API and PWA. Rationale: the indexer and templates must run on both sides (server for writes, browser for offline search and previews), and pure shared code is what the conformance suite tests. Alternative considered: Python API with a TS front end; rejected because the indexer port would not be reusable in the browser.

### D2. Plain indexer ported 1:1; Emacs sidecar is CI-only
The port keeps the spike's structure (line- and drawer-level parsing mirroring `org-roam-db-update-file`, not a full org AST). Conformance: fixtures in `fixtures/edge-notes` plus a comparison against the sidecar's SQLite output. The sidecar image (Debian, `emacs-nox`, pinned org-roam and org revisions from Doom's pins at the time of the spike) is built only in the `conformance` job. A uniorg-based AST was rejected: org-roam still needs roam-specific post-processing and the dependency tree and bundle size grow.

### D3. Index and search storage
The index is rebuilt in memory on start and after every pull or write (about 45 ms per 100 notes) and serialized to the PWA as a compact JSON snapshot for offline use. Full-text search uses an in-process SQLite FTS5 table rebuilt from the files into `/data/cache` (derived, deletable). Alternative: scan files per query; rejected for ranking and snippet quality.

### D4. Git layer: a single serialized write queue over the `git` CLI
All git operations run through one in-process queue calling the system `git` (clone, fetch, rebase, commit, push). A save is:
1. `git fetch`; 2. apply the user's change as a commit parented on the revision the client edited from; 3. rebase that commit onto `origin/<branch>`; 4. push (fast-forward); on rejection repeat 1 to 4 up to three times.
Clean rebase means disjoint changes merged silently. A rebase conflict aborts the rebase, stores the base, mine and theirs texts in `/data/conflicts/<id>/`, and surfaces the conflict view. `--force`, `--force-with-lease` and `reset --hard` of the remote branch are forbidden by code and by a unit test that greps the command builder. Alternative: libgit2 bindings; rejected for native-build cost in the image and weaker rebase support.

### D5. Commit identity and messages
Author and committer come from `GIT_AUTHOR_NAME` and `GIT_AUTHOR_EMAIL`. Subject line `#pocket: UPDATE <file> - <date time>`, with `CREATE` in place of `UPDATE` when the commit creates a file (one absent in its parent commit; Q113, decided in one place, `NotesRepo.verbFor`); body carries `Pocket-Queue-Id: <id>` for queue replays (idempotency) and `Pocket-Device: <device label>`. The prefix lets the conflict view label the other side: the tag between `#` and `:` of the other commit's subject becomes "Emacs · <tag>".

### D6. Conflict resolution UX
Conflict view is full-screen, not a sheet. "Keep mine" commits the user's text on top of the latest remote. "Keep <other side>" (labeled from the commit tag, see D5) discards the draft with a 4 s Undo. "Merge by hand" opens the editor on a text with both sides inside marker lines; Done stays disabled while any marker line (`<<<<<<<`, `=======`, `>>>>>>>`) remains, so markers cannot be committed.

### D7. Offline: service worker plus IndexedDB, flush on open
A Workbox service worker precaches the shell. IndexedDB holds the index snapshot, rendered-note cache, full-text cache and the queue. Queue entries are `{ id, capturedAt (local date and time), target: journal-new-topic | journal-under-topic, text }`. iOS Safari lacks Background Sync, so the queue flushes on open, on `online`, and on visibility change. Replay is idempotent via D5's queue id.

### D8. Editor
CodeMirror 6 with a small custom org language mode (headings, TODO/DONE, tags, links, drawers, `#+` keywords, timestamps). The file-level `:ID:` value is protected by a transaction filter that rejects changes touching it. The accessory bar is a component pinned above the keyboard using the VisualViewport API. Typing `[[` is detected by an input handler that opens the link picker.

### D9. Templates, slugs and timestamps are pure functions with golden files
`packages/org` exports `renderTemplate(kind, {title, now, id})` and `slug(title)`; unit tests compare against golden files. These encode `config.el`'s capture templates (see F1 in the spec `note-creation`). Weekday names are English, independent of locale.

### D10. Theming
`tokens.css` (custom properties per theme) and `tailwind-theme.css` (Tailwind v4 `@theme inline` mapping) are the only color definitions. `data-theme` is set on `<html>` by a tiny inline script before first paint. The theme setting maps System to Light or Dark via `prefers-color-scheme`. `check-contrast.py` parses the same file in CI, so values cannot drift from the check.

### D11. Deployment
One image (multi-stage, Node LTS Alpine, with git and openssh-client), non-root, volume `/data`, env file `.env`, deploy key mounted at `/run/secrets/notes_deploy_key`. No auth in the app; reachable only via the tunnel behind Cloudflare Access. No published host port.

### D12. Where journal "today" is decided
By the device's local date at action time, sent with the request and stored with queue entries. The server never guesses a day.

### D13. Design reconciliation
The design's token values for surface, raised, sunken, ink, muted, border, accent and on-accent were read from an image and verified by the contrast check (they pass). The design names status and org syntax tokens but prints no values; values in `apps/web/src/styles/tokens.css` are proposed (see Open Questions in `proposal.md`). Screens the design did not draw (More tab, full-text results, edit on desktop/iPad, error state) are composed from existing components: note list row, search field, chip, backlink row, sheet, toast, status indicator, empty state.

### D14. Client data and routing: TanStack Query for server data, TanStack Router (hash history) for screens

Decided 2026-12-15, before batch 8 (`refactor-query-router-decision.md`). Through batch 7 the web app hand-wrote both: `App.tsx` kept loading, error, attempt and reconcile state for the index and notes (batch 7's review found a failed index showing Loading forever there), and `shell/useHashRoute.ts` parsed `location.hash` "until the app needs a router". Batches 8 to 12 add create, journal append, sync status, a 60 s and foreground pull, an IndexedDB offline cache, and about twice the screens (new with template and title, today/:date, conflict/:id, not-synced detail, more/sync, link to MOC). Doing that by hand would multiply the same request-state code and string routing.

- **Query.** One `QueryClient` per app (`api/queries.ts`). Server reads are queries with explicit keys: `['index']` (the snapshot) and `['note', id]` (one note; dropped when its screen closes, so a note opened again loads again). The defaults keep the behaviour the app had: no automatic retry, no refetch on focus, reconnect or mount, data fresh until refetched on purpose, and `networkMode: 'always'` (a request offline fails and shows its error and Retry, as before, instead of waiting for a connection). Full-text search stays hand-written (`search/useFullText.ts`): its debounce, abort-on-type and "Show more restarts when the index revision changed" do not map cleanly onto a query.
- **Router.** TanStack Router with a hash history (`router.tsx`, `shell/history.ts`, `shell/AppFrame.tsx`): typed routes `/`, `/today`, `/find`, `/new`, `/more`, `/note/$id` with a typed `?h=` search. Every URL the hash routing accepted still opens the same screen (table and test in the decision record): the history reads each hash with the old parser; a hash already in the router's own form (the path the old parser reads, search the router reads back as typed) reaches the router unchanged, and any other form is given to it in canonical form, so the router never reads a hash differently (Today for unknown areas, `#/find/extra` is Find). The in-app Back rule stays (each entry stores its in-app depth; Back leaves the app only from the entry it was opened on, then goes to Today). The router's scroll-to-top after navigation is switched off; the browser keeps and restores scroll as before.
- **Alternatives.** Keep hand-writing both: rejected, it does not scale to batches 8 to 12 and already produced the Loading-forever bug. TanStack Start: rejected, the server is our own Node git server and an offline PWA has no use for server rendering. React Router: possible, but Query and Router from one project share conventions (typed params and search, router context for loaders later).
- **Rules for later batches.**
  1. A new screen is a typed route in `router.tsx` (params and search validated there, and `staticData` saying which area tab it belongs to or that it is a note), not a hash string parsed by hand and not a new case in the shell. Navigate with the router (`useNavigate`, typed `to`/`params`/`search`); a plain `href` from `noteHref` stays fine for links in note text.
  2. A route whose path the old parser reads as something else (`/today/$date`, `/conflict/$id`, `/more/sync`: today those are Today, Today and More) must extend `routerPath` in `shell/nav.ts` in the same change, or the history hands the router the old meaning and the route is never matched. Test it through the browser's history: opening the URL (reload), a hash change to it, and Back to it and from it. Search params on an existing path need nothing: they reach the router as typed when it reads them back the same.
  3. Server reads go through Query with a key in `queryKeys`; no new hand-written loading/error/attempt state.
  4. Writes that must survive iOS suspension or need git conflict semantics (the save flow with drafts in localStorage, keepalive on leave, Conflict and Not synced; the offline journal queue) stay hand-written. After a write succeeds they update the Query cache (a GET of their own once the write settles, written with `setQueryData` and only while the screen that wrote is still open; not `fetchQuery`, which joins a request already in flight that may predate the write; invalidate what else changed) instead of ad-hoc component state.
  5. Batch 10 decides refetch on focus and the interval pull (today both off). Batch 11 decides whether the Query cache is persisted to IndexedDB (today it is memory only).

## Reference tokens

The files below shipped with this change in `tokens/` and were moved into `apps/web/src/styles/` in batch 1. They are reproduced here so the design reads standalone.

### CSS custom properties (`apps/web/src/styles/tokens.css`)

```css
/* org-roam-pocket design tokens ("Margin" system). Source of truth for colors.
 * Values marked [PDF] are transcribed from the approved design; values marked
 * [PROPOSED] were not printed in the design and are chosen to pass WCAG AA
 * (checked by scripts/check-contrast.py). Themes swap on [data-theme]. */

:root,
[data-theme="light"] {
  --surface: #F8F7F4;   /* [PDF] */
  --raised: #FFFFFF;    /* [PDF] */
  --sunken: #ECEAE5;    /* [PDF] */
  --ink: #1C1B19;       /* [PDF] */
  --muted: #6B6862;     /* [PDF] */
  --border: #E3E0DA;    /* [PDF] decorative, exempt from text contrast */
  --accent: #2B59C3;    /* [PDF] */
  --on-accent: #FFFFFF; /* [PDF] */

  --status-saved: #37704A;    /* [PROPOSED] muted green; was warm gray, read as idle */
  --status-saving: #2B59C3;   /* [PROPOSED] = accent */
  --status-queued: #8A5A00;   /* [PROPOSED] */
  --status-conflict: #A8441A; /* [PROPOSED] */
  --status-error: #B3261E;    /* [PROPOSED] */

  --org-todo: #B3401A;   /* [PROPOSED] */
  --org-done: #6B6862;   /* [PROPOSED] */
  --org-tag: #6B6862;    /* [PROPOSED] */
  --org-link: #2B59C3;   /* [PROPOSED] = accent */
  --org-date: #5C6B1F;   /* [PROPOSED] */
  --org-meta: #6B6862;   /* [PROPOSED] properties, #+keywords */
}

[data-theme="sepia"] {
  --surface: #F3EAD7;   /* [PDF] */
  --raised: #FBF6EA;    /* [PDF] */
  --sunken: #E8DCC2;    /* [PDF] */
  --ink: #2F2617;       /* [PDF] */
  --muted: #6A5B42;     /* [PDF] */
  --border: #DCCDAD;    /* [PDF] */
  --accent: #2D57A8;    /* [PDF] */
  --on-accent: #FFFFFF; /* [PDF] */

  --status-saved: #33663F;
  --status-saving: #2D57A8;
  --status-queued: #7F5200;
  --status-conflict: #9A3E14;
  --status-error: #A8231A;

  --org-todo: #A33B14;
  --org-done: #6A5B42;
  --org-tag: #6A5B42;
  --org-link: #2D57A8;
  --org-date: #566016;
  --org-meta: #6A5B42;
}

[data-theme="dark"] {
  --surface: #161616;   /* [PDF] */
  --raised: #1F1F1E;    /* [PDF] */
  --sunken: #262524;    /* [PDF] */
  --ink: #E9E7E2;       /* [PDF] */
  --muted: #A09C94;     /* [PDF] */
  --border: #2E2D2B;    /* [PDF] */
  --accent: #8DA9F0;    /* [PDF] */
  --on-accent: #111111; /* [PDF] */

  --status-saved: #7FB88B;
  --status-saving: #8DA9F0;
  --status-queued: #E8C15A;
  --status-conflict: #F0884A;
  --status-error: #F07878;

  --org-todo: #F08A6C;
  --org-done: #A09C94;
  --org-tag: #A09C94;
  --org-link: #8DA9F0;
  --org-date: #B5C46A;
  --org-meta: #A09C94;
}

/* Type, space, radius, elevation, touch (theme independent) [PDF] */
:root {
  --font-reading: "Literata", Georgia, serif;
  --font-ui: "Inter", system-ui, sans-serif;
  --font-code: "IBM Plex Mono", ui-monospace, monospace;

  --text-display: 600 26px/1.2 var(--font-reading);
  --text-title-sm: 600 20px/1.3 var(--font-reading);
  --text-body: 400 17px/1.6 var(--font-reading);
  --text-ui: 500 15px/1.4 var(--font-ui);
  --text-label: 500 11px/1.4 var(--font-ui);   /* caps, letter-spacing .1em */
  --text-code: 400 15.5px/26px var(--font-code);

  --space-1: 4px; --space-2: 8px; --space-3: 12px; --space-4: 16px;
  --space-5: 20px; --space-6: 24px; --space-7: 32px; --space-8: 48px;

  --radius-sm: 4px;    /* chips */
  --radius-md: 10px;   /* fields */
  --radius-lg: 16px;   /* cards, sheets (12-16) */
  --radius-pill: 999px;

  --elev-1: 0 -8px 30px color-mix(in srgb, var(--ink) 25%, transparent); /* sheet */
  --touch-min: 44px;
  --tabbar-height: 56px; /* plus safe-area-inset-bottom */
  --focus-ring: 2px solid var(--accent);
  --focus-offset: 2px;
}

@media (min-width: 1024px) {
  :root {
    --text-display: 600 40px/1.15 var(--font-reading);
    --text-title-sm: 600 22px/1.3 var(--font-reading);
    --text-body: 400 18px/1.65 var(--font-reading);
    --text-ui: 500 14px/1.4 var(--font-ui);
    --text-code: 400 14px/22px var(--font-code);
  }
}
```

### Tailwind theme block (`apps/web/src/styles/tailwind-theme.css`)

```css
/* Tailwind v4 theme block. Maps utilities to the CSS custom properties in
 * tokens.css so themes swap on [data-theme] with no rebuild.
 * Utilities: bg-surface text-ink border-border text-accent text-status-queued ... */
@import "tailwindcss";

@theme inline {
  --color-surface: var(--surface);
  --color-raised: var(--raised);
  --color-sunken: var(--sunken);
  --color-ink: var(--ink);
  --color-muted: var(--muted);
  --color-border: var(--border);
  --color-accent: var(--accent);
  --color-on-accent: var(--on-accent);

  --color-status-saved: var(--status-saved);
  --color-status-saving: var(--status-saving);
  --color-status-queued: var(--status-queued);
  --color-status-conflict: var(--status-conflict);
  --color-status-error: var(--status-error);

  --color-org-todo: var(--org-todo);
  --color-org-done: var(--org-done);
  --color-org-tag: var(--org-tag);
  --color-org-link: var(--org-link);
  --color-org-date: var(--org-date);
  --color-org-meta: var(--org-meta);

  --font-reading: var(--font-reading);
  --font-ui: var(--font-ui);
  --font-code: var(--font-code);

  --radius-sm: 4px;
  --radius-md: 10px;
  --radius-lg: 16px;
  --shadow-sheet: var(--elev-1);
  --spacing: 4px;
}
```

### Contrast check
`apps/web/src/styles/check-contrast.py` parses `tokens.css` and checks each text token against surface, raised and sunken in every theme (ink at least 7:1, others at least 4.5:1, org meta at least 3:1, on-accent over accent at least 4.5:1). Run: `npm run contrast`. Result on the shipped tokens: 0 failures. Lowest margins: Light muted on sunken 4.62:1, Light org-todo on sunken 4.77:1, Light status-queued on sunken 4.93:1.

## Risks / Trade-offs

- **Plain parser diverges from org-roam on syntax the fixtures do not cover** → every supported construct has a fixture checked against the oracle; unsupported constructs are listed as untested (inline source, LaTeX fragments, macros, inlinetasks, CRLF, multi-line bracket links, function-valued link abbreviations); a local script runs the oracle against a real checkout on demand.
- **Writing the same file from two places** → three-way merge via rebase; conflicts surface; no force.
- **A bug pushes bad edits** → fast-forward-only, full git history, deploy key revocable, conformance and golden tests.
- **iOS cache eviction drops the offline cache or queue** → request persistent storage; show the queue count prominently; queue is small text.
- **Org-roam or Emacs bumps change behavior** → pinned oracle, bump in its own PR, new mismatches are findings.
- **No auth in app** → depends entirely on Cloudflare Access; documented; no host port published; deploy verified by ops.
- **Status and syntax colors are proposed, not designed** → contrast-checked and flagged for a device review in batch 3.
- **Public repo** → hygiene job blocks `.org` outside fixtures, UUID-shaped strings outside fixtures, key headers.

## Migration Plan

New project; nothing to migrate. Rollout: build batches merge to `main`; the ops card deploys the image to the NAS stack. Rollback: stop the stack and delete the deploy key in the notes repo's settings; app commits are ordinary commits and can be reverted.

## Open Questions

See `proposal.md` (Open Questions 1 to 10, each with a recommendation). None changes the capability specs or the task breakdown.
