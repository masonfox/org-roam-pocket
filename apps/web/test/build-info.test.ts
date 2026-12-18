/**
 * pocket-real-version, task 2.1: the build's version and commit, as the
 * Vite and Vitest defines stamp them into the app.
 */
import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { buildDefines, defines, resolveBuildInfo } from '../build-info';

const SHA40 = 'ABCDEF0123456789abcdef0123456789abcdef01';
const resolve = (commitSha: string | undefined, gitShortSha: string | null) =>
  resolveBuildInfo({ env: { COMMIT_SHA: commitSha }, rootVersion: '0.1.3', gitShortSha });

describe('build info (pocket-real-version)', () => {
  it('takes a 40-character COMMIT_SHA as its first 7 characters, lower-cased', () => {
    expect(resolve(SHA40, 'fedcba9').commit).toBe('abcdef0');
  });

  it('keeps a 7-character COMMIT_SHA', () => {
    expect(resolve('abc1234', 'fedcba9').commit).toBe('abc1234');
  });

  it.each([
    ['empty', ''],
    ['unset', undefined],
    ['not hex', 'not-a-sha'],
    ['too short', 'abc12'],
    ['too long', `${SHA40}0`],
    ['markup', '<script>'],
  ])('ignores a COMMIT_SHA that is %s and uses git', (_, value) => {
    expect(resolve(value, 'fedcba9\n').commit).toBe('fedcba9');
  });

  it.each([
    ['padded with spaces', ' abc1234 '],
    ['ending in a newline', 'abc1234\n'],
  ])('ignores a COMMIT_SHA %s (validated verbatim, not trimmed)', (_, value) => {
    expect(resolve(value, null).commit).toBe('dev');
    expect(resolve(value, 'fedcba9\n').commit).toBe('fedcba9');
  });

  it('falls back to dev with no git', () => {
    expect(resolve(undefined, null).commit).toBe('dev');
  });

  it('falls back to dev when git prints something that is not a SHA', () => {
    expect(resolve(undefined, 'fatal: not a git repository').commit).toBe('dev');
  });

  it('takes the version from the given root version', () => {
    expect(resolve(undefined, null).version).toBe('0.1.3');
  });

  it('gives the defines as JSON string literals', () => {
    expect(defines({ version: '0.1.3', commit: 'abc1234' })).toEqual({
      __APP_VERSION__: '"0.1.3"',
      __APP_COMMIT__: '"abc1234"',
    });
  });

  it('reads the version from the root package.json for this build', () => {
    const root = JSON.parse(
      readFileSync(new URL('../../../package.json', import.meta.url), 'utf8'),
    ) as { version: string };
    const d = buildDefines();
    expect(JSON.parse(d.__APP_VERSION__ ?? '')).toBe(root.version);
    expect(JSON.parse(d.__APP_COMMIT__ ?? '')).toMatch(/^([0-9a-f]{7}|dev)$/);
  });
});
