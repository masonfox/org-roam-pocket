# org-roam-pocket

A self-hosted web app (PWA) for reading and editing [org-roam](https://www.orgroam.com/) notes from a phone, alongside Emacs.

It reads the same git repository of `.org` files that Emacs uses, understands org-roam IDs, links and backlinks, and writes files exactly as Emacs would. It runs in Docker.

Status: the app is scaffolded only. The org-roam indexer (`packages/org`) and the checks are runnable: `npm test`, `npm run conformance` (see [conformance/README.md](conformance/README.md)), `npm run hygiene` and `npm run contrast`.

## No real notes in this repo

This repository is public. **Never commit real note content**, including from the maintainer's own notes:

- No `.org` files, titles, names, IDs, or excerpts copied from a real notes repo.
- No `org-roam.db`, `.orgids`, or other index files from a real notes repo.
- Test fixtures, sample data, screenshots and design mockups use invented content only, under `fixtures/`.
- Point the app at a real notes repo only through runtime configuration (a mounted volume or env var), never by vendoring it.

`.gitignore` blocks the common file names, but the rule applies to content in any form, including code comments, test strings and issue text.

## Architecture

The MVP plan lives in the OpenSpec change [`openspec/changes/org-roam-pocket-mvp/`](openspec/changes/org-roam-pocket-mvp/): [`proposal.md`](openspec/changes/org-roam-pocket-mvp/proposal.md) (why and scope), [`design.md`](openspec/changes/org-roam-pocket-mvp/design.md) (architecture decisions), [`tasks.md`](openspec/changes/org-roam-pocket-mvp/tasks.md) (build batches) and [`specs/`](openspec/changes/org-roam-pocket-mvp/specs/) (one spec per capability).
