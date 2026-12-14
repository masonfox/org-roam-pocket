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
