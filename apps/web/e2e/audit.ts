/**
 * Batch 13 layout and accessibility audits, run in the page (tasks 13.1 and
 * 13.2). Each returns a list of problems; an empty list passes. Used by the
 * e2e tests and by the batch 13 screenshot harness.
 */
import AxeBuilder from '@axe-core/playwright';
import type { Page } from '@playwright/test';
import { APPEARANCE_KEY, FAMILY_KEY, LEGACY_THEME_KEY } from '../src/theme/prepaint.ts';

export type Theme = 'light' | 'sepia' | 'dark';

/** Heights per width, as the earlier harnesses use: iPhone, iPad portrait, desktop. */
export const HEIGHTS: Record<number, number> = { 390: 844, 820: 1180, 1280: 800 };

/**
 * Saves `theme` (a pocket theme id) under the two-axis keys before any page
 * script runs (the pre-paint script reads them): Sepia is the Sepia family with
 * Light; Light and Dark are Pocket with that appearance. `legacy` saves the old
 * single key instead, to exercise the migration.
 */
export function themeInit(
  theme: Theme,
  legacy = false,
): [(a: [string, string][]) => void, [string, string][]] {
  const entries: [string, string][] = legacy
    ? [[LEGACY_THEME_KEY, theme]]
    : [
        [APPEARANCE_KEY, theme === 'sepia' ? 'light' : theme],
        [FAMILY_KEY, theme === 'sepia' ? 'sepia' : 'pocket'],
      ];
  return [
    (pairs) => {
      for (const [key, value] of pairs) window.localStorage.setItem(key, value);
    },
    entries,
  ];
}

/** Finishes running animations, then paints two frames. */
export async function settle(page: Page): Promise<void> {
  // No named helper inside: tsx would add a __name call the page lacks.
  await page.evaluate(async () => {
    for (let round = 0; round < 10; round++) {
      const running = document.getAnimations().filter((a) => a.playState !== 'finished');
      if (running.length === 0) break;
      for (const a of running) {
        try {
          a.finish();
        } catch {
          a.cancel();
        }
      }
      await new Promise((resolve) => requestAnimationFrame(resolve));
    }
    await new Promise((resolve) => requestAnimationFrame(resolve));
    await new Promise((resolve) => requestAnimationFrame(resolve));
  });
}

/**
 * axe-core over the page (WCAG 2.x A and AA rules and best practices): the
 * serious and critical violations, one line each with the first targets.
 * `color-contrast` hits on the frozen status and org-syntax colours (task 3.5)
 * are returned apart, as `frozen`, and do not fail.
 */
export async function axeProblems(
  page: Page,
  opts: { colorContrast?: boolean } = {},
): Promise<{ problems: string[]; frozen: string[] }> {
  const builder = new AxeBuilder({ page }).withTags([
    'wcag2a',
    'wcag2aa',
    'wcag21a',
    'wcag21aa',
    'wcag22aa',
    'best-practice',
  ]);
  // Themed palettes are authentic (floor tier, design D10): axe's 4.5:1 does not apply to them.
  if (opts.colorContrast === false) builder.disableRules(['color-contrast']);
  const result = await builder.analyze();
  const problems: string[] = [];
  const frozen: string[] = [];
  for (const v of result.violations) {
    if (v.impact !== 'serious' && v.impact !== 'critical') continue;
    for (const node of v.nodes) {
      const line = `${v.id} (${v.impact}): ${node.target.join(' ')} — ${node.failureSummary?.split('\n').slice(1, 2).join(' ').trim() ?? ''}`;
      if (v.id === 'color-contrast' && (await usesFrozenColour(page, String(node.target[0])))) {
        frozen.push(line);
      } else {
        problems.push(line);
      }
    }
  }
  return { problems, frozen };
}

/** True when the element's text colour is a status or org-syntax token (frozen, task 3.5). */
async function usesFrozenColour(page: Page, selector: string): Promise<boolean> {
  return page.evaluate((sel) => {
    const el = document.querySelector(sel);
    if (!el) return false;
    const color = getComputedStyle(el).color;
    const root = getComputedStyle(document.documentElement);
    const probe = document.createElement('span');
    document.body.append(probe);
    try {
      for (const name of [
        'status-saved',
        'status-saving',
        'status-queued',
        'status-conflict',
        'status-error',
        'org-todo',
        'org-done',
        'org-tag',
        'org-link',
        'org-date',
        'org-meta',
        'org-star',
      ]) {
        if (!root.getPropertyValue(`--${name}`)) continue;
        probe.style.color = `var(--${name})`;
        if (getComputedStyle(probe).color === color) return true;
      }
      return false;
    } finally {
      probe.remove();
    }
  }, selector);
}

/**
 * Layout problems at the current size: the page scrolls sideways; a visible
 * control is cut off by the viewport's left or right edge, or by an ancestor
 * that clips its overflow; text is cut off inside a box that clips it
 * (overflow hidden with content taller or wider than the box, unless it is a
 * deliberate one-line ellipsis); two visible controls overlap. Inline links in
 * running text are exempt from the overlap check.
 */
export async function layoutProblems(page: Page): Promise<string[]> {
  return page.evaluate(() => {
    const out: string[] = [];
    const doc = document.documentElement;
    const vw = doc.clientWidth;
    if (doc.scrollWidth > vw + 1) out.push(`page scrolls sideways: ${doc.scrollWidth} > ${vw}`);
    const label = (el: Element) =>
      `${el.tagName.toLowerCase()} "${(el.getAttribute('aria-label') ?? el.textContent ?? '').trim().slice(0, 40)}"`;
    const visible = (el: Element) => {
      if (el.getClientRects().length === 0) return false;
      for (let e: Element | null = el; e; e = e.parentElement) {
        const s = getComputedStyle(e);
        if (s.visibility === 'hidden' || s.display === 'none') return false;
        // Out of reach behind Quick Add's column, as behind a modal dialog.
        if (e.hasAttribute('inert')) return false;
        // A transparent overlay (the native date input over "Pick a date") is not drawn.
        if (s.opacity === '0') return false;
        const positioned = s.position === 'absolute' || s.position === 'fixed';
        if (
          s.clipPath === 'inset(50%)' ||
          (positioned && /^rect\(0(px)?,? 0(px)?,? 0(px)?,? 0(px)?\)$/.test(s.clip))
        ) {
          return false;
        }
      }
      // A modal dialog is open: only its content is in reach.
      const modal = [...document.querySelectorAll('dialog[open]:modal')].at(-1);
      return !modal || modal.contains(el);
    };
    const controls = [
      ...document.querySelectorAll<HTMLElement>(
        'a[href], button, summary, input:not([type="radio"]), select, textarea, label:has(input[type="radio"]), [role="button"], [role="option"], [role="tab"], [contenteditable="true"]',
      ),
    ].filter(visible);
    /** The nearest ancestor that scrolls sideways (a chip row), or null. */
    const scroller = (el: Element) => {
      for (let p = el.parentElement; p && p !== document.body; p = p.parentElement) {
        if (/(auto|scroll)/.test(getComputedStyle(p).overflowX)) return p;
      }
      return null;
    };
    /** In a fixed or sticky bar (tab bar, header, toast): drawn over scrolled content. */
    const pinned = (el: Element) => {
      for (let p: Element | null = el; p && p !== document.body; p = p.parentElement) {
        const pos = getComputedStyle(p).position;
        if (pos === 'fixed' || pos === 'sticky') return true;
      }
      return false;
    };
    for (const el of controls) {
      const r = el.getBoundingClientRect();
      if (scroller(el)) continue;
      if (r.right > vw + 1 || r.left < -1) {
        out.push(
          `${label(el)} past the screen edge (${r.left.toFixed(0)}–${r.right.toFixed(0)} of ${vw})`,
        );
        continue;
      }
      for (let p = el.parentElement; p && p !== document.body; p = p.parentElement) {
        const s = getComputedStyle(p);
        if (s.overflowX === 'visible' && s.overflowY === 'visible') continue;
        // A scrolling box shows the rest when scrolled: not cut off.
        if (/(auto|scroll)/.test(s.overflowX + s.overflowY)) break;
        const pr = p.getBoundingClientRect();
        if (
          r.left < pr.left - 1 ||
          r.right > pr.right + 1 ||
          r.top < pr.top - 1 ||
          r.bottom > pr.bottom + 1
        ) {
          out.push(`${label(el)} cut off by its container`);
        }
        break;
      }
    }
    for (const el of document.querySelectorAll<HTMLElement>('body *')) {
      if (!visible(el)) continue;
      const s = getComputedStyle(el);
      if (
        s.overflowX !== 'hidden' &&
        s.overflowY !== 'hidden' &&
        s.overflowX !== 'clip' &&
        s.overflowY !== 'clip'
      )
        continue;
      if (!el.textContent?.trim()) continue;
      // A deliberate one-line ellipsis or a line clamp shows that text is cut.
      if (s.textOverflow === 'ellipsis' || s.webkitLineClamp !== 'none') continue;
      if (el.closest('.cm-editor')) continue;
      if (el.scrollHeight > el.clientHeight + 2 || el.scrollWidth > el.clientWidth + 2) {
        out.push(
          `text cut off in ${label(el)} (${el.scrollWidth}x${el.scrollHeight} in ${el.clientWidth}x${el.clientHeight})`,
        );
      }
    }
    const boxes = controls
      .filter((el) => !el.matches('[data-inline]') && !el.closest('.cm-editor'))
      .map((el) => {
        // The part a person can see: clipped by every ancestor that clips or scrolls.
        const b = el.getBoundingClientRect();
        const r = { left: b.left, right: b.right, top: b.top, bottom: b.bottom };
        for (let p = el.parentElement; p && p !== document.body; p = p.parentElement) {
          const s = getComputedStyle(p);
          if (s.overflowX === 'visible' && s.overflowY === 'visible') continue;
          const c = p.getBoundingClientRect();
          r.left = Math.max(r.left, c.left);
          r.right = Math.min(r.right, c.right);
          r.top = Math.max(r.top, c.top);
          r.bottom = Math.min(r.bottom, c.bottom);
        }
        return { el, r };
      });
    /** A button laid over its own field (Clear search), by design. */
    const adornment = (x: Element, y: Element) =>
      /^(INPUT|TEXTAREA)$/.test(x.tagName) &&
      getComputedStyle(y).position === 'absolute' &&
      !!x.parentElement?.contains(y);
    /** An open "…" menu is a popover: it covers what is under it by design. */
    const inMenu = (x: Element) => !!x.closest('[data-overflow-menu]');
    for (const [i, a] of boxes.entries()) {
      for (const b of boxes.slice(i + 1)) {
        if (a.el.contains(b.el) || b.el.contains(a.el)) continue;
        if (inMenu(a.el) !== inMenu(b.el)) continue;
        // A pinned bar over content that scrolls under it is not an overlap.
        if (pinned(a.el) !== pinned(b.el)) continue;
        // A label wrapping its own field, or a field inside the same label.
        if (a.el.closest('label') && a.el.closest('label') === b.el.closest('label')) continue;
        if (adornment(a.el, b.el) || adornment(b.el, a.el)) continue;
        // Overlapping on purpose (Today's pencil and plus, Mason 2026-12-16).
        if (
          a.el.closest('[data-overlap-ok]') &&
          a.el.closest('[data-overlap-ok]') === b.el.closest('[data-overlap-ok]')
        )
          continue;
        const w = Math.min(a.r.right, b.r.right) - Math.max(a.r.left, b.r.left);
        const h = Math.min(a.r.bottom, b.r.bottom) - Math.max(a.r.top, b.r.top);
        if (w > 2 && h > 2) out.push(`${label(a.el)} overlaps ${label(b.el)}`);
      }
    }
    return out;
  });
}

/** Every visible control's hit area must be at least 44 by 44 CSS px (theming spec, "Touch target"). */
export async function smallTargets(page: Page): Promise<string[]> {
  return page.evaluate(() => {
    const out: string[] = [];
    const selector =
      'a[href], button, summary, input:not([type="radio"]), select, textarea, label:has(input[type="radio"])';
    const modal = [...document.querySelectorAll('dialog[open]:modal')].at(-1);
    for (const el of document.querySelectorAll<HTMLElement>(selector)) {
      if (el.matches('[data-inline]')) continue;
      if (modal && !modal.contains(el)) continue;
      if (el.getClientRects().length === 0 || getComputedStyle(el).visibility === 'hidden')
        continue;
      let clipped = false;
      for (let e: Element | null = el; e && !clipped; e = e.parentElement) {
        const s = getComputedStyle(e);
        const positioned = s.position === 'absolute' || s.position === 'fixed';
        clipped =
          (positioned && /^rect\(0(px)?,? 0(px)?,? 0(px)?,? 0(px)?\)$/.test(s.clip)) ||
          s.clipPath === 'inset(50%)';
      }
      if (clipped) continue;
      const r = el.getBoundingClientRect();
      if (r.width < 43.5 || r.height < 43.5) {
        const name = (el.getAttribute('aria-label') ?? el.textContent ?? '').trim().slice(0, 40);
        out.push(
          `${el.tagName.toLowerCase()} "${name}" ${r.width.toFixed(1)}x${r.height.toFixed(1)}`,
        );
      }
    }
    return out;
  });
}

/** Text at 200%: the user's text size doubled (the root font size every type token follows). */
export async function textAt200(page: Page): Promise<void> {
  await page.addStyleTag({ content: 'html { font-size: 200% !important; }' });
}

/** The headings in document order skip no level going down (h1, then h2, ...). */
export async function headingProblems(page: Page): Promise<string[]> {
  return page.evaluate(() => {
    const out: string[] = [];
    const modal = [...document.querySelectorAll('dialog[open]:modal')].at(-1);
    const scope = modal ?? document;
    // The page title is the one h1; a sidebar heading may come before it in the DOM.
    let last = 1;
    const h1s = document.querySelectorAll('h1');
    if (!modal && h1s.length !== 1) out.push(`${h1s.length} h1 elements (want 1)`);
    for (const h of scope.querySelectorAll<HTMLElement>('h1, h2, h3, h4, h5, h6')) {
      if (h.getClientRects().length === 0) continue;
      const level = Number(h.tagName[1]);
      if (level > last + 1)
        out.push(`h${level} "${h.textContent?.trim().slice(0, 30)}" after h${last}`);
      last = level;
    }
    return out;
  });
}
