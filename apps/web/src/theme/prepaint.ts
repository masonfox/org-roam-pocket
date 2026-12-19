import { THEMES } from '../styles/themes.generated.ts';

/** localStorage key for the theme setting (read here and by theme.ts). */
export const THEME_STORAGE_KEY = 'orp-theme';
export const DARK_QUERY = '(prefers-color-scheme: dark)';
/** The `theme-color` meta selector (theme.ts keeps the same element in sync). */
export const THEME_COLOR_SELECTOR = 'meta[name="theme-color"]';

/** `--surface` of every registered theme, for the `theme-color` meta (design D6). */
const SURFACES: Record<string, string> = Object.fromEntries(
  Object.entries(THEMES).map(([id, theme]) => [id, theme.surface]),
);

/**
 * The inline script that sets `data-theme` before first paint (theming spec,
 * "No flash on load"; design D10) and the `theme-color` meta with it (design
 * D6). The Vite config injects it as the first element of `<head>` in every
 * HTML entry, before any stylesheet, so the first paint already uses the saved
 * theme. It mirrors `readSetting` + `resolveTheme` in `theme.ts` (covered by
 * `prepaint.test.ts`) and must stay plain ES5, because it runs before any
 * module loads. The registry import is data only (the generated file imports
 * nothing), so vite.config.ts can still load this module natively.
 *
 * The script runs before the parser reaches the `<meta>` in `<head>`, so when
 * the element is not there yet it watches the document until it appears.
 */
export const PREPAINT_SCRIPT = `(function () {
  var d = document.documentElement, t = 'light';
  var surfaces = ${JSON.stringify(SURFACES)};
  try {
    var s = window.localStorage.getItem(${JSON.stringify(THEME_STORAGE_KEY)});
    if (s === 'light' || s === 'sepia' || s === 'dark') t = s;
    else if (window.matchMedia && window.matchMedia(${JSON.stringify(DARK_QUERY)}).matches) t = 'dark';
  } catch (e) {
    try {
      if (window.matchMedia && window.matchMedia(${JSON.stringify(DARK_QUERY)}).matches) t = 'dark';
    } catch (e2) {}
  }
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
