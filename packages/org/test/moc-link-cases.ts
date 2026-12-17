/**
 * The link-to-MOC golden cases (task 12.1): invented text only. The steps run
 * in order over `fixtures/moc-link/before/` (every file read as the previous
 * steps left it), and the result is `fixtures/moc-link/notes/`, which the
 * Emacs oracle indexes in `npm run conformance`. Mason compares the results
 * with what his Emacs link-to-MOC command writes (human check, task 12.3).
 */
export const MOC_LINK_ROOT = 'maps/sample_root.org';

export interface MocLinkStep {
  /** The note linked (its file). */
  note: string;
  /** Its new parent (a MOC or the root note). */
  moc: string;
  /** What the step shows. */
  shows: string;
  /** Files the step changes (the others stay byte for byte). */
  changes: readonly string[];
}

export const MOC_LINK_STEPS: readonly MocLinkStep[] = [
  {
    note: 'permanent/basil_cuttings.org',
    moc: 'maps/herb_garden.org',
    shows:
      'no parent yet: #+parent after #+filetags; the third entry under * Notes, before ** To sort',
    changes: ['permanent/basil_cuttings.org', 'maps/herb_garden.org'],
  },
  {
    note: 'permanent/mint_runners.org',
    moc: 'maps/kitchen_map.org',
    shows:
      'change the parent in place; the previous MOC is not edited; a CRLF MOC without * Notes gets a blank line, * Notes and the entry',
    changes: ['permanent/mint_runners.org', 'maps/kitchen_map.org'],
  },
  {
    note: 'maps/spice_rack.org',
    moc: MOC_LINK_ROOT,
    shows: 'a MOC under root: :moc:kitchen:top:, entry under * Maps of Content',
    changes: ['maps/spice_rack.org', MOC_LINK_ROOT],
  },
  {
    note: 'permanent/soup_stock.org',
    moc: MOC_LINK_ROOT,
    shows: 'a plain note under root: entry under * Other Higher-Order Notes, filetags unchanged',
    changes: ['permanent/soup_stock.org', MOC_LINK_ROOT],
  },
  {
    note: 'maps/pantry_staples.org',
    moc: 'maps/kitchen_map.org',
    shows: 'a top MOC relinked under a MOC: :moc:nest:; the root is not edited',
    changes: ['maps/pantry_staples.org', 'maps/kitchen_map.org'],
  },
  {
    note: 'permanent/thyme_drying.org',
    moc: 'maps/herb_garden.org',
    shows:
      'already listed: the MOC is not modified; #+parent after #+title (no #+created or #+filetags)',
    changes: ['permanent/thyme_drying.org'],
  },
  {
    note: 'permanent/seed_saving.org',
    moc: 'maps/seed_map.org',
    shows: 'a MOC without a final line break: one is added before the entry',
    changes: ['permanent/seed_saving.org', 'maps/seed_map.org'],
  },
  {
    note: 'permanent/plain_jar.org',
    moc: 'maps/seed_map.org',
    shows: 'a note with no keywords: #+parent right after the property drawer',
    changes: ['permanent/plain_jar.org', 'maps/seed_map.org'],
  },
  {
    note: 'permanent/chive_flowers.org',
    moc: 'maps/herb_garden.org',
    shows: 'a CRLF note: the #+parent line ends in CRLF; the LF MOC gets an LF entry',
    changes: ['permanent/chive_flowers.org', 'maps/herb_garden.org'],
  },
  {
    note: 'maps/sauce_shelf.org',
    moc: MOC_LINK_ROOT,
    shows:
      'Q155, missing entry repaired: the parent is already the root but the root does not list it; only the entry is added (under * Maps of Content), the note is unchanged',
    changes: [MOC_LINK_ROOT],
  },
  {
    note: 'maps/sauce_shelf.org',
    moc: 'maps/kitchen_map.org',
    shows:
      'two #+filetags lines (:moc: then :top:kitchen:): top removed, nest once at the end of the last line, the first line kept byte for byte',
    changes: ['maps/sauce_shelf.org', 'maps/kitchen_map.org'],
  },
];
