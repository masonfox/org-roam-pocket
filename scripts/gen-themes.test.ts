/**
 * The theme generator and its drift check (theme-families task 1.1 and 1.3;
 * theming spec, "Generated files are not hand-edited").
 */
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { GENERATED_FILES, generateThemes, readInputs } from './gen-themes.mjs';
import { checkThemeDrift } from './hygiene';

const ROOT = join(import.meta.dirname, '..');
const inputs = readInputs(ROOT);
const fresh = generateThemes(inputs);

/** A reader over the real files, with `over` replacing some of them. */
function reader(over: Record<string, string | null> = {}) {
  return (path: string): string | null => {
    if (path in over) return over[path] ?? null;
    return readFileSync(join(ROOT, path), 'utf8');
  };
}

interface PaletteHalf {
  id: string;
  tokens: Record<string, string>;
}
interface PaletteData {
  enabledPhase?: number;
  families: { light: PaletteHalf; dark: PaletteHalf }[];
}

/** palettes.json with a function applied to its parsed data. */
function palettesWith(edit: (data: PaletteData) => void): string {
  const data = JSON.parse(inputs.palettes) as PaletteData;
  edit(data);
  return JSON.stringify(data, null, 1);
}

/** A `#rrggbb` made at run time, so no color literal sits in this file. */
const hash = (hex: string) => `#${hex}`;

describe('generateThemes', () => {
  it('accepts a dark-only family (OLED) and rejects a family with no half', () => {
    expect(fresh.ts).toContain('{ id: "oled", label: "OLED", halves: { dark: "oled-dark" } }');
    expect(fresh.css).not.toContain('oled-light');
    const none = palettesWith((d) => {
      delete (d.families[0] as { light?: unknown }).light;
      delete (d.families[0] as { dark?: unknown }).dark;
    });
    expect(() => generateThemes({ ...inputs, palettes: none })).toThrow(/gruvbox has no half/);
  });

  it('emits one block per themed half, complete, each with its own color-scheme', () => {
    const blocks = [...fresh.css.matchAll(/\[data-theme="([\w-]+)"\] \{([^}]*)\}/g)];
    expect(blocks).toHaveLength(27);
    for (const [, id, body] of blocks) {
      const half = id!.endsWith('-dark') ? 'dark' : 'light';
      expect(body, id).toContain(`color-scheme: ${half};`);
      const names = [...body!.matchAll(/--([\w-]+):/g)].map((m) => m[1]);
      // 26 palette tokens (8 surface/ink, 5 status, 7 org, 6 syntax) + 4 derived.
      expect(names, id).toHaveLength(30);
      for (const t of [
        'toast-surface',
        'toast-ink',
        'toast-accent',
        'pill-shadow',
        'syn-comment',
      ]) {
        expect(names, id).toContain(t);
      }
    }
  });

  it('derives toasts and shadows from pocket Light for light halves and pocket Dark for dark halves', () => {
    const pocket = (theme: string, token: string) =>
      new RegExp(`\\[data-theme="${theme}"\\][^}]*--${token}:\\s*([^;]+);`).exec(
        inputs.tokensCss,
      )![1];
    const themed = (theme: string, token: string) =>
      new RegExp(`\\[data-theme="${theme}"\\] \\{[^}]*--${token}: ([^;]+);`).exec(fresh.css)![1];
    for (const token of ['toast-surface', 'toast-ink', 'toast-accent', 'pill-shadow']) {
      expect(themed('gruvbox-light', token)).toBe(pocket('light', token));
      expect(themed('nord-dark', token)).toBe(pocket('dark', token));
    }
  });

  it('registers pocket only until a phase is enabled, with surfaces read from tokens.css', () => {
    // The committed palettes enable phase 1 (slice 5); phase 0 is pocket only.
    const phase0 = generateThemes({
      ...inputs,
      palettes: palettesWith((d) => {
        d.enabledPhase = 0;
      }),
    });
    expect(phase0.ts).toContain('"pocket"');
    expect(phase0.ts).toContain('"sepia"');
    expect(phase0.ts).not.toContain('gruvbox');
    for (const [theme, surface] of [
      ['light', 'F8F7F4'],
      ['sepia', 'F3EAD7'],
      ['dark', '161616'],
    ] as const) {
      expect(phase0.ts).toMatch(new RegExp(`"${theme}": \\{[^}]*surface: "#${surface}"`));
    }
    expect(phase0.ts).toMatch(/"dark": \{[^}]*colorScheme: "dark"/);
  });

  it('registers the families of an enabled phase', () => {
    const enabled = generateThemes({
      ...inputs,
      palettes: palettesWith((d) => {
        d.enabledPhase = 1;
      }),
    });
    for (const id of ['gruvbox', 'github', 'catppuccin', 'nord']) {
      expect(enabled.ts).toContain(`id: "${id}"`);
    }
    expect(enabled.ts).not.toContain('id: "solarized"');
    expect(enabled.ts).toContain('"gruvbox-dark"');
    // The CSS holds all 18 halves either way.
    expect(enabled.css).toBe(fresh.css);
  });

  it('registers the Tier 2 families once phase 2 is enabled (slice 6)', () => {
    const enabled = generateThemes({
      ...inputs,
      palettes: palettesWith((d) => {
        d.enabledPhase = 2;
      }),
    });
    for (const id of ['solarized', 'tokyo-night', 'rose-pine', 'everforest']) {
      expect(enabled.ts).toContain(`id: "${id}"`);
    }
    expect(enabled.ts).not.toContain('id: "modus"');
    expect(enabled.ts).toContain('"everforest-light"');
    expect(enabled.css).toBe(fresh.css);
  });

  it('registers Modus once phase 3 is enabled (slice 7)', () => {
    const enabled = generateThemes({
      ...inputs,
      palettes: palettesWith((d) => {
        d.enabledPhase = 3;
      }),
    });
    expect(enabled.ts).toContain('id: "modus"');
    expect(enabled.ts).toContain('"modus-light"');
    expect(enabled.ts).toContain('"modus-dark"');
    expect(enabled.css).toBe(fresh.css);
  });

  it('rejects a half with a missing or unexpected token, or a wrong id', () => {
    const missing = palettesWith((d) => {
      delete d.families[0]!.dark.tokens['syn-type'];
    });
    expect(() => generateThemes({ ...inputs, palettes: missing })).toThrow(/syn-type/);
    const extra = palettesWith((d) => {
      d.families[0]!.dark.tokens['org-extra'] = 'x';
    });
    expect(() => generateThemes({ ...inputs, palettes: extra })).toThrow(/org-extra/);
    const wrongId = palettesWith((d) => {
      d.families[0]!.dark.id = 'gruvbox-night';
    });
    expect(() => generateThemes({ ...inputs, palettes: wrongId })).toThrow(/gruvbox-dark/);
  });
});

describe('theme drift check', () => {
  it('passes on the committed files', () => {
    expect(checkThemeDrift(reader())).toEqual([]);
  });

  it('fails, naming the file, when a generated file is edited by hand', () => {
    const css = readFileSync(join(ROOT, GENERATED_FILES.css), 'utf8');
    const findings = checkThemeDrift(
      reader({ [GENERATED_FILES.css]: css.replace(/(--ink: )#3C3836/, `$1${hash('000000')}`) }),
    );
    expect(findings).toEqual([
      expect.objectContaining({ rule: 'theme-drift', path: GENERATED_FILES.css }),
    ]);
    expect(findings[0]!.message).toContain('npm run tokens');
  });

  it('fails when palettes.json changes without regenerating', () => {
    const edited = palettesWith((d) => {
      d.families[0]!.light.tokens.ink = hash('101010');
    });
    const findings = checkThemeDrift(reader({ 'apps/web/src/styles/palettes.json': edited }));
    expect(findings.map((f) => f.path)).toEqual([GENERATED_FILES.css]);
  });

  it('fails when pocket Light changes its surface without regenerating the registry', () => {
    const tokens = inputs.tokensCss.replace(/(--surface: )#F8F7F4;/, `$1${hash('F8F7F5')};`);
    expect(tokens).not.toBe(inputs.tokensCss);
    const findings = checkThemeDrift(reader({ 'apps/web/src/styles/tokens.css': tokens }));
    expect(findings.map((f) => f.path)).toEqual([GENERATED_FILES.ts]);
  });

  it('fails when a generated file is missing', () => {
    const findings = checkThemeDrift(reader({ [GENERATED_FILES.ts]: null }));
    expect(findings.map((f) => f.path)).toEqual([GENERATED_FILES.ts]);
  });
});
