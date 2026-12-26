/**
 * The two-axis theme picker in a real browser (theme-families slice 2, tasks
 * 2.2 to 2.5): the Settings picker at phone width in Pocket Light, Sepia and
 * Dark with axe clean; a reload test per legacy `orp-theme` value; no flash on
 * load with every app script blocked; System following the OS; and Sepia's
 * light-only fallback to pocket Dark.
 */
import { chromium, devices, expect, test, webkit, type Page } from '@playwright/test';
import { startAppHarness, type AppHarness } from './app-harness.ts';
import {
  HEIGHTS,
  axeProblems,
  layoutProblems,
  settle,
  textAt200,
  themeInit,
  type Theme,
} from './audit.ts';
import { APPEARANCE_KEY, FAMILY_KEY, LEGACY_THEME_KEY } from '../src/theme/prepaint.ts';

let h: AppHarness;

test.beforeAll(async () => {
  h = await startAppHarness();
});
test.afterAll(async () => {
  await h?.close();
});

const html = (page: Page) => page.evaluate(() => document.documentElement.dataset.theme);
const stored = (page: Page, key: string) => page.evaluate((k) => localStorage.getItem(k), key);

async function openSettings(page: Page, width = 390): Promise<void> {
  await page.setViewportSize({ width, height: HEIGHTS[width] ?? 800 });
  await page.goto(`${h.base}/#/settings/appearance`);
  await expect(page.getByRole('radiogroup', { name: 'Theme' })).toBeVisible();
  await settle(page);
}

for (const theme of ['light', 'sepia', 'dark'] as const satisfies readonly Theme[]) {
  test(`Settings picker at phone width in ${theme}: axe clean, tiles wrap, targets 44px`, async ({
    browser,
  }) => {
    const context = await browser.newContext({ reducedMotion: 'reduce' });
    await context.addInitScript(...themeInit(theme));
    const page = await context.newPage();
    await openSettings(page);
    expect(await html(page)).toBe(theme);
    const { problems } = await axeProblems(page);
    expect(problems).toEqual([]);
    expect(await layoutProblems(page)).toEqual([]);
    for (const radio of await page.getByRole('radio').all()) {
      const box = await radio.boundingBox();
      expect(
        box?.height ?? 0,
        (await radio.getAttribute('aria-label')) ?? 'radio',
      ).toBeGreaterThanOrEqual(44);
      expect(box?.width ?? 0).toBeGreaterThanOrEqual(44);
    }
    const overflow = await page.evaluate(
      () => document.documentElement.scrollWidth - document.documentElement.clientWidth,
    );
    expect(overflow).toBeLessThanOrEqual(0);
    await context.close();
  });
}

/** Each tile's box, and how far its name's text runs past it. */
async function tileBoxes(page: Page) {
  return page.getByRole('radiogroup', { name: 'Theme' }).evaluate((group) =>
    Array.from(group.querySelectorAll('label'), (label) => {
      const r = label.getBoundingClientRect();
      const preview = label.querySelector('[data-testid^="tile-preview-"]');
      const overflow = Math.max(
        0,
        ...Array.from(
          label.querySelectorAll(':scope > span'),
          (s) => s.scrollWidth - s.clientWidth,
        ),
      );
      // A word drawn on two lines was broken in the middle (`overflow` cannot see that).
      const broken: string[] = [];
      const walker = document.createTreeWalker(label, NodeFilter.SHOW_TEXT);
      for (let node = walker.nextNode(); node; node = walker.nextNode()) {
        for (const word of (node.textContent ?? '').matchAll(/\S+/gu)) {
          const range = document.createRange();
          range.setStart(node, word.index);
          range.setEnd(node, word.index + word[0].length);
          if (range.getClientRects().length > 1) broken.push(word[0]);
        }
      }
      return {
        broken,
        top: Math.round(r.top),
        width: r.width,
        height: Math.round(r.height),
        previewTop: Math.round(preview?.getBoundingClientRect().top ?? -1),
        overflow,
      };
    }),
  );
}

/** How many tiles share the first row. */
const across = (tiles: { top: number }[]) => tiles.filter((t) => t.top === tiles[0]?.top).length;

// settings-reorg AC1: three across below lg (1024px), four from it.
for (const [width, columns] of [
  [320, 3],
  [390, 3],
  [820, 3],
  [1023, 3],
  [1024, 4],
  [1280, 4],
] as const) {
  test(`tiles are three across on a phone and four on a desktop: ${width}px`, async ({ page }) => {
    await openSettings(page, width);
    expect(across(await tileBoxes(page))).toBe(columns);
  });
}

// settings-reorg AC3: one height, aligned previews, whole labels, also at 200% text.
for (const [width, big] of [
  [320, false],
  [390, false],
  [1280, false],
  [320, true],
  [390, true],
  [1280, true],
] as const) {
  const label = `${width}px${big ? ' at 200% text' : ''}`;
  test(`tiles keep one height, whole labels and 44px targets: ${label}`, async ({ page }) => {
    await openSettings(page, width);
    if (big) {
      await textAt200(page);
      await settle(page);
    }
    const tiles = await tileBoxes(page);
    expect(tiles.length).toBe(16);
    expect(new Set(tiles.map((t) => t.height)).size).toBe(1);
    for (const tile of tiles) {
      // Every preview in a row starts at the same place (captions move nothing).
      expect(tile.previewTop - tile.top).toBe((tiles[0]?.previewTop ?? 0) - (tiles[0]?.top ?? 0));
      expect(tile.overflow).toBe(0);
      expect(tile.broken).toEqual([]);
      expect(tile.width).toBeGreaterThanOrEqual(44);
      expect(tile.height).toBeGreaterThanOrEqual(44);
    }
    // Large text takes a column away rather than breaking the names.
    if (big && width === 390) expect(across(tiles)).toBe(2);
    expect(
      await page.evaluate(
        () => document.documentElement.scrollWidth - document.documentElement.clientWidth,
      ),
    ).toBeLessThanOrEqual(0);
    // Selecting another tile changes no tile's size.
    await page.getByRole('radio', { name: 'Catppuccin' }).check({ force: true });
    await settle(page);
    const after = await tileBoxes(page);
    expect(after.map((t) => [t.width, t.height])).toEqual(tiles.map((t) => [t.width, t.height]));
  });
}

// settings-reorg AC3: the mark is on the preview, never in the name's row, and it and
// the outline survive forced colors.
for (const forcedColors of ['none', 'active'] as const) {
  test(`the checkmark sits on the selected tile's preview, forced colors ${forcedColors}`, async ({
    page,
  }) => {
    await page.emulateMedia({ forcedColors });
    await openSettings(page);
    await page.getByRole('radio', { name: 'Catppuccin' }).check({ force: true });
    await settle(page);
    const tile = page.locator('label', { has: page.getByRole('radio', { name: 'Catppuccin' }) });
    const mark = tile.locator('svg[data-icon="check"]');
    await expect(mark).toBeVisible();
    const inner = await mark.boundingBox();
    const outer = await page.getByTestId('tile-preview-catppuccin').boundingBox();
    if (!inner || !outer) throw new Error('no box');
    expect(inner.x).toBeGreaterThanOrEqual(outer.x);
    expect(inner.y).toBeGreaterThanOrEqual(outer.y);
    expect(inner.x + inner.width).toBeLessThanOrEqual(outer.x + outer.width);
    expect(inner.y + inner.height).toBeLessThanOrEqual(outer.y + outer.height);
    const outline = (name: string) =>
      page
        .locator('label', { has: page.getByRole('radio', { name, exact: true }) })
        .evaluate((el) => {
          const s = getComputedStyle(el);
          return s.outlineStyle === 'none' ? 0 : parseFloat(s.outlineWidth);
        });
    expect(await outline('Catppuccin')).toBe(2);
    expect(await outline('Nord')).toBe(0);
  });
}

// settings-reorg AC3 on the iPhone's engine: WebKit resized a row once a tile in it was
// selected, when the mark was added to the tile only then.
test('iPhone WebKit: selecting tiles changes no tile size', async () => {
  const browser = await webkit.launch();
  try {
    const context = await browser.newContext({ ...devices['iPhone 15'], reducedMotion: 'reduce' });
    const page = await context.newPage();
    await page.goto(`${h.base}/#/settings/appearance`);
    await expect(page.getByRole('radiogroup', { name: 'Theme' })).toBeVisible();
    await settle(page);
    const sizes = async () => (await tileBoxes(page)).map((t) => [t.width, t.height]);
    const before = await sizes();
    expect(new Set(before.map(([, height]) => height)).size).toBe(1);
    // One tile in each row, then back to the first.
    for (const name of ['Catppuccin', 'Nord', 'Modus', 'Pocket']) {
      await page.getByRole('radio', { name }).check({ force: true });
      await settle(page);
      expect(await sizes(), `after ${name}`).toEqual(before);
    }
  } finally {
    await browser.close();
  }
});

/** Every old `orp-theme` value: what the app shows after a reload, and what it saved. */
const LEGACY: [string, string, string | null, string | null][] = [
  ['light', 'light', 'light', 'pocket'],
  ['dark', 'dark', 'dark', 'pocket'],
  ['sepia', 'sepia', 'light', 'sepia'],
  ['system', 'light', null, null],
  ['bogus', 'light', null, null],
];

for (const [legacy, theme, appearance, family] of LEGACY) {
  test(`legacy orp-theme=${legacy}: reload shows ${theme}, migrated keys persist`, async ({
    page,
  }) => {
    await page.emulateMedia({ colorScheme: 'light' });
    await page.goto(`${h.base}/#/settings/appearance`);
    await page.evaluate(
      ([key, value]) => {
        localStorage.clear();
        localStorage.setItem(key, value);
      },
      [LEGACY_THEME_KEY, legacy] as const,
    );
    await page.reload();
    await expect(page.getByRole('radiogroup', { name: 'Theme' })).toBeVisible();
    expect(await html(page)).toBe(theme);
    // First mount saves the new keys (only for a value that actually migrates).
    expect(await stored(page, APPEARANCE_KEY)).toBe(appearance);
    expect(await stored(page, FAMILY_KEY)).toBe(family);
    expect(await stored(page, LEGACY_THEME_KEY)).toBe(legacy);
    // A second reload reads the new keys and shows the same theme.
    await page.reload();
    await expect(page.getByRole('radiogroup', { name: 'Theme' })).toBeVisible();
    expect(await html(page)).toBe(theme);
  });
}

test('a migrated Sepia user stays Sepia with a dark OS', async ({ page }) => {
  await page.emulateMedia({ colorScheme: 'dark' });
  await page.goto(`${h.base}/#/settings/appearance`);
  await page.evaluate(
    ([key, value]) => {
      localStorage.clear();
      localStorage.setItem(key, value);
    },
    [LEGACY_THEME_KEY, 'sepia'] as const,
  );
  await page.reload();
  await expect(page.getByRole('radiogroup', { name: 'Theme' })).toBeVisible();
  expect(await html(page)).toBe('sepia');
});

test.describe('no flash on load', () => {
  const cases: [string, Record<string, string>, 'light' | 'dark', string][] = [
    ['Sepia + Light', { [APPEARANCE_KEY]: 'light', [FAMILY_KEY]: 'sepia' }, 'dark', 'sepia'],
    ['Pocket + Dark', { [APPEARANCE_KEY]: 'dark', [FAMILY_KEY]: 'pocket' }, 'light', 'dark'],
    [
      'Sepia + System, OS dark',
      { [APPEARANCE_KEY]: 'system', [FAMILY_KEY]: 'sepia' },
      'dark',
      'dark',
    ],
    ['Sepia + Dark', { [APPEARANCE_KEY]: 'dark', [FAMILY_KEY]: 'sepia' }, 'light', 'dark'],
    ['OLED + Light', { [APPEARANCE_KEY]: 'light', [FAMILY_KEY]: 'oled' }, 'dark', 'light'],
    [
      'OLED + System, OS light',
      { [APPEARANCE_KEY]: 'system', [FAMILY_KEY]: 'oled' },
      'light',
      'light',
    ],
    [
      'OLED + System, OS dark',
      { [APPEARANCE_KEY]: 'system', [FAMILY_KEY]: 'oled' },
      'dark',
      'oled-dark',
    ],
    [
      'Dracula + Light',
      { [APPEARANCE_KEY]: 'light', [FAMILY_KEY]: 'dracula' },
      'dark',
      'dracula-light',
    ],
    ['legacy sepia', { [LEGACY_THEME_KEY]: 'sepia' }, 'dark', 'sepia'],
    ['legacy dark', { [LEGACY_THEME_KEY]: 'dark' }, 'light', 'dark'],
  ];
  for (const [label, saved, os, theme] of cases) {
    test(`${label} (OS ${os}) paints ${theme} before any app script runs`, async ({ browser }) => {
      const context = await browser.newContext({ colorScheme: os });
      await context.addInitScript((entries) => {
        for (const [k, v] of entries) localStorage.setItem(k, v);
      }, Object.entries(saved));
      const page = await context.newPage();
      // Only the inline pre-paint script may run: the first paint must already be themed.
      await page.route('**/*.js', (route) => route.abort());
      await page.goto(`${h.base}/#/today`);
      expect(await html(page)).toBe(theme);
      const meta = await page.evaluate(() =>
        document.querySelector('meta[name="theme-color"]')?.getAttribute('content'),
      );
      const surface = await page.evaluate(() => {
        const probe = document.createElement('div');
        probe.style.backgroundColor = 'var(--surface)';
        document.body.append(probe);
        const color = getComputedStyle(probe).backgroundColor;
        probe.remove();
        return color;
      });
      const bodyBg = await page.evaluate(() => getComputedStyle(document.body).backgroundColor);
      expect(bodyBg).toBe(surface);
      // The theme-color meta is the same color as the theme's --surface.
      const metaAsComputed = await page.evaluate((value) => {
        const probe = document.createElement('div');
        probe.style.backgroundColor = value;
        document.body.append(probe);
        const color = getComputedStyle(probe).backgroundColor;
        probe.remove();
        return color;
      }, meta ?? '');
      expect(metaAsComputed).toBe(surface);
      await context.close();
    });
  }
});

test('System follows the OS while Appearance is System, and an explicit choice ignores it', async ({
  page,
}) => {
  await page.emulateMedia({ colorScheme: 'light' });
  await openSettings(page);
  await page.evaluate(() => localStorage.clear());
  await page.reload();
  await expect(page.getByRole('radiogroup', { name: 'Theme' })).toBeVisible();
  expect(await html(page)).toBe('light');
  await page.emulateMedia({ colorScheme: 'dark' });
  await expect.poll(() => html(page)).toBe('dark');
  await page.emulateMedia({ colorScheme: 'light' });
  await expect.poll(() => html(page)).toBe('light');

  await page.getByRole('radio', { name: 'Light', exact: true }).check({ force: true });
  await page.emulateMedia({ colorScheme: 'dark' });
  await settle(page);
  expect(await html(page)).toBe('light');
  await page.getByRole('radio', { name: 'System', exact: true }).check({ force: true });
  await expect.poll(() => html(page)).toBe('dark');
});

test('Sepia is light only: Dark (chosen or from the OS) shows pocket Dark, previews follow', async ({
  page,
}) => {
  await page.emulateMedia({ colorScheme: 'light' });
  await openSettings(page);
  await page.evaluate(() => localStorage.clear());
  await page.reload();
  await expect(page.getByRole('radiogroup', { name: 'Theme' })).toBeVisible();

  const preview = (family: string) =>
    page.getByTestId(`tile-preview-${family}`).evaluate((el) => el.getAttribute('data-theme'));
  await page.getByRole('radio', { name: 'Sepia (light only)' }).check({ force: true });
  await expect.poll(() => html(page)).toBe('sepia');
  expect(await stored(page, FAMILY_KEY)).toBe('sepia');
  expect(await preview('pocket')).toBe('light');
  expect(await preview('sepia')).toBe('sepia');

  await page.getByRole('radio', { name: 'Dark', exact: true }).check({ force: true });
  await expect.poll(() => html(page)).toBe('dark');
  expect(await preview('pocket')).toBe('dark');
  expect(await preview('sepia')).toBe('dark');

  // Back to System with a dark OS: still pocket Dark; with a light OS: Sepia.
  await page.getByRole('radio', { name: 'System', exact: true }).check({ force: true });
  await page.emulateMedia({ colorScheme: 'dark' });
  await expect.poll(() => html(page)).toBe('dark');
  await page.emulateMedia({ colorScheme: 'light' });
  await expect.poll(() => html(page)).toBe('sepia');

  // The choice survives a reload.
  await page.reload();
  await expect(page.getByRole('radiogroup', { name: 'Theme' })).toBeVisible();
  expect(await html(page)).toBe('sepia');
  await expect(page.getByRole('radio', { name: 'Sepia (light only)' })).toBeChecked();
});

test('OLED is dark only: chosen it persists across a reload, and Light shows pocket Light', async ({
  page,
}) => {
  await page.emulateMedia({ colorScheme: 'dark' });
  await openSettings(page);
  await page.evaluate(() => localStorage.clear());
  await page.reload();
  await expect(page.getByRole('radiogroup', { name: 'Theme' })).toBeVisible();
  // The last tile: scroll it clear of the tab bar, then tap without force, so a
  // covered tile fails here.
  const oled = page.getByRole('radio', { name: 'OLED (dark only)' });
  await oled.evaluate((el) => el.scrollIntoView({ block: 'center' }));
  await oled.check();
  await expect.poll(() => html(page)).toBe('oled-dark');
  expect(await stored(page, FAMILY_KEY)).toBe('oled');
  await page.getByRole('radio', { name: 'Light', exact: true }).check({ force: true });
  await expect.poll(() => html(page)).toBe('light');
  await page.reload();
  await expect(page.getByRole('radio', { name: 'OLED (dark only)' })).toBeChecked();
  expect(await html(page)).toBe('light');
});

// Sixteen tiles run past a phone screen: keyboard focus must not end up under the tab bar.
for (const engine of [chromium, webkit]) {
  test(`arrowing to the last tile keeps it clear of the tab bar (${engine.name()})`, async () => {
    const browser = await engine.launch();
    try {
      const context = await browser.newContext({
        viewport: { width: 390, height: 844 },
        reducedMotion: 'reduce',
      });
      const page = await context.newPage();
      await page.goto(`${h.base}/#/settings/appearance`);
      await expect(page.getByRole('radiogroup', { name: 'Theme' })).toBeVisible();
      await settle(page);
      await page.getByRole('radio', { name: 'Pocket', exact: true }).focus();
      for (let i = 0; i < 15; i += 1) await page.keyboard.press('ArrowRight');
      const last = page.getByRole('radio', { name: 'OLED (dark only)' });
      await expect(last).toBeFocused();
      const bar = await page.getByRole('navigation').last().boundingBox();
      await expect
        .poll(async () => {
          const box = await last.boundingBox();
          return (box?.y ?? 0) + (box?.height ?? 0);
        })
        .toBeLessThanOrEqual(bar?.y ?? 0);
    } finally {
      await browser.close();
    }
  });
}
