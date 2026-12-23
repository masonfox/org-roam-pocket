/**
 * theme-families AC13: highlighting adds under 2 KB gz to the entry chunk and
 * all language chunks together are under 30 KB gz. Reads the BUILT dist/ (the
 * e2e job builds first). The entry baseline is the `main-*.js` gz size before
 * slice 3, gzipped with node's zlib as below (main at 3dc6fa0: 174,498 B; Vite's
 * own report says 176.50 kB for the same file, it counts a little differently).
 */
import { readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { gzipSync } from 'node:zlib';
import { expect, test } from '@playwright/test';

const ASSETS = join(fileURLToPath(new URL('..', import.meta.url)), 'dist', 'assets');
const ENTRY_BASELINE_GZ = 174_498;
// Registry data for the enabled families, not highlighting: slice 5 (Tier 1) adds 304 B gz
// (entry 176,368 B with phase 0, 176,672 B with phase 1); slice 6 (Tier 2) adds ~310 B more
// (entry 176,979 B with phase 2); slice 7 (Modus) adds ~130 B (entry 177,108 B with phase 3).
// Each palette slice adds its own.
const PALETTE_REGISTRY_GZ = 1_000;
// The composers' formatting toolbar (t_6ac6d499): Today's wiring only (a lazy loader, a few
// props and one state). The toolbar itself is a separate lazy chunk. Measured +245 B gz locally
// and ~+260 B in CI; main alone already sat within ~110 B of the 2 KB allowance.
const COMPOSER_TOOLBAR_GZ = 500;
// The Tasks tab (replaced the Recent tab, t_0bd7aea1, tasks.md 4.7): a route, the Tasks icon,
// AppFrame's plumbing for the lazy Tasks screen (online flag, toast host, read-only message)
// and the legacy `#/recent` entry. The screen and its completion code are separate lazy
// chunks. Measured: build 1 177,933 B gz locally; with this change 178,993 B locally
// (+1,060 B net of the removed Recent screen) and 179,286 B in CI (4,788 B over the
// baseline, run 50707515904). The 300 B Recent slot is replaced by 1,400 B, 1,100 B more
// than before, which leaves ~110 B of headroom on the CI number.
const TASKS_TAB_GZ = 1_400;
// The quick search (cmdk-quick-search, t_e92d0bcf): the shortcut rules, Find's `?q=&mode=` route,
// the sidebar's search button and AppFrame's lazy loader. The box itself (rows, announcements,
// the dialog) is its own lazy chunk (`QuickSearch-*.js`), loaded the first time it opens.
// Measured: main alone 178,774 B gz, with this change 179,635 B (+861 B) locally.
const QUICK_SEARCH_GZ = 900;
// Delete note (t_c641d3dc, delete-note): the menu item and its hook, the confirm dialog, the
// client's deleteNote and the shell's after-delete handler (back, drop the device's copies, the
// toast with Undo). Measured: main alone 4,788 B over the baseline in CI before this; with this
// change 5,765 B over locally and 6,032 B over in CI (run 50831388964, +267 B against local).
// 1,400 B leaves ~270 B of headroom on the CI number.
const DELETE_NOTE_GZ = 1_400;
// The Settings tab and the shared sidebar title (t_a88a80d6): the gear icon, the redirect from
// `#/more`, the title store (device copy, refresh and save against the server), two NotesApi
// methods and AppFrame's wiring. The Settings screen itself is in the entry chunk already.
// Measured: main 178,779 B gz; with this change 180,227 B gz locally (+1,448 B; 5,729 B over the
// baseline, ~830 B past the old allowance), so 1,500 B leaves ~670 B of headroom locally and
// ~380 B on the CI number (CI measures ~290 B above local).
const SETTINGS_TAB_GZ = 1_500;
// Move to… (t_41271d9f): the "…" menu item and its reasons in NoteScreen, `useMoveNote`, the
// move/list calls and `readMoveResponse` in the API client, the folder helpers and a folder
// icon. The sheet, the write and the toast are one lazy chunk (`MoveController`, with
// `MoveSheet`). Measured locally: the entry chunk grows 958 B gz (178,780 to 179,738 B); a
// first version with everything in the entry grew 1,683 B. CI measures ~290 B above local.
const MOVE_NOTE_GZ = 800;
// The stable composer (t_e4ff3067): `useAutoGrow` (for iOS before 26.2), the send button
// inside the field and its icon. The section field and its bar are lazy chunks. Measured
// locally: main alone 183,531 B gz, with this change 183,799 B (+268 B); CI measures ~320 B
// above local (2,123 B against the 2,000 B limit before this allowance).
const STABLE_COMPOSER_GZ = 400;
// The Settings phone root and sub-screens (settings-reorg L2): the status card, the grouped rows,
// the sub-routes and focus on drill-in and Back. The Settings screen is in the entry chunk already.
// Measured locally: the parent layer 183,947 B gz, with this change 185,494 B (+1,547 B). CI
// measures ~290 B above local, so 1,700 B leaves ~310 B of headroom there.
const SETTINGS_PHONE_GZ = 1_700;
// The Settings desktop page (settings-reorg L3): the section nav (scroll, focus and the current
// section), the section layouts and `#/settings/about`. In the entry chunk with the screen.
// Measured locally: the parent layer 185,490 B gz, with this change 186,815 B (+1,325 B). CI
// measures ~290 B above local, so 1,400 B leaves ~390 B of headroom there.
const SETTINGS_DESKTOP_GZ = 1_400;
// Section actions (section-actions): Move up/down, Delete (with its confirm sheet and backlinks
// list) and Undo, shared by Today and the Note view — `useSectionActions`, `SectionActionsMenu`,
// `SectionMoveControls` and each screen's per-heading wiring. `useSectionActions` first reused
// `SaveController` with a *static* import of `editor/useSaveFlow`, which pulls in the remote-merge
// engine (`@codemirror/merge`, `@codemirror/state`) — CodeMirror was otherwise lazy (the section
// field and the full editor both load it on demand), so this alone put ~36 KB gz of CodeMirror in
// the entry (measured: main 183,970 B gz at the branch's base, 220,671 B gz with every commit
// through disambiguating "More actions", before this fix). `saveThroughFlow` now does
// `await import('../editor/useSaveFlow')` instead, so CodeMirror only loads the first time a move
// or delete actually saves, in the chunk the section field and full editor already share
// (`useSaveFlow-*.js`). Measured after the fix: main 188,932 B gz (+4,962 B over the 183,970 B
// base — Move up/down/Delete/Undo's own menu items, dialog and row wiring, now the only things
// left in the entry). Multi Review fixes (correctness-1/2/4, a11y-1/2/3/4/5, security-note) added
// the shared `MoveBar`/`DeleteSubtreeConfirm` components, `headingHasOwnId` at both screens'
// per-heading call sites, the move bar's live status line and the confirm dialog's fuller copy:
// measured main 192,638 B gz (+3,706 B over the pre-review figure, 8,668 B over the 183,970 B
// base). 7,400 B leaves ~260 B of headroom locally for CI's usual ~290-320 B margin.
const SECTION_ACTIONS_GZ = 7_400;
const gz = (file: string): number => gzipSync(readFileSync(join(ASSETS, file))).length;
const chunks = (prefix: string): string[] =>
  readdirSync(ASSETS).filter((f) => f.startsWith(`${prefix}-`) && f.endsWith('.js'));

// The legacy-modes chunks: named after their module by the bundler.
const MODES = [
  'commonlisp',
  'scheme',
  'clojure',
  'shell',
  'python',
  'javascript',
  'yaml',
  'css',
  'xml',
];

test('the entry chunk grows by under 2 KB gz', () => {
  const found = chunks('main');
  expect(found).toHaveLength(1);
  const entry = found[0] ?? '';
  const size = gz(entry);
  console.log(`entry ${entry}: ${size} B gz, ${size - ENTRY_BASELINE_GZ} B over the baseline`);
  expect(
    size -
      ENTRY_BASELINE_GZ -
      PALETTE_REGISTRY_GZ -
      TASKS_TAB_GZ -
      COMPOSER_TOOLBAR_GZ -
      DELETE_NOTE_GZ -
      SETTINGS_TAB_GZ -
      MOVE_NOTE_GZ -
      QUICK_SEARCH_GZ -
      STABLE_COMPOSER_GZ -
      SETTINGS_PHONE_GZ -
      SETTINGS_DESKTOP_GZ -
      SECTION_ACTIONS_GZ,
  ).toBeLessThan(2_000);
});

test('all language chunks together are under 30 KB gz', () => {
  let total = 0;
  for (const mode of MODES) {
    const found = chunks(mode);
    expect(found, mode).toHaveLength(1);
    const size = gz(found[0] ?? '');
    console.log(`${mode}: ${size} B gz`);
    total += size;
  }
  for (const f of chunks('engine')) total += gz(f);
  console.log(`languages + tokenizer: ${total} B gz`);
  expect(total).toBeLessThan(30_000);
});
