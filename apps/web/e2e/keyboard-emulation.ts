/**
 * An emulated on-screen keyboard for the phone e2e specs: a shorter
 * visualViewport and a grey block where the keyboard would sit, plus, when
 * asked, a block for Safari's form bar (the up/down/done strip above the
 * keyboard, which the page cannot remove; it is outside the visual viewport
 * too). Both can change while the page is open (`setKeyboard`), so one page
 * can go keyboard up, form bar on or off, and keyboard down.
 */
import type { Page } from '@playwright/test';

/** An init script (a plain string for the page) starting with `keyboard` px of keyboard and none of the form bar. */
export function emulateKeyboard(keyboard: number, formBar = 0): string {
  return `(() => {
  window.__kb = ${keyboard};
  window.__formBar = ${formBar};
  if (typeof VisualViewport === 'undefined') return;
  Object.defineProperty(VisualViewport.prototype, 'height', {
    configurable: true,
    get: function () { return window.innerHeight - window.__kb - window.__formBar; },
  });
  window.__layoutKeyboard = function () {
    let kb = document.getElementById('kb-emu');
    let bar = document.getElementById('formbar-emu');
    if (!kb) {
      kb = document.createElement('div');
      kb.id = 'kb-emu';
      kb.setAttribute('aria-hidden', 'true');
      document.body.appendChild(kb);
      bar = document.createElement('div');
      bar.id = 'formbar-emu';
      bar.setAttribute('aria-hidden', 'true');
      document.body.appendChild(bar);
    }
    kb.style.cssText = 'position:fixed;left:0;right:0;bottom:0;height:' + window.__kb + 'px;background:var(--border);z-index:40;pointer-events:none';
    bar.style.cssText = 'position:fixed;left:0;right:0;bottom:' + window.__kb + 'px;height:' + window.__formBar + 'px;background:var(--sunken);border-top:1px solid var(--border);z-index:40;pointer-events:none';
    window.visualViewport.dispatchEvent(new Event('resize'));
  };
  document.addEventListener('DOMContentLoaded', window.__layoutKeyboard);
})();`;
}

/** Sets the emulated keyboard (0: down) and form bar heights, in px, on a loaded page. */
export async function setKeyboard(page: Page, keyboard: number, formBar = 0): Promise<void> {
  await page.evaluate(
    ([kb, bar]) => {
      const w = window as unknown as {
        __kb: number;
        __formBar: number;
        __layoutKeyboard: () => void;
      };
      w.__kb = kb as number;
      w.__formBar = bar as number;
      w.__layoutKeyboard();
    },
    [keyboard, formBar],
  );
}

/** Where a box ends, as the page sees it (the room above the keyboard and the form bar). */
export interface Box {
  x: number;
  y: number;
  width: number;
  height: number;
}

/** True when `b` lies fully inside the area above the keyboard (and the form bar), and inside the width. */
export function insideAbove(
  b: Box | null,
  viewport: { width: number; height: number },
  below: number,
) {
  return (
    !!b &&
    b.x >= 0 &&
    b.y >= 0 &&
    b.x + b.width <= viewport.width &&
    b.y + b.height <= viewport.height - below + 0.5
  );
}
