/**
 * Touch-target audits shared by the screenshot harnesses (theming spec, "Touch
 * target": every control at least 44 by 44 CSS px).
 */
import type { Page } from 'playwright';

/**
 * Focuses the skip link from the keyboard (the first Tab on a fresh page) and
 * measures it while visible: it must be at least 44 by 44 CSS px too.
 */
export async function auditFocusedSkipLink(page: Page, label: string): Promise<number> {
  await page.keyboard.press('Tab');
  const got = await page.evaluate(() => {
    const el = document.activeElement as HTMLElement | null;
    const r = el?.getBoundingClientRect();
    return { text: el?.textContent?.trim() ?? '', width: r?.width ?? 0, height: r?.height ?? 0 };
  });
  if (got.text !== 'Skip to content') {
    console.error(`skip link not focused by the first Tab on ${label}: "${got.text}"`);
    return 1;
  }
  if (got.width < 43.5 || got.height < 43.5) {
    console.error(
      `touch target under 44px on ${label}: focused skip link ${got.width.toFixed(1)}x${got.height.toFixed(1)}`,
    );
    return 1;
  }
  return 0;
}

/**
 * Measures every visible interactive control on the page: each hit area must be
 * at least 44 by 44 CSS px (theming spec, "Touch target"). Only controls that are
 * not rendered (no boxes, visibility hidden) or visually hidden by computed
 * style (the element or an ancestor clipped to inset(50%), or, when absolutely
 * or fixed positioned, to rect(0 0 0 0), as
 * `sr-only` does; the skip link before it is focused) are skipped, and so are
 * controls matching `exempt`; a page where nothing was measured fails.
 */
export async function auditTouchTargets(
  page: Page,
  label: string,
  /** Controls matching this selector are not measured (inline links in running text). */
  exempt = '',
): Promise<[number, number]> {
  const [measured, small] = await page.evaluate((exemptSelector) => {
    const selector =
      'a[href], button, summary, input:not([type="radio"]), select, textarea, label:has(input[type="radio"])';
    const out: string[] = [];
    let n = 0;
    for (const el of document.querySelectorAll<HTMLElement>(selector)) {
      if (exemptSelector && el.matches(exemptSelector)) continue;
      if (el.getClientRects().length === 0 || getComputedStyle(el).visibility === 'hidden') {
        continue;
      }
      let clipped = false;
      for (let e: Element | null = el; e && !clipped; e = e.parentElement) {
        const s = getComputedStyle(e);
        // `clip` only applies to absolutely or fixed positioned boxes.
        const positioned = s.position === 'absolute' || s.position === 'fixed';
        clipped =
          (positioned && /^rect\(0(px)?,? 0(px)?,? 0(px)?,? 0(px)?\)$/.test(s.clip)) ||
          s.clipPath === 'inset(50%)';
      }
      if (clipped) continue;
      const r = el.getBoundingClientRect();
      n += 1;
      if (r.width < 43.5 || r.height < 43.5) {
        const name = (el.getAttribute('aria-label') ?? el.textContent ?? '').trim().slice(0, 40);
        out.push(
          `${el.tagName.toLowerCase()} "${name}" ${r.width.toFixed(1)}x${r.height.toFixed(1)}`,
        );
      }
    }
    return [n, out] as const;
  }, exempt);
  for (const s of small) console.error(`touch target under 44px on ${label}: ${s}`);
  if (measured === 0) {
    console.error(`no controls measured on ${label}`);
    return [0, 1];
  }
  return [measured, small.length];
}
