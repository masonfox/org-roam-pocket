# Design

## Context

See proposal.md for motivation. Facts that shape the approach (checked in the code on 2026-12-17):

- The release version is the root `package.json` (0.1.2; `publish` in `.github/workflows/ci.yml` reads it). `apps/web/package.json` stays 0.0.0 and is not a source.
- `apps/web/vite.shared.ts` owns `sharedPlugins()`, used by both `vite.config.ts` (build, preview, e2e, screenshot harness) and `apps/web/scripts/fixture-server.ts` (`npm run dev` / `review`, `configFile: false`). Neither has a `define` today.
- Unit tests run under the **root** `vitest.config.ts`, which does not use the web Vite config or its plugins. Any global constant the components read must also be defined there, or the MoreScreen tests throw `ReferenceError`.
- Docker: `.dockerignore` is an allow-list and excludes `.git`; the `deps` stage COPYs the root `package.json` to `/src`, and `web` is `FROM deps`, so `/src/package.json` is readable from `apps/web/` as `../../package.json`. `node:24-alpine` has no `git` binary, so `git rev-parse` fails there (no `.git` either). Any new file the web build imports must be added both to `.dockerignore`'s allow-list and to the `web` stage's `COPY` list.
- The service worker (`sw-plugin.ts`) precaches the emitted files and names its cache from a hash of that list. The version string lives inside the hashed main JS chunk, so a new version or commit changes the chunk name, the precache list, the worker and its cache.

## Goals / Non-Goals

**Goals:** version + short SHA computed once per build, available to app code as constants, correct in `vite build`, the dev/review server, unit tests and the Docker image.

**Non-Goals:** showing the server's (API) version; a `/api/version` endpoint; build time/date; changing the OCI labels (already set by `publish`); syncing workspace package versions.

## Decisions

1. **Vite `define` of `__APP_VERSION__` and `__APP_COMMIT__`**, provided by a small plugin added to `sharedPlugins()` (its `config()` hook returns `{ define }`). One place covers `vite.config.ts` and `fixture-server.ts` without touching either. Alternative `import.meta.env.VITE_*` was rejected: it reads from env files/vars, not package.json, and is easy to set by accident.
2. **Resolver in a dependency-free module `apps/web/build-info.ts`** exporting `resolveBuildInfo({ env, rootVersion, gitShortSha })` (pure, injectable) and `buildDefines()` (reads `../../package.json` via `import.meta.url`, runs `git rev-parse --short=7 HEAD` with `execFileSync`, stdio ignored, short timeout, any failure → null). Kept out of `vite.shared.ts` so the root `vitest.config.ts` can import it without pulling React/Tailwind plugins. Cost: one new file in the Docker allow-list and COPY.
3. **Commit rule:** `COMMIT_SHA` used only if it matches `/^[0-9a-f]{7,40}$/i`, lower-cased and cut to 7; else git's short SHA (also validated); else `dev`. Validation keeps arbitrary build-arg text out of the bundle.
4. **Display:** a pure `versionLabel(version, commit)` in `apps/web/src/shell/version.ts` → `0.1.3 (abc1234)` / `0.1.3 (dev)`. `(dev)` is kept rather than dropped so a locally built image is visibly not a CI build. `MoreScreen` takes an optional `version` prop defaulting to the label from the constants (tests can pass explicit values); the commit part uses `font-code` like Branch head.
5. **Typing:** `apps/web/src/build-info.d.ts` declares both constants as `string` (included by `apps/web/tsconfig.json`'s `src/**/*.ts`). `apps/web/build-info.ts` is added to `tsconfig.node.json`'s include. Root `vitest.config.ts` gets `define: buildDefines()` so tests see the real root version.
6. **Docker:** `ARG COMMIT_SHA=` in the `web` stage only, placed after the COPY lines and just before `RUN npm run build` (a stage ARG is exported to `RUN` as an env var). `deps` and `build` stages keep their cache; the `web` stage rebuilds when the SHA changes, which it does anyway on source changes.
7. **CI:** `build-args: COMMIT_SHA=${{ github.sha }}` on both `docker/build-push-action` steps. On push to main both jobs get the same SHA, so `publish` still reuses `docker-build`'s cache. On pull requests `github.sha` is the merge commit; acceptable (PR images are never published).
8. **Smoke:** `scripts/docker-smoke.sh` reads the root version from `package.json` and checks the main chunk inside the image contains it; when `COMMIT_SHA` is set in its env, it also checks for the first 7 characters. CI passes `COMMIT_SHA` to the smoke step.

## Risks / Trade-offs

- [Service worker serves the old shell] → Intended: it shows what is actually running. New chunk hash → new worker → existing "new version, Reload" flow; after reload the new label shows. Covered by the existing sw-plugin test that the cache name changes with the precache list; no SW change needed.
- [vitest globals undefined] → defined in root `vitest.config.ts`; a unit test renders MoreScreen without the prop and asserts the root version.
- [Docker cache busting] → ARG confined to the `web` stage, after COPYs.
- [git missing or slow in some environment] → `execFileSync` with timeout, errors swallowed → `dev`.
- [Dev server shows a stale SHA after a new local commit] → defines are computed at server start; accepted for dev.
- [The root version could appear elsewhere in the chunk] → smoke check is a sanity check; the unit and e2e tests are the precise checks.

## Migration Plan

None: build-time only. Rollback is a revert; an image built without the arg shows `(dev)`.
