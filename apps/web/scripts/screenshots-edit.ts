/**
 * Regenerates docs/screenshots/batch6/ (the editor, tasks 6.3 and 6.6) from
 * the BUILT app against the REAL API: `npm run screenshots` builds apps/web,
 * then this script starts the API with writes enabled over a local bare remote
 * seeded from fixtures/read-view (deleted afterwards), serves dist/ with
 * `vite preview` proxying /api through the review-mode proxy (GET, HEAD and
 * POST /api/notes/<id>/save only), and captures with Playwright Chromium.
 * These are harness captures, not device captures.
 *
 * 390 px is a phone with an EMULATED on-screen keyboard: an init script makes
 * `visualViewport` report a 336 px shorter height and fires `resize`, and a
 * grey block marks where the keyboard would be. 820 px is an iPad with a
 * hardware keyboard (inline toolbar), 1280 px a desktop (toolbar, Outline and
 * Linked from beside the editor).
 *
 * Checks before publishing: the accessory bar sits on the emulated keyboard
 * and the cursor line stays above it; every visible control is at least
 * 44x44 px; the only non-GET request is the one save the harness makes, and it
 * lands in the temporary remote as one `#pocket:` commit.
 *
 * Needs Chromium for Playwright once: `npx playwright install chromium`.
 */
import { mkdirSync, rmSync, writeFileSync } from 'node:fs';
import type { AddressInfo } from 'node:net';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { chromium, type Page } from 'playwright';
import { format, resolveConfig } from 'prettier';
import { preview } from 'vite';
import { NotesRepo } from '../../api/src/git/repo.ts';
import { ServedIndex } from '../../api/src/notes.ts';
import { FtsStore } from '../../api/src/search/store.ts';
import { buildApp, refreshIndex } from '../../api/src/server.ts';
import {
  APP_AUTHOR,
  BRANCH,
  commitInfo,
  makeRemote,
  remoteHead,
} from '../../api/test/bare-remote.ts';
import { apiProxy } from './api-proxy.ts';
import { publishDir } from './publish-dir.ts';
import { auditTouchTargets } from './touch-audit.ts';
import { isApiWrite } from './api-writes.ts';

const WEB_ROOT = fileURLToPath(new URL('..', import.meta.url));
const OUT_DIR = join(WEB_ROOT, '..', '..', 'docs', 'screenshots', 'batch6');
const FIXTURES = join(WEB_ROOT, '..', '..', 'fixtures', 'read-view');
const THEMES = ['light', 'dark'] as const;
type Theme = (typeof THEMES)[number];
const KEYBOARD = 336;
const NOTE = 'Compost basics';

interface View {
  width: number;
  height: number;
  /** Phone: touch, coarse pointer, emulated keyboard. */
  phone: boolean;
  slug: string;
  shows: string;
}

const VIEWS: View[] = [
  {
    width: 390,
    height: 844,
    phone: true,
    slug: 'keyboard',
    shows: `Edit on a phone with an emulated ${KEYBOARD} px on-screen keyboard (grey block): raw org text with highlighting, muted ID line with "ID locked", the accessory bar (link, H−, H+, *, -, TODO, :#:, B, I, quote; it scrolls sideways) on the keyboard, cursor line above the bar`,
  },
  {
    width: 820,
    height: 1180,
    phone: false,
    slug: 'ipad',
    shows:
      'Edit at iPad width with a hardware keyboard: header with Read/Edit and Done, the inline toolbar, the editor filling the note body (Linked from hidden while editing below 1024 px)',
  },
  {
    width: 1280,
    height: 800,
    phone: false,
    slug: 'desktop',
    shows:
      'Edit on a desktop: inline toolbar (shortcuts in tooltips), editor in the main column, Outline and Linked from beside it',
  },
];

interface Shot {
  file: string;
  view: View;
  theme: Theme;
}

const SHOTS: Shot[] = VIEWS.flatMap((view) =>
  THEMES.map((theme): Shot => ({
    file: `6.6-edit-${view.slug}-${view.width}-${theme}.png`,
    view,
    theme,
  })),
);

async function startApi() {
  const remote = await makeRemote(FIXTURES);
  const repo = new NotesRepo({
    dir: remote.appDir,
    remote: remote.bare,
    branch: BRANCH,
    author: APP_AUTHOR,
    canPush: true,
  });
  const fts = FtsStore.open(null);
  const index = new ServedIndex(fts);
  await repo.ensureClone();
  await refreshIndex(repo, index, true);
  // Writes enabled in code against the local temporary remote (no key is read).
  const app = buildApp({ repo, index, writes: { enabled: true, keyFile: '/run/secrets/unused' } });
  await app.listen({ host: '127.0.0.1', port: 0 });
  const { port } = app.server.address() as AddressInfo;
  const id = index.snapshot().nodes.find((n) => n.level === 0 && n.title === NOTE)?.id;
  if (!id) throw new Error(`fixture note "${NOTE}" not in the index`);
  return {
    url: `http://127.0.0.1:${port}`,
    id,
    remote,
    close: async () => {
      await app.close();
      fts.close();
      remote.cleanup();
    },
  };
}

/**
 * Emulates an on-screen keyboard: a shorter visualViewport and a grey block
 * where it sits. A plain string, because tsx wraps functions with helpers the
 * page does not have.
 */
const EMULATE_KEYBOARD = `(() => {
  const keyboard = ${KEYBOARD};
  if (typeof VisualViewport === 'undefined') return;
  Object.defineProperty(VisualViewport.prototype, 'height', {
    configurable: true,
    get: function () { return window.innerHeight - keyboard; },
  });
  document.addEventListener('DOMContentLoaded', function () {
    const kb = document.createElement('div');
    kb.id = 'emulated-keyboard';
    kb.setAttribute('aria-hidden', 'true');
    kb.style.cssText = 'position:fixed;left:0;right:0;bottom:0;height:' + keyboard + 'px;background:var(--border);z-index:40;pointer-events:none';
    document.body.appendChild(kb);
    window.visualViewport.dispatchEvent(new Event('resize'));
  });
})();`;

async function checkBar(page: Page, label: string): Promise<void> {
  // CodeMirror scrolls in its next measure pass: allow it a moment.
  await page
    .waitForFunction(
      () => {
        const bar = document.querySelector('[data-accessory-bar]');
        const node = window.getSelection()?.focusNode ?? null;
        const el = node instanceof Element ? node : (node?.parentElement ?? null);
        const line = el?.closest('.cm-line');
        return (
          !!bar && !!line && line.getBoundingClientRect().bottom <= bar.getBoundingClientRect().top
        );
      },
      undefined,
      { timeout: 3000 },
    )
    .catch(() => undefined);
  const got = await page.evaluate(() => {
    const bar = document.querySelector<HTMLElement>('[data-accessory-bar]');
    const node = window.getSelection()?.focusNode ?? null;
    const el = node instanceof Element ? node : (node?.parentElement ?? null);
    const line = el?.closest('.cm-line')?.getBoundingClientRect() ?? null;
    return {
      bar: bar
        ? {
            // Where the bar ends, from the layout viewport's bottom (it is lifted by a transform).
            above: Math.round(window.innerHeight - bar.getBoundingClientRect().bottom),
            top: bar.getBoundingClientRect().top,
          }
        : null,
      caretBottom: line ? line.bottom : null,
    };
  });
  if (!got.bar || got.bar.above !== KEYBOARD) {
    throw new Error(`accessory bar not on the keyboard on ${label}: ${JSON.stringify(got)}`);
  }
  if (got.caretBottom === null || got.caretBottom > got.bar.top) {
    throw new Error(`cursor line hidden under the bar on ${label}: ${JSON.stringify(got)}`);
  }
}

function readme(shots: Shot[]): string {
  const rows = shots.map(
    (s) => `| \`${s.file}\` | 6.3, 6.6 | ${s.view.width}px | ${s.theme} | ${s.view.shows} |`,
  );
  return [
    '# Batch 6 screenshots (editor)',
    '',
    'These are **harness captures, not device captures**: Playwright Chromium (headless) against the',
    'built app served by `vite preview`, with `/api` proxied (review-mode proxy: GET, HEAD and the',
    'save path only) to the real API (`buildApp`, `NotesRepo`, `ServedIndex`) over a temporary local',
    'bare remote seeded from `fixtures/read-view/`. Regenerate with `npm run screenshots` (script:',
    '`apps/web/scripts/screenshots-edit.ts`).',
    '',
    `- **390×844** (scale 2, touch): the on-screen keyboard is **emulated**: \`visualViewport\` reports`,
    `  a ${KEYBOARD} px shorter height and a grey block marks the keyboard. Real iOS keyboard behaviour`,
    '  is not verified by these images (see `docs/review-batches-4-6.md`, "What was NOT verified").',
    '- **820×1180** (scale 2, no touch): iPad width with a hardware keyboard.',
    '- **1280×800** (scale 1): desktop.',
    '',
    'The note is "Compost basics"; on the phone the cursor is at the end of its last line, on the',
    'wider views at the top of the note. The theme is set the',
    'way a user sets it (the saved setting in localStorage). Reduced motion is on. All content is',
    'invented sample text from `fixtures/read-view/`. The harness also types one character and taps',
    'Done once, checking that this is the only non-GET request and that it lands in the temporary',
    'remote as one `#pocket:` commit.',
    '',
    '| File | Task | Width | Theme | Shows |',
    '| --- | --- | --- | --- | --- |',
    ...rows,
    '',
  ].join('\n');
}

async function main(): Promise<void> {
  const api = await startApi();
  const server = await preview({
    root: WEB_ROOT,
    preview: {
      port: 4191,
      strictPort: false,
      proxy: { '/api': apiProxy(api.url, { allowSave: true }) },
    },
  });
  const base = server.resolvedUrls?.local[0]?.replace(/\/$/, '');
  if (!base) throw new Error('vite preview did not report a URL');
  const browser = await chromium.launch();
  const staging = join(dirname(OUT_DIR), `.batch6-staging-${process.pid}`);
  const backup = join(dirname(OUT_DIR), `.batch6-backup-${process.pid}`);
  rmSync(staging, { recursive: true, force: true });
  mkdirSync(staging, { recursive: true });
  const nonGet: string[] = [];
  try {
    let touchFailures = 0;
    let touchMeasured = 0;
    for (const shot of SHOTS) {
      const { view } = shot;
      const ctx = await browser.newContext({
        viewport: { width: view.width, height: view.height },
        deviceScaleFactor: view.width < 1024 ? 2 : 1,
        hasTouch: view.phone,
        isMobile: view.phone,
        reducedMotion: 'reduce',
        colorScheme: 'light',
      });
      await ctx.addInitScript(
        (theme) => window.localStorage.setItem('orp-theme', theme),
        shot.theme,
      );
      if (view.phone) await ctx.addInitScript(EMULATE_KEYBOARD);
      const page = await ctx.newPage();
      page.on('request', (req) => {
        if (isApiWrite(req)) {
          nonGet.push(`${req.method()} ${new URL(req.url()).pathname}`);
        }
      });
      await page.goto(`${base}/#/note/${encodeURIComponent(api.id)}`);
      await page.getByRole('heading', { level: 1, name: NOTE }).waitFor();
      await page.getByText('Edit', { exact: true }).click();
      const editor = page.getByRole('textbox', { name: 'Note text' });
      await editor.waitFor();
      await page.evaluate(() => document.fonts.ready);
      // Cursor at the end of the last line, as when continuing a note.
      await editor.click();
      await page.keyboard.press('Control+End');
      if (view.phone) {
        await page.locator('[data-accessory-bar]').waitFor();
        await checkBar(page, shot.file);
      } else {
        await page.locator('[data-inline-toolbar]').waitFor();
        // Wide views: the top of the note (header, toolbar, ID lock), cursor at the start.
        await page.keyboard.press('Control+Home');
        await page.evaluate(() => window.scrollTo(0, 0));
      }
      await page.screenshot({ path: join(staging, shot.file), caret: 'hide' });
      const [measured, failed] = await auditTouchTargets(page, shot.file);
      touchMeasured += measured;
      touchFailures += failed;
      await ctx.close();
      console.log(`captured ${shot.file}`);
    }
    if (nonGet.length) throw new Error(`editor sent writes without typing: ${nonGet.join(', ')}`);

    // One save through the proxy: type, Done, back in Read; exactly one POST, one commit.
    const before = await remoteHead(api.remote);
    const ctx = await browser.newContext({ viewport: { width: 1280, height: 800 } });
    const page = await ctx.newPage();
    page.on('request', (req) => {
      if (isApiWrite(req)) {
        nonGet.push(`${req.method()} ${new URL(req.url()).pathname}`);
      }
    });
    await page.goto(`${base}/#/note/${encodeURIComponent(api.id)}`);
    await page.getByText('Edit', { exact: true }).click();
    const editor = page.getByRole('textbox', { name: 'Note text' });
    await editor.click();
    await page.keyboard.press('Control+End');
    await page.keyboard.type(' Saved by the harness.');
    await page.getByRole('button', { name: 'Done' }).click();
    await page
      .locator('[data-note-body]')
      .getByText(/Saved by the harness\./u)
      .waitFor();
    await ctx.close();
    const after = await remoteHead(api.remote);
    const info = await commitInfo(api.remote, after);
    if (after === before || !/^#pocket: UPDATE/u.test(info.subject ?? '')) {
      throw new Error(`save did not land as a #pocket: commit: ${JSON.stringify(info)}`);
    }
    const saves = nonGet.filter((r) => /^POST \/api\/notes\/[^/]+\/save$/u.test(r));
    if (saves.length !== 1 || nonGet.length !== 1) {
      throw new Error(`expected exactly one save request, got: ${nonGet.join(', ')}`);
    }
    console.log(`save ok: one POST …/save, one commit "${info.subject}" in the temporary remote`);
    if (touchFailures) {
      throw new Error(`touch-target audit failed: ${touchFailures} problem(s), see above`);
    }
    console.log(
      `touch targets ok: ${touchMeasured} visible controls measured, all at least 44x44 px`,
    );
    const readmePath = join(OUT_DIR, 'README.md');
    const options = { ...(await resolveConfig(readmePath)), filepath: readmePath };
    writeFileSync(join(staging, 'README.md'), await format(readme(SHOTS), options));
    publishDir(staging, OUT_DIR, backup);
    console.log(`wrote ${SHOTS.length} screenshots and README.md to ${OUT_DIR}`);
  } finally {
    rmSync(staging, { recursive: true, force: true });
    await browser.close();
    await new Promise<void>((resolve) => server.httpServer.close(() => resolve()));
    await api.close();
  }
}

main().catch((err: unknown) => {
  console.error(err);
  process.exit(1);
});
