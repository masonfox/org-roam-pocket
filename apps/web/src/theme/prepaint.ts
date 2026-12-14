/** localStorage key for the theme setting (read here and by theme.ts). */
export const THEME_STORAGE_KEY = 'orp-theme';
export const DARK_QUERY = '(prefers-color-scheme: dark)';

/**
 * The inline script that sets `data-theme` before first paint (theming spec,
 * "No flash on load"; design D10). The Vite config injects it as the first
 * element of `<head>` in every HTML entry, before any stylesheet, so the first
 * paint already uses the saved theme. It mirrors `readSetting` + `resolveTheme`
 * in `theme.ts` (covered by `prepaint.test.ts`) and must stay plain ES5, because it
 * runs before any module loads. This module imports nothing, so vite.config.ts
 * can load it natively.
 */
export const PREPAINT_SCRIPT = `(function () {
  var d = document.documentElement, t = 'light';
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
})();`;
