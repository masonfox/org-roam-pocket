# org-roam-pocket

A self-hosted web app (PWA) for reading and editing [org-roam](https://www.orgroam.com/) notes from a phone, alongside Emacs.

It reads the same git repository of `.org` files that Emacs uses, understands org-roam IDs, links and backlinks, and writes files exactly as Emacs would. It runs in Docker.

Status: in development. The org-roam indexer (`packages/org`), the API (`apps/api`) and the PWA shell (`apps/web`: navigation, theming, core components) are in place; note screens arrive in later batches. Checks: `npm test`, `npm run lint`, `npm run typecheck`, `npm run conformance` (see [conformance/README.md](conformance/README.md)), `npm run hygiene` and `npm run contrast`.

## Run it locally

You need Node 24 or newer and git.

```sh
npm ci
npm run dev
```

Open <http://127.0.0.1:5173/>. This is the full app (the real API and the web app) over the invented notes in `fixtures/read-view/`. Saving works: saves are committed and pushed only to a temporary git remote, which is deleted when you press Ctrl+C. No flag or setting points it at another repository.

`npm run dev -- --lan` also serves the web app to your Wi-Fi, to open it on an iPhone (or use the iOS Simulator with plain `npm run dev`); it prints the address to use. `npm run review` is the same command under its earlier name. Hands-on checklist: [docs/review-batches-4-6.md](docs/review-batches-4-6.md); more detail: [docs/run-read-view.md](docs/run-read-view.md).

Running against a real notes repository comes with deployment (batch 14). The container must run with a restart policy (`docker run --restart unless-stopped`, or `restart: unless-stopped` in compose). In one rare case the server exits on purpose: a note it created is on the remote but cannot be applied to its own checkout. It answers that the note was created, exits with status 1, and the restart pulls the note in. Without a restart policy the server stays down. The image's `HEALTHCHECK` only marks the container unhealthy; it does not restart it.

## Web app

- `npm run dev -w @org-roam-pocket/web`: bare Vite dev server (no API), for component work; `/stories.html` is the component story page.
- `npm run build -w @org-roam-pocket/web`: production build into `apps/web/dist/`.
- `npm run screenshots`: builds the app and regenerates [`docs/screenshots/batch3/`](docs/screenshots/batch3/), [`batch4/`](docs/screenshots/batch4/) and [`batch5/`](docs/screenshots/batch5/) with Playwright (run `npx playwright install chromium` once; harness details in [docs/run-read-view.md](docs/run-read-view.md)). It also checks the no-flash first paint and 44px touch targets.
- Colors live only in [`apps/web/src/styles/tokens.css`](apps/web/src/styles/tokens.css); `npm run lint` rejects color literals anywhere else (`local/no-color-literals`).

## No real notes in this repo

This repository is public. **Never commit real note content**, including from the maintainer's own notes:

- No `.org` files, titles, names, IDs, or excerpts copied from a real notes repo.
- No `org-roam.db`, `.orgids`, or other index files from a real notes repo.
- Test fixtures, sample data, screenshots and design mockups use invented content only, under `fixtures/`.
- Point the app at a real notes repo only through runtime configuration (a mounted volume or env var), never by vendoring it.

`.gitignore` blocks the common file names, but the rule applies to content in any form, including code comments, test strings and issue text.

## Architecture

The MVP plan lives in the OpenSpec change [`openspec/changes/org-roam-pocket-mvp/`](openspec/changes/org-roam-pocket-mvp/): [`proposal.md`](openspec/changes/org-roam-pocket-mvp/proposal.md) (why and scope), [`design.md`](openspec/changes/org-roam-pocket-mvp/design.md) (architecture decisions), [`tasks.md`](openspec/changes/org-roam-pocket-mvp/tasks.md) (build batches) and [`specs/`](openspec/changes/org-roam-pocket-mvp/specs/) (one spec per capability).
