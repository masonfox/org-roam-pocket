import { FAMILIES, THEMES } from '../styles/themes.generated.ts';

/** localStorage keys: the two-axis setting (read here and by theme.ts). */
export const APPEARANCE_KEY = 'orp-appearance';
export const FAMILY_KEY = 'orp-theme-family';
/** The pre-families single key; read only to migrate (design D3), never written. */
export const LEGACY_THEME_KEY = 'orp-theme';
export const DARK_QUERY = '(prefers-color-scheme: dark)';
/** The `theme-color` meta selector (theme.ts keeps the same element in sync). */
export const THEME_COLOR_SELECTOR = 'meta[name="theme-color"]';

/** `--surface` of every registered theme, for the `theme-color` meta (design D6). */
const SURFACES: Record<string, string> = Object.fromEntries(
  Object.entries(THEMES).map(([id, theme]) => [id, theme.surface]),
);

/** Family id to its theme ids per half: the registry's whitelist, embedded as data. */
const HALVES: Record<string, { light?: string; dark?: string }> = Object.fromEntries(
  FAMILIES.map((family) => [family.id, family.halves]),
);

/**
 * The inline script that sets `data-theme` before first paint (theming spec,
 * "No flash on load"; design D3, D10) and the `theme-color` meta with it
 * (design D6). The Vite config injects it as the first element of `<head>` in
 * every HTML entry, before any stylesheet, so the first paint already uses the
 * saved theme. It mirrors `readPrefs` + `resolveTheme` in `theme.ts` (covered
 * over the full family x appearance x OS table by `prepaint.test.ts`) and must
 * stay plain ES5, because it runs before any module loads. The registry import
 * is data only (the generated file imports nothing), so vite.config.ts can
 * still load this module natively.
 *
 * It is a pure read: a legacy `orp-theme` value is migrated in memory on every
 * load while neither new key exists, and `ThemeProvider` persists it later.
 *
 * The script runs before the parser reaches the `<meta>` in `<head>`, so when
 * the element is not there yet it watches the document until it appears.
 */
export const PREPAINT_SCRIPT = `(function () {
  var d = document.documentElement, ap = 'system', fam = 'pocket', dark = false;
  var halves = ${JSON.stringify(HALVES)};
  var surfaces = ${JSON.stringify(SURFACES)};
  try {
    dark = !!(window.matchMedia && window.matchMedia(${JSON.stringify(DARK_QUERY)}).matches);
  } catch (e) {}
  try {
    var ls = window.localStorage;
    var a = ls.getItem(${JSON.stringify(APPEARANCE_KEY)}), f = ls.getItem(${JSON.stringify(FAMILY_KEY)});
    if (a === null && f === null) {
      var old = ls.getItem(${JSON.stringify(LEGACY_THEME_KEY)});
      if (old === 'light' || old === 'dark') ap = old;
      else if (old === 'sepia') { fam = 'sepia'; ap = 'light'; }
    } else {
      if (a === 'light' || a === 'dark' || a === 'system') ap = a;
      if (f !== null && Object.prototype.hasOwnProperty.call(halves, f)) fam = f;
    }
  } catch (e1) {}
  var half = ap === 'system' ? (dark ? 'dark' : 'light') : ap;
  var t = halves[fam][half] || 'dark';
  d.setAttribute('data-theme', t);
  try {
    var color = surfaces[t] || surfaces.light, q = ${JSON.stringify(THEME_COLOR_SELECTOR)};
    var m = document.querySelector(q);
    if (m) m.setAttribute('content', color);
    else if (window.MutationObserver) {
      var o = new MutationObserver(function () {
        var n = document.querySelector(q);
        if (n) { n.setAttribute('content', color); o.disconnect(); }
      });
      o.observe(d, { childList: true, subtree: true });
      document.addEventListener('DOMContentLoaded', function () { o.disconnect(); });
    }
  } catch (e3) {}
})();`;
