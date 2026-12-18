# Tasks

## 1. Regression tests first

- [ ] 1.1 Add a MoreScreen test (in `apps/web/src/sync/sync-screens.test.tsx` or a new `apps/web/src/shell/screens/MoreScreen.test.tsx`): rendered without a `version` prop, the About "Version" row is never `0.0.0`, starts with the root `package.json` version and matches `/^\d+\.\d+\.\d+ \(([0-9a-f]{7}|dev)\)$/`; verify it fails on the current code (hardcoded `0.0.0`)

## 2. Build-time values

- [ ] 2.1 Add `apps/web/build-info.ts` (`resolveBuildInfo`, `buildDefines`) and `apps/web/test/build-info.test.ts` covering: valid 40-char `COMMIT_SHA` → first 7 lower-case; 7-char SHA kept; invalid or empty `COMMIT_SHA` → git value; git null → `dev`; invalid git output → `dev`; version taken from the given root version; define values are JSON string literals. Verify with `npx vitest run apps/web/test/build-info.test.ts`
- [ ] 2.2 Add the define plugin to `sharedPlugins()` in `apps/web/vite.shared.ts`, add `apps/web/build-info.ts` to `apps/web/tsconfig.node.json`, and add `define: buildDefines()` to root `vitest.config.ts`; verify `npm run typecheck` passes
- [ ] 2.3 Add `apps/web/src/build-info.d.ts` declaring `__APP_VERSION__` and `__APP_COMMIT__`; add `versionLabel` in `apps/web/src/shell/version.ts` with unit tests (`0.1.3`+`abc1234` → `0.1.3 (abc1234)`, `dev` → `0.1.3 (dev)`)

## 3. More > About

- [ ] 3.1 Replace the hardcoded `0.0.0` in `MoreScreen.tsx` with the optional `version` prop defaulting to `versionLabel(__APP_VERSION__, __APP_COMMIT__)` (commit in `font-code`); verify test 1.1 now passes and the existing More tests still pass
- [ ] 3.2 Add an e2e assertion (in `apps/web/e2e/a11y.spec.ts`'s More coverage or `smoke.spec.ts`) that the built app's About Version row starts with the root version and is not `0.0.0`; verify with `npm run e2e`, and that axe/layout checks for `more` stay green at 390/820/1280 px

## 4. Docker and CI

- [ ] 4.1 Dockerfile `web` stage: COPY `apps/web/build-info.ts`, add `ARG COMMIT_SHA=` just before `RUN npm run build`; add `!apps/web/build-info.ts` to `.dockerignore`; verify `docker build --build-arg COMMIT_SHA=$(git rev-parse HEAD) -t orp:ver .` succeeds and `docker run --rm --entrypoint sh orp:ver -c "grep -l <sha7> /app/public/assets/*.js"` finds it, and that `docker build -t orp:nosha .` also succeeds with `dev` in the bundle
- [ ] 4.2 `scripts/docker-smoke.sh`: check the main chunk contains the root version, and the SHA's first 7 characters when `COMMIT_SHA` is set; verify by running it against both images from 4.1
- [ ] 4.3 `.github/workflows/ci.yml`: `build-args: COMMIT_SHA=${{ github.sha }}` on the `docker-build` and `publish` build steps and `COMMIT_SHA: ${{ github.sha }}` on both smoke steps; verify `npx vitest run scripts/ci-checks.test.ts` passes and the YAML parses

## 5. Release and integration

- [ ] 5.1 Bump root `package.json` and the two root entries in `package-lock.json` to 0.1.3; verify `npm ci` leaves the lockfile unchanged
- [ ] 5.2 Run `npm run lint`, `npm run typecheck`, `npm test`, `npm run contrast`, `npm run hygiene`, `npm run e2e`; all pass
