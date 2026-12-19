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
const generated = readFileSync(join(STYLES, 'themes.generated.css'), 'utf8');
const scratch = mkdtempSync(join(tmpdir(), 'orp-contrast-'));

afterAll(() => rmSync(scratch, { recursive: true, force: true }));

/** Runs the script over a tokens file and a generated themes file, as `npm run contrast` does. */
function check(css: string, themed: string = generated) {
  const id = Math.random().toString(36).slice(2);
  const files = [`tokens-${id}.css`, `themes-${id}.css`].map((f) => join(scratch, f));
  writeFileSync(files[0]!, css);
  writeFileSync(files[1]!, themed);
  const r = spawnSync(
    process.execPath,
    [join(ROOT, 'scripts/run-python.mjs'), join(STYLES, 'check-contrast.py'), ...files],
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

/** `#rrggbb` of a gray level, built at run time so no color literal sits in this file. */
const gray = (n: number) => `#${n.toString(16).padStart(2, '0').repeat(3)}`;
const rgb = (hex: string) => hex.slice(1);

/**
 * The gray whose WORST ratio over `grounds` is the closest to `target` from the
 * side wanted: `'under'` (below it) or `'over'` (at or above it). `darker`
 * grays are searched when the grounds are light, lighter ones otherwise.
 */
function grayNear(
  grounds: string[],
  target: number,
  side: 'under' | 'over',
  levels: number[],
): { hex: string; ratio: number } {
  let best: { hex: string; ratio: number } | undefined;
  for (const n of levels) {
    const hex = gray(n);
    const ratio = Math.min(...grounds.map((g) => contrast(rgb(hex), rgb(g))));
    const ok = side === 'under' ? ratio < target : ratio >= target;
    const better = !best || (side === 'under' ? ratio > best.ratio : ratio < best.ratio);
    if (ok && better) best = { hex, ratio };
  }
  if (!best) throw new Error('no gray found');
  return best;
}

/** The value of `--name` in the block of `theme`. */
function valueOf(css: string, theme: string, name: string): string {
  const start = css.indexOf(`[data-theme="${theme}"]`);
  const m = new RegExp(`--${name}:\\s*(#[0-9A-Fa-f]{6})`).exec(css.slice(start));
  if (!m) throw new Error(`no --${name} in ${theme}`);
  return m[1]!;
}

const LIGHT_LEVELS = Array.from({ length: 256 }, (_, i) => i); // 0..255: for light grounds, darker is stronger
const DARK_LEVELS = [...LIGHT_LEVELS].reverse();

describe('contrast check, two tiers', () => {
  it('passes on the shipped files, naming both tiers, with pocket syntax at AA', () => {
    const r = check(tokens);
    expect(r.status, r.out).toBe(0);
    expect(r.out).toContain('3 strict and 18 floor theme(s) checked, 0 failure(s)');
    expect(r.out).toMatch(/^ok +light +--ink on --surface: +\d+\.\d+ \(min 7\.0, strict\)$/m);
    expect(r.out).toMatch(/^ok +gruvbox-dark +--ink on --surface: +\d+\.\d+ \(min 4\.5, floor\)$/m);
    expect(r.out).toMatch(/^info +gruvbox-dark +--muted on --surface/m);
    for (const theme of ['light', 'sepia', 'dark']) {
      for (const token of ['keyword', 'string', 'function', 'number', 'type', 'comment']) {
        for (const ground of ['surface', 'raised', 'sunken']) {
          expect(r.out).toMatch(
            new RegExp(
              `^ok +${theme} +--syn-${token} on --${ground}: +\\d+\\.\\d+ \\(min 4\\.5, strict\\)$`,
              'm',
            ),
          );
        }
      }
    }
  });

  it('keeps pocket in the strict tier: the same ink that passes a themed half fails Sepia', () => {
    const grounds = ['surface', 'raised', 'sunken'].map((g) => valueOf(tokens, 'sepia', g));
    const mid = grayNear(grounds, 7, 'under', LIGHT_LEVELS); // under 7:1 but still well over 4.5:1
    expect(mid.ratio).toBeGreaterThan(5);
    const sepia = check(editToken(tokens, 'sepia', 'ink', mid.hex));
    expect(sepia.status).toBe(1);
    expect(sepia.out).toMatch(/FAIL sepia +--ink on --(surface|raised|sunken)/);
    const themedGrounds = ['surface', 'raised', 'sunken'].map((g) =>
      valueOf(generated, 'github-light', g),
    );
    const themedInk = grayNear(themedGrounds, 5, 'over', LIGHT_LEVELS);
    const themed = check(tokens, editToken(generated, 'github-light', 'ink', themedInk.hex));
    expect(themed.status, themed.out).toBe(0);
  });

  it('asserts the strict list is exactly Light, Sepia and Dark', () => {
    const script = readFileSync(join(STYLES, 'check-contrast.py'), 'utf8');
    expect(/^STRICT = \("light", "sepia", "dark"\)$/m.test(script)).toBe(true);
    const floor = /^FLOOR = \(([\s\S]*?)\n\)/m.exec(script)?.[1] ?? '';
    for (const pocket of ['light', 'sepia', 'dark']) expect(floor).not.toContain(`"${pocket}"`);
    expect([...floor.matchAll(/"([\w-]+)"/g)]).toHaveLength(18);
  });

  it('fails a themed half whose ink is 4.49:1 on its sunken ground, and passes it at 4.5:1', () => {
    const grounds = ['surface', 'raised', 'sunken'].map((g) =>
      valueOf(generated, 'github-light', g),
    );
    const under = grayNear(grounds, 4.5, 'under', LIGHT_LEVELS);
    expect(under.ratio).toBeGreaterThan(4.3);
    const failing = check(tokens, editToken(generated, 'github-light', 'ink', under.hex));
    expect(failing.status).toBe(1);
    expect(failing.out).toMatch(/FAIL github-light +--ink on --sunken/);
    const over = grayNear(grounds, 4.5, 'over', LIGHT_LEVELS);
    expect(over.ratio).toBeLessThan(4.7);
    const passing = check(tokens, editToken(generated, 'github-light', 'ink', over.hex));
    expect(passing.status, passing.out).toBe(0);
  });

  it('fails a themed status color under 3:1 on its surface, and passes it at 3:1', () => {
    const grounds = ['surface', 'raised', 'sunken'].map((g) => valueOf(generated, 'nord-dark', g));
    const under = grayNear(grounds, 3, 'under', DARK_LEVELS);
    expect(under.ratio).toBeGreaterThan(2.8);
    const failing = check(tokens, editToken(generated, 'nord-dark', 'status-saved', under.hex));
    expect(failing.status).toBe(1);
    expect(failing.out).toMatch(/FAIL nord-dark +--status-saved on --(surface|raised|sunken)/);
    const over = grayNear(grounds, 3, 'over', DARK_LEVELS);
    const passing = check(tokens, editToken(generated, 'nord-dark', 'status-saved', over.hex));
    expect(passing.status, passing.out).toBe(0);
  });

  it('fails a themed on-accent under 3:1 over accent, and prints it as info between 3:1 and 4.5:1', () => {
    const accent = valueOf(generated, 'github-light', 'accent');
    const under = grayNear([accent], 3, 'under', DARK_LEVELS);
    const failing = check(tokens, editToken(generated, 'github-light', 'on-accent', under.hex));
    expect(failing.status).toBe(1);
    expect(failing.out).toMatch(
      /FAIL github-light +--on-accent on --accent: +2\.\d\d \(min 3\.0, floor\)/,
    );
    const between = grayNear([accent], 3.4, 'over', DARK_LEVELS);
    expect(between.ratio).toBeLessThan(4.5);
    const passing = check(tokens, editToken(generated, 'github-light', 'on-accent', between.hex));
    expect(passing.status, passing.out).toBe(0);
    expect(passing.out).toMatch(/^info +github-light +--on-accent on --accent: +3\.\d\d /m);
  });

  it('passes a dim org color in a themed half and prints it as info', () => {
    const grounds = ['surface', 'raised', 'sunken'].map((g) =>
      valueOf(generated, 'github-light', g),
    );
    const dim = grayNear(grounds, 1.6, 'over', [...LIGHT_LEVELS]);
    const r = check(tokens, editToken(generated, 'github-light', 'org-date', dim.hex));
    expect(r.status, r.out).toBe(0);
    expect(r.out).toMatch(/^info +github-light +--org-date on --surface: +1\.\d\d /m);
  });

  it('keeps the toast pairs strict in a themed half', () => {
    const r = check(tokens, editToken(generated, 'gruvbox-dark', 'toast-ink', gray(0x80)));
    expect(r.status).toBe(1);
    expect(r.out).toMatch(/FAIL gruvbox-dark +--toast-ink on --toast-surface/);
  });

  it('fails a pocket syntax token under 4.5:1 and names theme and pair', () => {
    const r = check(
      tokens.replace(
        /(\[data-theme="dark"\][^}]*)--syn-comment: var\(--muted\);/,
        `$1--syn-comment: ${gray(0x40)};`,
      ),
    );
    expect(r.status).toBe(1);
    expect(r.out).toMatch(/FAIL dark +--syn-comment on --surface/);
  });

  it('fails a block that is in neither tier, naming it', () => {
    const extra = `${generated}\n[data-theme="mystery-dark"] {\n  color-scheme: dark;\n}\n`;
    const r = check(tokens, extra);
    expect(r.status).toBe(1);
    expect(r.out).toContain('FAIL unclassified theme block mystery-dark');
  });

  it('fails when a themed half has no block, or a block has no color-scheme', () => {
    const without = generated.replace(
      /\/\* Nord Snow \*\/\n\[data-theme="nord-light"\] \{[^}]*\}\n/,
      '',
    );
    expect(without).not.toBe(generated);
    const missing = check(tokens, without);
    expect(missing.status).toBe(1);
    expect(missing.out).toContain('FAIL theme nord-light missing');
    const noScheme = check(tokens, generated.replace(/color-scheme: dark;/, ''));
    expect(noScheme.status).toBe(1);
    expect(noScheme.out).toMatch(/FAIL [\w-]+: color-scheme missing/);
  });
});
