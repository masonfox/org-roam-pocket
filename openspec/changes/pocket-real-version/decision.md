# Decision: pocket-real-version

Classification: `user-facing`

## Acceptance criteria

- AC1: More > About's Version row shows the root `package.json` version and the 7-character commit SHA of the build (`0.1.3 (abc1234)`), or `0.1.3 (dev)` when the build had no commit; it never shows `0.0.0`.
- AC2: Both values are injected at build time (a Vite `define` supplied by the shared plugin list, fed by the Docker `COMMIT_SHA` build arg or git); no version or SHA text is hardcoded in app source. Root `vitest.config.ts` supplies the same defines so tests compile and run.
- AC3: `docker build --build-arg COMMIT_SHA=<40-char sha> .` produces an image whose `/app/public/assets/*.js` contains the version and `<sha>`'s first 7 characters; `docker build .` with no SHA still succeeds and the bundle reports `dev`. An invalid `COMMIT_SHA` is ignored.
- AC4: Root version bumped 0.1.2 → 0.1.3 (patch) in `package.json` and the root entries of `package-lock.json`, per the CI convention.
- AC5: `lint`, `typecheck`, `unit`, `conformance`, `contrast`, `hygiene`, `docker-build` and `e2e` stay green; the More screen keeps passing axe and the 390/820/1280 px layout checks.

## Test plan

| AC | Test and expected result |
| --- | --- |
| AC1 | **Regression (fails before, passes after):** MoreScreen test (task 1.1) renders More without a `version` prop: Version row matches `/^\d+\.\d+\.\d+ \(([0-9a-f]{7}\|dev)\)$/`, starts with root `package.json` version, is not `0.0.0`. Fails today (`0.0.0`). Plus `versionLabel` unit tests (`0.1.3 (abc1234)`, `0.1.3 (dev)`) and an e2e assertion on the built app's More screen (task 3.2): Version starts with the root version. |
| AC2 | `apps/web/test/build-info.test.ts`: 40-char `COMMIT_SHA` → first 7 lower-case; 7-char kept; invalid/empty → git value; git null or invalid → `dev`; version from root package.json; defines are JSON string literals. `grep -rln --exclude='*.test.*' "0\.0\.0\|0\.1\.3" apps/web/src` finds no version text in non-test app source. `npm run typecheck` passes with the `.d.ts`. |
| AC3 | Manual/CI: `docker build --build-arg COMMIT_SHA=$(git rev-parse HEAD) -t orp:ver .` then `docker run --rm --entrypoint sh orp:ver -c 'grep -l "$(git rev-parse --short=7 HEAD)" /app/public/assets/*.js'` (sha substituted on the host) prints the main chunk; `docker build -t orp:nosha .` succeeds and its chunk contains `dev` next to the version. `scripts/docker-smoke.sh` asserts version (and SHA when `COMMIT_SHA` set) in CI's `docker-build` and `publish`. |
| AC4 | `node -p "require('./package.json').version"` → `0.1.3`; `npm ci` leaves `package-lock.json` unchanged; `publish`'s version step reads `0.1.3 (changed from 0.1.2)` on merge. |
| AC5 | `npm run lint && npm run typecheck && npm test && npm run contrast && npm run hygiene && npm run e2e` locally; CI checks all green on the PR including `docker-build` and `conformance`; `e2e/a11y.spec.ts` `more` axe and layout cases pass. |

## Verdict: proceed

Reasons: small, build-time only, no new infrastructure or dependencies; every value has a defined fallback, so no environment can fail the build.

Assumptions (decided, not asked):
- Format with no commit is `0.1.3 (dev)` (kept rather than hidden, so a locally built image is visibly not a CI build).
- The resolver lives in a new dependency-free `apps/web/build-info.ts` rather than inside `vite.shared.ts`, so the root vitest config can import it without the React/Tailwind plugins. This means one new allow-list line in `.dockerignore` and one COPY in the Dockerfile.
- Defines are injected by a plugin in `sharedPlugins()`, so `vite.config.ts` and `fixture-server.ts` need no edits.
- On pull requests CI stamps `github.sha` (the merge commit); PR images are never published, so this is acceptable.
- Delta specs ADD requirements to `app-shell` and `deployment`, which exist only in the unarchived `org-roam-pocket-mvp` change (`openspec/specs/` is empty), so no Purpose section and no MODIFIED blocks.

Risks:
- Service worker caching: the label is in the hashed main chunk, so a new build yields a new precache list, a new worker and cache; the page shows the new version after the existing "new version, Reload". The old label until then is correct (it is what runs). No SW change.
- Vitest globals: undefined unless root `vitest.config.ts` defines them; covered by task 2.2 and the AC1 regression test (which would throw `ReferenceError` otherwise).
- Docker cache busting: `ARG COMMIT_SHA` only in the `web` stage after its COPYs; `deps`/`build` stay cached; `publish` on main shares the SHA with `docker-build` and reuses its cache.
- Dev server computes the SHA once at start; a later local commit is not reflected until restart (accepted).

## Coordinator review (dev bot)

Verdict: `proceed` (no changes required to the proposal).

- Scope matches the ask; non-goals respected (no API endpoint, no new infra).
- On pull_request CI the stamped SHA is the merge commit, not the branch head; acceptable, PR images are never published.
- The published main image must carry the main commit SHA (`github.sha` on push): the `publish` job passes `COMMIT_SHA` as a build arg and its smoke step checks it (task 4.3).
- The regression test (task 1.1) stays failing-before / passing-after: it is run against the unfixed code first and the failing output is recorded below.

### Regression test, failing before the fix (task 1.1)

`npx vitest run apps/web/src/shell/screens/MoreScreen.test.tsx` on the unfixed code (commit after f368342, MoreScreen still hardcodes `0.0.0`):

```
 FAIL  apps/web/src/shell/screens/MoreScreen.test.tsx > More > About: build version (pocket-real-version) > shows the root package version and the build commit, never 0.0.0
AssertionError: expected '0.0.0' not to be '0.0.0' // Object.is equality
 ❯ apps/web/src/shell/screens/MoreScreen.test.tsx:32:25
     32|     expect(version).not.toBe('0.0.0');

 Test Files  1 failed (1)
      Tests  1 failed (1)
```

### Implementation evidence (2026-12-17)

- Final head checks: `npm run lint`, `npm run typecheck`, `npm test` (102 files, 3705 passed, 2 skipped), `npm run contrast`, `npm run hygiene`, `npm run e2e` (151 passed, including the More axe and 390/820/1280 px layout cases): all green.
- Docker (local, Docker 29.8.2): `--build-arg COMMIT_SHA=<head>` stamps `0.1.3` and the short SHA in the main chunk; no arg stamps `0.1.3 (dev)`; `COMMIT_SHA='<script>'` is ignored (`dev`). `scripts/docker-smoke.sh` passes for both images and fails for a wrong or malformed `COMMIT_SHA`.
- Multi-review: 6 lenses (a11y/UX PASS), 3 deduped findings (padded `COMMIT_SHA` accepted, smoke grep option parsing, tests not asserting the exact commit), all verified and fixed; round 2 (correctness, security) PASS.
- Assumption: the e2e test computes the expected label with `buildDefines()` in the same environment as the `vite build` that `npm run e2e` runs first.
