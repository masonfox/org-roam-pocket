/**
 * section-actions: the `⋯` menu replaced the old standalone "Add under <X>"
 * button (2026-12-22). Shared by every e2e spec that used to click that
 * button directly: opens the heading's `⋯` (desktop `OverflowMenu`, or the
 * phone `Sheet`) and chooses an item from it, named like
 * `NoteScreen.sections.test.tsx`'s `chooseAction` component-test helper.
 */
import type { Page } from '@playwright/test';

/** The heading's `⋯` button, matched by its name (its heading's exact text). */
export function moreActionsFor(page: Page, heading: string) {
  return page.getByRole('button', { name: `More actions for “${heading}”` });
}

/**
 * Opens `heading`'s `⋯` and chooses `label` (Add under, Move up, Move down,
 * or Delete…): a desktop `OverflowMenu` item is a `menuitem`, a phone
 * `Sheet` item a plain `button`.
 */
export async function chooseSectionAction(
  page: Page,
  heading: string,
  label: string | RegExp,
): Promise<void> {
  await moreActionsFor(page, heading).first().click();
  const menuitem = page.getByRole('menuitem', { name: label });
  const item = (await menuitem.count()) > 0 ? menuitem : page.getByRole('button', { name: label });
  await item.click();
}

/** Opens `heading`'s `⋯` and chooses Add under: the old direct button's replacement. */
export function openAddUnder(page: Page, heading: string): Promise<void> {
  return chooseSectionAction(page, heading, 'Add under');
}
