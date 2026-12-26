![org-roam pocket: a unicorn peeking out of a pocket, beside the org-roam pocket wordmark](docs/assets/banner.jpg)

# org-roam-pocket

**Read and edit your org-roam notes from your phone, without giving up Emacs.** org-roam-pocket is a self-hosted web app (PWA) that works on the same git repository of `.org` files that Emacs uses, so your phone and your computer always agree. It runs in Docker.

## The problem

If you keep your notes in [org-roam](https://www.orgroam.com/), the phone is where it falls apart. Ordinary note apps don't understand org-roam: no search by title, no backlinks, no link picker, no capture templates. Anything more than typing a sentence waits until you are back at a computer, or a mobile editor rewrites your files in ways Emacs doesn't expect.

## Who it's for

People who already use org-roam in Emacs, keep their notes in a git repository, and are comfortable running one small Docker container at home or on a server. It is built for a single owner, not for teams or shared notebooks.

## What you get

- **Your notes stay yours.** It reads and writes the same `.org` files in the same git repository as Emacs, and writes files exactly as Emacs would. There is no second copy and no import or export step.
- **Notes that make sense on a phone.** org-roam IDs, links and backlinks work, so you can follow a link and see what links back.
- **Find things fast.** Search by title and alias, filter by type, and jump back to recent notes.
- **Capture and edit in the moment.** Open today's journal entry, create notes from your templates, and edit one section at a time with a toolbar for links, lists, TODOs and tags.
- **Safe syncing.** Saves are committed and pushed to your repository, never force-pushed, and a conflict shows both sides instead of losing text.
- **Works with a bad connection.** Read cached notes offline, and queue new journal or capture text until you are back online.
- **Private by design.** It has no login of its own: it is meant to sit behind a Cloudflare tunnel with Cloudflare Access, so only you can reach it. Your notes never go into the image.
- **Comfortable to read.** Appearance (System, Light or Dark) and a theme family (Pocket, Sepia which is light only, or one of fourteen themed families including Modus, the high-contrast choice, and OLED, which is dark only; see [docs/themes.md](docs/themes.md)), on phone, iPad and desktop.

## Try it in two minutes

You need Node 24 or newer and git. This runs the whole app over invented sample notes, so nothing touches your real notes.

```sh
git clone https://github.com/masonfox/org-roam-pocket.git
cd org-roam-pocket
npm ci
npm run dev
```

Open <http://127.0.0.1:5173/>. You can edit and save: saves go only to a temporary git remote that is deleted when you press Ctrl+C.

## Use it with your own notes

Run the published image `ghcr.io/masonfox/org-roam-pocket` with your notes repository's SSH address and a deploy key. Setup, safety and health checks are in [Deployment](#deployment).

---

# Reference

Everything below is for running locally in detail, developing, deploying and contributing.

Status: in active development, pre-1.0 (see Versions under [Deployment](#deployment)). The org-roam indexer (`packages/org`), the API (`apps/api`) and the PWA (`apps/web`: reading, search, editing, journal, note creation, offline queue, sync and conflict handling, themes) are built and published as a Docker image. Checks: `npm test`, `npm run lint`, `npm run typecheck`, `npm run conformance` (see [conformance/README.md](conformance/README.md)), `npm run hygiene` and `npm run contrast`.

## Run it locally (details)

You need Node 24 or newer and git.

```sh
npm ci
npm run dev
```

Open <http://127.0.0.1:5173/>. This is the full app (the real API and the web app) over the invented notes in `fixtures/read-view/`. Saving works: saves are committed and pushed only to a temporary git remote, which is deleted when you press Ctrl+C. No flag or setting points it at another repository.

`npm run dev -- --lan` also serves the web app to your Wi-Fi, to open it on an iPhone (or use the iOS Simulator with plain `npm run dev`); it prints the address to use. `npm run review` is the same command under its earlier name. Hands-on checklist: [docs/review-batches-4-6.md](docs/review-batches-4-6.md); more detail: [docs/run-read-view.md](docs/run-read-view.md).

Running against a real notes repository: see [Deployment](#deployment).

## Development (web app)

Required checks on `main` (CI job names): `lint`, `typecheck`, `unit`, `conformance`, `contrast`, `hygiene`, `docker-build` and `e2e`. `web-shell` runs too but is not required. `e2e` and `web-shell` are gates over sharded jobs (`e2e-shard`, `web-shell-shard`).

- `npm run dev -w @org-roam-pocket/web`: bare Vite dev server (no API), for component work; `/stories.html` is the component story page (dev only: the production build and the image ship the app page alone).
- `npm run build -w @org-roam-pocket/web`: production build into `apps/web/dist/`.
- `npm run e2e`: builds the app and runs the Playwright suite in `apps/web/e2e/` against the real API over a temporary git remote: axe checks, layout at 390, 820 and 1280 px, 200% text, reduced motion, the keyboard walkthrough and the smoke path (run `npx playwright install chromium webkit` once). CI runs it, and the screenshots, inside the official Playwright image (`PLAYWRIGHT_IMAGE` in [ci.yml](.github/workflows/ci.yml)): bump its tag and digest together with `@playwright/test`.
- `npm run screenshots`: builds the app and regenerates [`docs/screenshots/batch3/`](docs/screenshots/batch3/), [`batch4/`](docs/screenshots/batch4/) and [`batch5/`](docs/screenshots/batch5/) with Playwright (run `npx playwright install chromium` once; harness details in [docs/run-read-view.md](docs/run-read-view.md)). It also checks the no-flash first paint and 44px touch targets.
- Inline edit (pencil and Add-under on every heading, shared toolbar): [docs/inline-edit.md](docs/inline-edit.md).
- Tasks (Agenda | Backlog, completion, disabled states, limits of v1): [docs/tasks.md](docs/tasks.md).
- Branding (logo, icons, banner; where each file is used): [docs/branding.md](docs/branding.md).
- Colors live only in [`apps/web/src/styles/tokens.css`](apps/web/src/styles/tokens.css) (Pocket Light, Sepia and Dark, hand-authored) and in the two files generated from [`palettes.json`](apps/web/src/styles/palettes.json), `themes.generated.css` and `themes.generated.ts`; `npm run lint` rejects color literals anywhere else (`local/no-color-literals`). After editing `palettes.json` or Pocket's surface or toast tokens, run `npm run tokens` and commit the result: `npm run hygiene` fails when a generated file differs from a fresh generation. `npm run contrast` checks Pocket strictly (AA) and every themed palette against a narrow floor (ink 4.5:1, status colors and on-accent over accent 3:1); a theme block in neither tier fails.

### Diagnosing a failed e2e run

A failed `e2e-shard` job uploads `apps/web/test-results/` as `e2e-test-results-<lane>-<attempt>` (lane: `a11y-1`, `a11y-2`, `rest-1` to `rest-3`), kept 14 days: for each failed test a screenshot and `error-context.md`. There is no trace from this job; for one, repeat the test with `e2e-repeat` (below), which records a trace for each failure. `gh run download <run id> -p 'e2e-test-results-*'`.

### Reproducing a flaky e2e test

The manually run [`e2e-repeat`](.github/workflows/e2e-repeat.yml) workflow repeats one spec in CI's own image and build, with no retries:

```sh
gh workflow run e2e-repeat.yml -f spec=e2e/date-picker.spec.ts -f project='Pixel 7 Chromium' -f repeat=50
```

Inputs: `spec` (a `*.spec.ts` in `apps/web/e2e`), `grep` (text in the test title), `project` (a device group such as `Pixel 7 Chromium`; the Playwright config has no projects, so it is matched in the title like `grep`), `repeat` (1 to 500, default 50) and `ref` (a branch, tag or commit of this repository; default the ref dispatched from, chosen with `gh`'s `--ref`). The run's summary page shows "N failed / M runs" and the count per test; the job is red if any run failed. The `e2e-repeat-report` artifact holds the HTML report and a trace for each failure: `gh run download <run id> -n e2e-repeat-report`, then `npx playwright show-trace <trace.zip>`. A run stops testing after 90 minutes and counts the rest as not run.

## Deployment

One container, published on every push to `main` as `ghcr.io/masonfox/org-roam-pocket`, tagged `latest` and with the commit SHA, by the `publish` job in [`.github/workflows/ci.yml`](.github/workflows/ci.yml). That job runs only after every other check in the same run has passed. Pull requests only build it.

**Versions.** Releases follow semver, pre-1.0.0 for now. Feature and fix pull requests do not change the version in `package.json` or `package-lock.json`. A release is a separate, version-only pull request, cut when wanted or when an initiative lands, and it covers everything merged since the last `v<version>` tag: a minor release if any of it adds a feature or changes behaviour, otherwise a patch release (fixes, docs, CI). Make the change with `npm version minor --no-git-tag-version` (or `patch`). The push to `main` that changes the version also tags the image with the version (for example `0.2.0`) and creates the `v<version>` git tag and a GitHub release with notes from the pull requests merged since the previous release. Between releases, `latest` is ahead of the last version, and Settings > About shows that version with the newer commit. To pin a deployment, use a version tag instead of `latest`. The reference compose file is [`deploy/compose.yaml`](deploy/compose.yaml); the settings are in [`.env.example`](.env.example). Both hold placeholders only.

The container serves the PWA and the API on one port (8080): `/` is the app (built into the image at `/app/public`, sent with `Cache-Control: no-cache` so a new image is picked up on the next load), `/assets/*` are its hashed files (cached as immutable), and `/api/*` and `/healthz` are the API. The app uses hash routes (`/#/note/…`), so no other path is served. `npm run dev` does not use this: it runs Vite.

### Run it

In a directory outside any git checkout (a Dockge stack, or any compose project), since it holds `.env` and the private key:

1. `compose.yaml`: a copy of `deploy/compose.yaml`. Replace `example-tunnel` with the name of the Docker network the `cloudflared` container is on.
2. `.env`: a copy of `.env.example` with the real `NOTES_REMOTE` (SSH), `NOTES_BRANCH`, `GIT_AUTHOR_NAME`, `GIT_AUTHOR_EMAIL`, `ROOT_NOTE_PATH` and `TZ`. Leave `PORT`, `DATA_DIR`, `CONFLICTS_DIR`, `NOTES_DEPLOY_KEY_FILE` and `SSH_KNOWN_HOSTS_FILE` as they are. A missing `NOTES_REMOTE`, `GIT_AUTHOR_NAME` or `GIT_AUTHOR_EMAIL` makes the app exit 1 at start with a message naming it (the restart policy then retries, and keeps failing: the container keeps the environment it was created with, so after fixing `.env` run `docker compose up -d --force-recreate`).
3. `notes_deploy_key`: the private deploy key of the notes repository (write access), owned by uid 1000 (the image's `node` user) with mode 600: `chown 1000:1000 notes_deploy_key && chmod 600 notes_deploy_key`. Compose mounts it at `/run/secrets/notes_deploy_key`. It never goes in the image, the volume or this repository, and the app never prints it.

Then `docker compose up -d`. Without compose, the same is:

```sh
docker run -d --name org-roam-pocket --restart unless-stopped \
  --env-file .env --network <tunnel network> \
  -v org-roam-pocket-data:/data \
  -v "$PWD/notes_deploy_key:/run/secrets/notes_deploy_key:ro" \
  ghcr.io/masonfox/org-roam-pocket:latest
```

On start the app clones the remote into the volume (first start) or pulls, indexes the notes and logs `ready on port 8080`.

**Read-only mode.** When the key file is missing, empty, not mode 600 or unreadable, the app still starts and serves the notes already in the volume, with saving and creating disabled. `/healthz` and the ready line say why, for example `Writes disabled: no deploy key` or `Writes disabled: key file permissions` (the More tab shows the same reason in its sync details). To run read-only on purpose, remove the `secrets:` entries from the compose file (`/healthz` then says `Writes disabled: no deploy key`).

Read-only needs an already populated `/data/notes`. The key is also what lets the app reach the private SSH remote: on a fresh volume without it the first clone fails, there are no notes to serve, and `/healthz` stays at 503. With a clone already in the volume, the start-up pull fails without the key too, so `/healthz` stays at 503 (it has not pulled since it started) even though the cached notes are served; they are not updated until the key is back. Do not just leave the key file out: Docker then creates an empty directory named `notes_deploy_key` in its place (the app says `key file unusable`), which must be removed before the real key is added.

### Volume

All state is in the one volume at `/data`; nothing else needs a backup. Keep the volume when replacing the container: it can hold saves that are not pushed yet.

| Path              | Contents                                                                |
| ----------------- | ----------------------------------------------------------------------- |
| `/data/notes`     | the app's git clone of the notes repository, including unpushed commits |
| `/data/cache`     | derived caches (search index), rebuilt from the clone                   |
| `/data/conflicts` | pending conflict copies, until resolved                                 |

### Restart policy

The container must run with `restart: unless-stopped` (as in the compose file). In one rare case the server exits on purpose: a note it created is on the remote but cannot be applied to its own checkout. It answers that the note was created, exits with status 1, and the restart pulls the note in. Without a restart policy the server stays down. A failed clone or pull at start (for example an unreachable remote) does not exit: the server keeps running with `/healthz` at 503, so a broken remote never makes it restart in a loop. Only a configuration error (above) exits at start.

### Health

`GET /healthz` answers 200 with `ok`, the last pull and push times, the number of unpushed commits and whether writes are enabled, or 503 with an `error` when it is not ready: the clone cannot be read, an interrupted git operation blocks it (below), the index is not built or not up to date, or it has not pulled since it started (also while the remote is unreachable at start). The image's `HEALTHCHECK` calls it every 30 s; it only marks the container unhealthy, it does not restart it.

### Network and access

The app has no login. It must be reachable only through the Cloudflare tunnel, behind a Cloudflare Access application whose policy allows only the owner. The compose file publishes no host port: `cloudflared` reaches the app at `http://org-roam-pocket:8080` on the shared tunnel network. Never add `ports:` or expose it on the LAN.

### Interrupted sync

The server never leaves a git operation in progress: it rebuilds unpushed saves beside the branch and moves the branch only when that is done, so a reboot, power loss or container stop at any moment ends clean on the next start, and the restarted server sends the saves again. There is no manual abort.

If someone runs git by hand in the server's clone and leaves an operation unfinished (a rebase, merge, cherry-pick or revert the server did not start), the server never aborts it: it refuses saves, creates and syncs ("A git operation in the notes checkout on the server was interrupted. ..."), still serves the notes read-only, and `/healthz` answers 503. Finish or abort that operation yourself (`docker exec org-roam-pocket git -C /data/notes status` names it), then `docker restart org-roam-pocket`.

### Hand-off to ops (task 14.3)

Done by the owner and ops, outside this repository. Placeholders here; real names stay out of the repo.

- [ ] GHCR package `org-roam-pocket` made public, once: the first publish on `main` creates it private, so after that run someone with admin rights (the coordinator with Mason) sets its visibility to public in the GitHub package settings, and checks it links to this repository. The image is published for amd64 only (decided).
- [ ] Dockge stack created from `deploy/compose.yaml`, with `example-tunnel` replaced by the real tunnel network and `.env` filled in (no real values committed anywhere), in a directory outside any git checkout. Not started yet: it starts once the key is in place (last step below), since a missing key file becomes an empty directory.
- [ ] Cloudflare Access application on the planned hostname, policy limited to the owner, created **before** the hostname is routed to the app (the app has no login of its own).
- [ ] Cloudflare tunnel: only then, a public hostname pointing at `http://org-roam-pocket:8080`.
- [ ] Check the hostname is blocked: a private window without the owner's login (or `curl -sI https://<hostname>/healthz`) gets the Access page or a redirect to it, never the app. Do not continue until it does.
- [ ] Only after that, the deploy key: a new key pair made on the host for this purpose only, its public half added to the notes repository as a deploy key with write access, the private half saved as `notes_deploy_key` in the stack directory (outside any git checkout; uid 1000, mode 600). Blind check: nobody pastes, prints or copies the private key; confirm only with `ls -ln notes_deploy_key` (owner 1000, `-rw-------`) and, after `docker compose up -d` (or `docker compose up -d --force-recreate` if it was started before), that the ready line and `/healthz` say writes are enabled.
- [ ] No host port published (`docker port org-roam-pocket` prints nothing).
- [ ] `docker inspect -f '{{.HostConfig.RestartPolicy.Name}}' org-roam-pocket` prints `unless-stopped`; the container is `healthy`.
- [ ] The ops card id is recorded in the PR.

## No real notes in this repo

This repository is public. **Never commit real note content**, including from the maintainer's own notes:

- No `.org` files, titles, names, IDs, or excerpts copied from a real notes repo.
- No `org-roam.db`, `.orgids`, or other index files from a real notes repo.
- Test fixtures, sample data, screenshots and design mockups use invented content only, under `fixtures/`.
- Point the app at a real notes repo only through runtime configuration (a mounted volume or env var), never by vendoring it.

`.gitignore` blocks the common file names, but the rule applies to content in any form, including code comments, test strings and issue text.

## Architecture

The living specification, one spec per capability, is in [`openspec/specs/`](openspec/specs/); it describes what the app does today. Proposed and in-progress work is in [`openspec/changes/`](openspec/changes/), and finished changes are kept for history in [`openspec/changes/archive/`](openspec/changes/archive/). The original MVP plan is archived at [`openspec/changes/archive/2026-12-19-org-roam-pocket-mvp/`](openspec/changes/archive/2026-12-19-org-roam-pocket-mvp/): [`proposal.md`](openspec/changes/archive/2026-12-19-org-roam-pocket-mvp/proposal.md) (why and scope), [`design.md`](openspec/changes/archive/2026-12-19-org-roam-pocket-mvp/design.md) (architecture decisions) and [`tasks.md`](openspec/changes/archive/2026-12-19-org-roam-pocket-mvp/tasks.md) (the build batches, all done).
