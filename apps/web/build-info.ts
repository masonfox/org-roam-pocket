/**
 * The build's identity (pocket-real-version): the release version (the root
 * package.json, the version CI releases) and the short commit it was built
 * from. Computed once per build and handed to the app as the compile-time
 * constants `__APP_VERSION__` and `__APP_COMMIT__` (see src/build-info.d.ts).
 *
 * Dependency-free on purpose: the root vitest.config.ts imports it without the
 * web app's Vite plugins, and the Docker `web` stage copies it on its own.
 */
import { execFileSync } from 'node:child_process';
import { readFileSync } from 'node:fs';

export interface BuildInfo {
  version: string;
  /** 7 lower-case hex characters, or `dev` when the build had no known commit. */
  commit: string;
}

/** The commit when nothing better is known (a local image build, no git). */
export const DEV_COMMIT = 'dev';

const HEX_SHA = /^[0-9a-f]{7,40}$/i;

/** A 7-to-40-character hex SHA, taken verbatim, as its first 7 lower-case characters, else null. */
function shortSha(value: string | null | undefined): string | null {
  return value && HEX_SHA.test(value) ? value.slice(0, 7).toLowerCase() : null;
}

/**
 * The build's version and commit. `COMMIT_SHA` (the Docker build arg, CI's
 * `github.sha`) wins when it is exactly a hex SHA (no padding); any other text is ignored, so it
 * never reaches the bundle. Then git's short SHA (its trailing newline trimmed), then `dev`.
 */
export function resolveBuildInfo({
  env,
  rootVersion,
  gitShortSha,
}: {
  env: Record<string, string | undefined>;
  rootVersion: string;
  gitShortSha: string | null;
}): BuildInfo {
  return {
    version: rootVersion,
    commit: shortSha(env.COMMIT_SHA) ?? shortSha(gitShortSha?.trim()) ?? DEV_COMMIT,
  };
}

/** `git rev-parse --short=7 HEAD` in this directory, or null on any failure. */
function gitHead(): string | null {
  try {
    return execFileSync('git', ['rev-parse', '--short=7', 'HEAD'], {
      cwd: new URL('.', import.meta.url),
      encoding: 'utf8',
      stdio: ['ignore', 'pipe', 'ignore'],
      timeout: 5_000,
    });
  } catch {
    return null;
  }
}

/** The root package.json's version (the release version). */
function rootVersion(): string {
  const pkg = JSON.parse(readFileSync(new URL('../../package.json', import.meta.url), 'utf8')) as {
    version: string;
  };
  return pkg.version;
}

/** Vite/Vitest `define` entries: each value is a JSON string literal. */
export function defines(info: BuildInfo): Record<string, string> {
  return {
    __APP_VERSION__: JSON.stringify(info.version),
    __APP_COMMIT__: JSON.stringify(info.commit),
  };
}

/** The defines for this build, from the environment, root package.json and git. */
export function buildDefines(): Record<string, string> {
  return defines(
    resolveBuildInfo({ env: process.env, rootVersion: rootVersion(), gitShortSha: gitHead() }),
  );
}
