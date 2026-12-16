# Batch 14 decision record: deployment (tasks 14.1 and 14.2; 14.3 left to the owner and ops)

Status: implemented, 2026-12-16. Branch `masonfox/batch14-deployment` from freshly fetched
`origin/main` **a4e8a31428e8c8785f8f916435ec5d5a0d88bbfd** (batch 8 merge). Runs in parallel
with batch 9, so it touches deployment files only: no app code changed.
Classification: **ops / CI** (no user-facing change; no screenshots).

Sources read: `tasks.md` section 14, `specs/deployment/spec.md`, `design.md` D11,
`batch8-decision.md` ("Review round 7 fixes": the restart policy; open item 29: the manual
`rebase --abort`), `decision.md` item 2 (configuration), and the code and files: `Dockerfile`,
`.dockerignore`, `deploy/github_known_hosts`, `.env.example`, `apps/api/src/config.ts`,
`apps/api/src/main.ts`, `apps/api/src/server.ts` (`/healthz`, routes), `scripts/docker-smoke.sh`,
`.github/workflows/ci.yml`, `README.md`.

## Plan per task

### 14.1 Reference compose file, `.env.example`, README

- **`deploy/compose.yaml`.** One service `org-roam-pocket`, image
  `ghcr.io/masonfox/org-roam-pocket:latest` (what 14.2 publishes), `container_name` the same so
  the README's `docker exec` commands and the tunnel URL `http://org-roam-pocket:8080` work as
  written. No `ports:`. One network `tunnel`, `external: true`, `name: example-tunnel`
  (placeholder, documented in the file and the README). `restart: unless-stopped` with a comment
  on the deliberate exit 1 (batch 8 round 7). `env_file: .env` (required). Named volume
  `org-roam-pocket-data` at `/data`: a named volume is initialised from the image's `/data`
  (owner `node`, mode 700), so no host `chown` is needed; a bind mount would need one. Compose
  file secret `notes_deploy_key` from `./notes_deploy_key`, mounted at the default
  `/run/secrets/notes_deploy_key`.
- **Healthcheck.** The Dockerfile already has `HEALTHCHECK ... wget /healthz` (busybox wget), and
  compose inherits it, so the compose file adds none (a comment says so). Verified: the container
  became `healthy` in the local compose run.
- **`.env.example`.** Every key `config.ts` reads: `NOTES_REMOTE`, `NOTES_BRANCH`,
  `GIT_AUTHOR_NAME`, `GIT_AUTHOR_EMAIL`, `ROOT_NOTE_PATH`, `PORT`, `TZ`,
  `NOTES_DEPLOY_KEY_FILE`, `DATA_DIR`, `CONFLICTS_DIR`, `SSH_KNOWN_HOSTS_FILE`. Remote changed to
  the placeholder `git@github.com:example/notes.git`. `ENV_FILE` is left out on purpose: it names
  the env file itself (dev and tests), it is not set inside it.
- **Key-match check.** `scripts/env-example.test.ts` (in `npm test`, so in the required `unit`
  check) reads the key names from the source of `config.ts` (`get('X')`, `required('X')`,
  `nonEmpty(env, 'X')`) and compares the set with `.env.example` exactly; it also asserts the
  spec's named keys are among them, so a broken regex cannot pass with an empty set.
- **Compose check in CI.** `scripts/compose-check.mjs` copies the compose file into a temp dir
  with `.env.example` as `.env` and a dummy secret (`dummy, not a key`), runs
  `docker compose config --format json` and asserts on the resolved model. Plain Node, so it runs
  in the `docker-build` job (no npm install there) with the runner's Node. Added as a step of
  `docker-build`, named after the scenario; no job added or renamed.
- **README.** New section "Deployment" (replaces the batch 8 restart paragraph under "Run it
  locally", now a link): run steps (compose and plain `docker run`), volume layout, read-only
  mode, restart policy, `/healthz`, network and Access, the manual abort "until batch 10", and the
  14.3 hand-off checklist.

### 14.2 Image publication

- **`.github/workflows/publish.yml`**, a separate workflow, `on: push: branches: [main]` only (no
  `pull_request`, no `workflow_dispatch`), so the 7 required PR checks and their names are
  unchanged and PRs keep only building (ci.yml `docker-build`). Workflow permissions `{}`; the one
  job `publish` asks for `contents: read` and `packages: write`. Token: `GITHUB_TOKEN`; no new
  secret. Guard `if: github.repository == 'masonfox/org-roam-pocket'` (forks cannot push there).
  Concurrency is keyed per commit (`publish-${{ github.sha }}`, not cancelled): a shared group
  keeps only the newest pending run, so a push could lose its SHA tag (review round 1, spec-1).
  `latest` is guarded instead: just before pushing it, the job reads the head of `main`
  (`git ls-remote origin refs/heads/main`) and moves `latest` only if it is still this commit;
  an older or re-run job leaves it alone and says so.
- **Steps.** checkout, setup-buildx, build-push-action with `load: true` (same pins as ci.yml),
  tag `ghcr.io/masonfox/org-roam-pocket:<sha>`, labels `source`, `revision`, `created`, cache read
  from the `docker-build` scope (no `cache-to`, so the two workflows never write one scope at the
  same time); `scripts/docker-smoke.sh` on that image; `docker login ghcr.io` with the token on
  stdin; `docker push` the SHA tag and print the digest; the guarded `latest` push (above);
  `docker logout` (always). The image pushed is the exact image that passed the smoke test, not a rebuild.
- **Login without a new action.** `docker login --password-stdin` instead of
  `docker/login-action`, so no new third-party action (or pin) is added.
- **OCI labels.** Static labels in the Dockerfile (`source` =
  `https://github.com/masonfox/org-roam-pocket`, `title`, `description`), so local and CI builds
  carry them too; the workflow adds `revision` and `created` (the head commit's timestamp). No
  `licenses` label: the repository has no licence file.
- **Image contents.** `scripts/docker-smoke.sh` (run by `docker-build` on every PR and by publish
  before pushing) already failed on `.db` files and on `.org` files outside fixtures; it now also
  fails on any file named like key material or an env file (`*deploy_key*`, `id_rsa*`,
  `id_ed25519*`, `id_ecdsa*`, `id_dsa*`, `*.pem`, `*.key`, `*.p12`, `.env`, `.env.*`, `.orgids`;
  `/etc/ssl` and `/usr/share/ca-certificates` pruned, CA bundles are not keys), on private key
  armor under `/app`, `/data`, `/home`, `/root`, `/etc/ssh`, `/run` (system libraries carry the
  armor as strings, so the whole filesystem is not grepped), on a non-empty `/data` and on
  anything under `/run/secrets`.

## Acceptance criteria

- **AC1** `deploy/compose.yaml`: one service, the published image, no published port, an
  external tunnel network (placeholder), `restart: unless-stopped` with the reason, `/data`
  volume, `.env`, the key as a secret at `/run/secrets/notes_deploy_key`.
- **AC2** `docker compose config` passes with a dummy `.env` and secret, in CI (`docker-build`).
- **AC3** `.env.example` lists exactly the keys `config.ts` reads, placeholders only; checked by
  a test.
- **AC4** README deployment section with every item in the task, and the 14.3 checklist.
- **AC5** A publish workflow on pushes to `main` only, `GITHUB_TOKEN` with `packages: write` on
  that job only, SHA and `latest` tags, pinned actions, OCI `source` label; `actionlint` clean.
- **AC6** The image scan fails on notes, `.db` files, keys and env files.
- **AC7** No real remote, key or host in any file; hygiene green; no app behaviour changed.

## Test plan (spec scenarios this batch can test; all exist and pass)

| Spec scenario | Test or CI check |
| --- | --- |
| Compose file | `docker-build` step "Compose file: no published port, tunnel network (docker compose config)" (`scripts/compose-check.mjs`); also run locally, and with a mutation (a `ports:` entry and `restart: always`: both reported, exit 1) |
| Example file | `scripts/env-example.test.ts`, "Example file (deployment spec)": "lists exactly the keys apps/api/src/config.ts reads", "has placeholder values only: an example remote, an example.com email, no key", "loads as a valid configuration" |
| Image scan | `scripts/docker-smoke.sh` (in `docker-build` and in publish): "image listing: no .org files outside fixtures, no .db files" and "image listing: no key files, no private key armor, no env files, /data empty"; negative run against a throwaway image with `/app/.env` and `/app/notes_deploy_key` planted: both listed, FAIL |
| PR build | unchanged: `docker-build` builds on every PR (publish never runs on PRs) |
| Start the container, Healthy, Key missing (API side) | `docker-smoke.sh` (`/healthz` 200, ready line, `Writes disabled: no deploy key`), unchanged; plus a local compose run (below) |
| Key missing (UI side: More shows `Writes disabled: no deploy key`) | **pending batch 10** (task 10.4, the More tab's sync details); until then the README points operators to `/healthz` and the ready line |
| Missing required key, Clone missing, Log inspection, First start, Replace the container | unchanged, covered by earlier batches (`config.test.ts`, `api.test.ts`, `git-repo.test.ts`) |

Not testable here: publication itself (no push to `main` from a worker). Proven by `actionlint`
1.7.12 (with shellcheck; 0 errors in both workflows) and by the reasoning above; the coordinator
adds the real run URL and the pulled image's file listing to the PR after merge.

**Local compose run** (Windows, Docker 29.8.2, Compose v5.6.0; throwaway image `orp-b14:local`
via an override file, a fixture bare remote seeded into the volume, `example-tunnel` created and
removed): container `healthy`, `restart=unless-stopped`, no host ports, only on `example-tunnel`,
`.env` values in the environment, secret at `/run/secrets/notes_deploy_key`, `/data` got `cache`,
`conflicts`, `notes`; `/healthz` 200. Docker Desktop on Windows mounts the dummy secret as root
0777, so the app said `Writes disabled: key file permissions` (correct: on Linux the host file's
owner and mode are kept; the README says uid 1000, mode 600). A second run with no secret file:
Docker created an empty directory `notes_deploy_key/` in its place and the app started read-only
with `key file unusable` (documented in the README).

## What was built, and deviations

- Files: `deploy/compose.yaml`, `scripts/compose-check.mjs`, `scripts/env-example.test.ts`,
  `.github/workflows/publish.yml` (new); `.env.example`, `.github/workflows/ci.yml` (one step in
  `docker-build`), `Dockerfile` (labels only), `scripts/docker-smoke.sh` (key scan), `README.md`,
  `docs/review-batches-4-6.md` (section 4z and questions D1 to D3), `tasks.md`.
- **The image did not serve the PWA** (open item 1, resolved in the follow-up below). Found while
  writing the run steps: the image held only `/app/server.mjs`, and the server had no static
  route, so the spec's "Start the container" ("serves the PWA and API on one port") was not met.
- Read-only on purpose needs the `secrets:` entries removed: compose cannot make a file secret
  optional, and a missing file becomes an empty directory (documented).
- `publish` re-runs the smoke test without `SMOKE_SSH=1`: the SSH host-key check against
  github.com already runs in `docker-build` on the same commit, and a network hiccup there should
  not block publishing.

## Follow-up: PWA serving (open item 1, review question D1)

Coordinator decision: fix it in this batch, keeping clear of `apps/api/src/server.ts` (batch 9).

- **Dockerfile.** A `deps` stage installs the workspace; `build` (the API bundle) and a new `web`
  stage (`vite build`) run from it in parallel. The runtime stage copies `dist/index.html` and
  `dist/assets/` to `/app/public` (not `stories.html`, the component page). `.dockerignore`
  allows the web sources it needs (`apps/web/src`, the two HTML entries, the Vite and TS configs,
  `scripts/api-proxy.ts` which `vite.config.ts` imports); still no fixtures, notes or keys.
- **Serving: `apps/api/src/static.ts`, `registerStatic(app, dir)`.** Called from `main.ts` (the
  container entry) after `buildApp` and before `listen`, when `public/` exists next to the
  bundle; otherwise the API runs alone and logs that. `GET /` is `index.html` with
  `Cache-Control: no-cache`; `GET /assets/<file>` is a hashed Vite file with
  `public, max-age=31536000, immutable`; both send `nosniff`. No catch-all: the app uses hash
  routes, so only `/` needs the page, and nothing can shadow `/api` or `/healthz`. Any other path
  is Fastify's 404. An asset name must be one path segment of `[A-Za-z0-9._-]`, not starting
  with a dot and without `..`, so traversal (plain, encoded, backslash) is a 404 before the file
  system is read. The server's halted hook (503 while restarting) applies to these routes too.
- **Hand-written, not `@fastify/static`.** Two routes and a fixed content-type map are shorter
  than configuring the plugin to do only this (no directory listing, no index fallback on
  `/assets/`, no `send` dependency tree in the image), and the traversal rule is explicit and
  tested.
- **Tests.** `apps/api/test/static.test.ts` (temp dir): `/` returns the html with no-cache,
  assets with immutable caching and their content type, 14 traversal and unknown paths all 404
  without leaking file content, and `/healthz`, `/api/index` and `/api/*` 404s unchanged.
  `scripts/docker-smoke.sh`: `GET /` on the running container returns the PWA page with
  no-cache, and its main script is served as immutable. The image scans stay clean.
- `npm run dev` and the review kit are unchanged (Vite).

## Known debt (out of scope by the threat model)

- The image is single-architecture (amd64, the runner's). Multi-arch needs QEMU and a
  `platforms:` list; not added: Mason decided amd64 only is fine (open item 2).
- `docker login` stores the token in the runner's `~/.docker/config.json` for the job's
  duration; the runner is ephemeral and the job logs out at the end.
- No image signing or SBOM/provenance attestation.

## OPEN ITEMS (also in the review doc, questions D1 to D3; all decided)

1. ~~**The image does not serve the PWA.**~~ Resolved in this batch (see "Follow-up: PWA
   serving").
2. ~~**NAS architecture.**~~ Decided (Mason): amd64 only is fine; the image stays
   single-platform.
3. ~~**GHCR package visibility.**~~ Decided (Mason): the image is public. The first push creates
   the package private; after the first publish on `main`, the coordinator and Mason set it to
   public once in the GitHub package settings (in the 14.3 checklist).

## 14.3 hand-off checklist (for the owner and ops; not done here)

The same list is in the README, "Hand-off to ops (task 14.3)":

- [ ] After the first publish on `main`: GHCR package set to public once (package settings) and
      linked to the repository (coordinator with Mason).
- [ ] Dockge stack from `deploy/compose.yaml`, real tunnel network name, `.env` filled in, outside
      any git checkout; not started until the deploy key is in place.
- [ ] Cloudflare Access application limited to the owner, created first, on the planned hostname.
- [ ] Only then the tunnel public hostname to `http://org-roam-pocket:8080`.
- [ ] Check an unauthenticated request (private window or `curl -sI`) gets the Access page, never
      the app; stop until it does.
- [ ] Only after that the deploy key: made on the host for this only; public half added as a
      write deploy key on the notes repository; private half as `notes_deploy_key` in the stack
      directory, outside any git checkout (uid 1000, mode 600). Blind check: nobody pastes,
      prints or copies it; confirm with `ls -ln` and, after `docker compose up -d`
      (`--force-recreate` if started before), the ready line / `/healthz` saying writes are
      enabled.
- [ ] `docker port org-roam-pocket` prints nothing; restart policy `unless-stopped`; `healthy`.
- [ ] Ops card id recorded in the PR.

## Decision log

| Date | Who | Verdict | Notes |
| --- | --- | --- | --- |
| 2026-12-16 | Implementer | Proceed | No blocking product question. PWA-not-served gap recorded as open item 1, not fixed (app code, batch 9 overlap). |
| 2026-12-16 | Coordinator | Fix in batch | Open item 1 fixed here in a new module (`static.ts`) wired from `main.ts`; `server.ts` untouched. D2 and D3 stay open for Mason. |
| 2026-12-16 | Mason | Decided | D2: amd64 only, single platform kept. D3: the image is public; visibility set once after the first publish (14.3 checklist). |
