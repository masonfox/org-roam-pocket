/**
 * The contrast check over tokens.css (theming spec, "Contrast guarantee"):
 * passes on the shipped tokens and fails, naming theme and pair, when a token
 * is edited below its minimum. Runs the same script as `npm run contrast`.
 */
import { spawnSync } from 'node:child_process';
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { afterAll, describe, expect, it } from 'vitest';

const ROOT = fileURLToPath(new URL('../../../', import.meta.url));
const STYLES = join(ROOT, 'apps/web/src/styles');
const tokens = readFileSync(join(STYLES, 'tokens.css'), 'utf8');
const scratch = mkdtempSync(join(tmpdir(), 'orp-contrast-'));

afterAll(() => rmSync(scratch, { recursive: true, force: true }));

function check(css: string) {
  const file = join(scratch, `tokens-${Math.random().toString(36).slice(2)}.css`);
  writeFileSync(file, css);
  const r = spawnSync(
    process.execPath,
    [join(ROOT, 'scripts/run-python.mjs'), join(STYLES, 'check-contrast.py'), file],
    { encoding: 'utf8' },
  );
  return { status: r.status, out: r.stdout + r.stderr };
}

/** Replace the value of `--name` inside the block for `theme` only. */
function editToken(css: string, theme: string, name: string, value: string): string {
  const start = css.indexOf(`[data-theme="${theme}"]`);
  const end = css.indexOf('}', start);
  const block = css.slice(start, end);
  const edited = block.replace(new RegExp(`(--${name}:\\s*)#[0-9A-Fa-f]{6}`), `$1${value}`);
  expect(edited).not.toBe(block);
  return css.slice(0, start) + edited + css.slice(end);
}

/** WCAG 2 contrast ratio of two `rrggbb` colours. */
function contrast(a: string, b: string): number {
  const luminance = (hex: string) => {
    const [r = 0, g = 0, bl = 0] = [0, 2, 4].map((i) => {
      const c = parseInt(hex.slice(i, i + 2), 16) / 255;
      return c <= 0.04045 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4;
    });
    return 0.2126 * r + 0.7152 * g + 0.0722 * bl;
  };
  const [hi, lo] = [luminance(a), luminance(b)].sort((x, y) => y - x) as [number, number];
  return (hi + 0.05) / (lo + 0.05);
}

describe('contrast check', () => {
  it('passes on the shipped tokens and prints the toast pairs', () => {
    const r = check(tokens);
    expect(r.status, r.out).toBe(0);
    expect(r.out).toContain('0 failure(s)');
    for (const theme of ['light', 'sepia', 'dark']) {
      expect(r.out).toMatch(new RegExp(`ok +${theme} +--toast-ink on --toast-surface`));
      expect(r.out).toMatch(new RegExp(`ok +${theme} +--toast-accent on --toast-surface`));
    }
  });

  it('fails and names theme and pair when toast text drops below 7:1', () => {
    // eslint-disable-next-line local/no-color-literals -- a deliberately below-AA test value
    const r = check(editToken(tokens, 'dark', 'toast-ink', '#8A8885'));
    expect(r.status).toBe(1);
    expect(r.out).toMatch(/FAIL dark +--toast-ink on --toast-surface/);
  });

  it('fails and names theme and pair when the toast accent drops below 4.5:1', () => {
    // eslint-disable-next-line local/no-color-literals -- a deliberately below-AA test value
    const accent = '#6F83C4';
    const surface = /\[data-theme="light"\][^}]*--toast-surface:\s*#([0-9A-Fa-f]{6})/.exec(
      tokens,
    )?.[1];
    expect(surface).toBeDefined();
    // Just under the minimum (4.49:1, which check-contrast.py prints rounded as
    // 4.49 but compares unrounded), so the test pins the 4.5:1 threshold itself.
    const ratio = contrast(accent.slice(1), surface!);
    expect(ratio).toBeGreaterThanOrEqual(4.485);
    expect(ratio).toBeLessThanOrEqual(4.499);
    const r = check(editToken(tokens, 'light', 'toast-accent', accent));
    expect(r.status).toBe(1);
    expect(r.out).toMatch(/FAIL light +--toast-accent on --toast-surface/);
  });

  it('passes and prints an ok line when the toast accent is just above 4.5:1', () => {
    // eslint-disable-next-line local/no-color-literals -- a deliberately near-threshold test value
    const accent = '#6F83C6';
    const surface = /\[data-theme="light"\][^}]*--toast-surface:\s*#([0-9A-Fa-f]{6})/.exec(
      tokens,
    )?.[1];
    expect(surface).toBeDefined();
    // Just over the minimum (4.51:1), the passing twin of the just-under case.
    const ratio = contrast(accent.slice(1), surface!);
    expect(ratio).toBeGreaterThanOrEqual(4.5);
    expect(ratio).toBeLessThanOrEqual(4.515);
    const r = check(editToken(tokens, 'light', 'toast-accent', accent));
    expect(r.status, r.out).toBe(0);
    expect(r.out).toMatch(/ok +light +--toast-accent on --toast-surface/);
  });

  it('fails when a status color drops below AA', () => {
    // eslint-disable-next-line local/no-color-literals -- a deliberately below-AA test value
    const r = check(editToken(tokens, 'sepia', 'status-queued', '#B89A60'));
    expect(r.status).toBe(1);
    expect(r.out).toMatch(/FAIL sepia +--status-queued on --sunken/);
  });

  it('fails when a toast token is missing', () => {
    const r = check(tokens.replace(/--toast-accent: #A9BEF5;/, ''));
    expect(r.status).toBe(1);
    expect(r.out).toContain('FAIL dark: --toast-accent or --toast-surface missing');
  });
});
