/** @vitest-environment jsdom */
/**
 * Task 4.1: the org renderer in the DOM. Construct tests (headings, lists,
 * checkboxes, TODO/DONE, timestamps, tables, quotes, emphasis, links, tag
 * chips, literal fallback) plus a markup snapshot of every fixture note. The
 * snapshots live under fixtures/render-snapshots/ (fixture IDs are UUID-shaped
 * and the hygiene check allows them only under fixtures/).
 */
import { readFileSync, readdirSync, statSync } from 'node:fs';
import { join, relative } from 'node:path';
import { indexCorpus, nodeTypes, parseOrgDocument, type SourceFile } from '@org-roam-pocket/org';
import { cleanup, render, screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { renderToStaticMarkup } from 'react-dom/server';
import { afterEach, describe, expect, it, vi } from 'vitest';
import type { IndexNode } from '../src/api/client';
import { buildLookup, EMPTY_LOOKUP, type NoteLookup } from '../src/read/lookup';
import { OrgBlocks, OrgProvider, type LinkActions } from '../src/read/OrgView';
import { EDGE_NOTES, READ_VIEW } from './fixture-api';

afterEach(cleanup);

const NO_ACTIONS: LinkActions = { onMissingRoam: () => undefined, onMissingId: () => undefined };

function view(text: string, lookup: NoteLookup = EMPTY_LOOKUP, actions = NO_ACTIONS) {
  const doc = parseOrgDocument(text);
  return render(
    <OrgProvider lookup={lookup} actions={actions}>
      <OrgBlocks blocks={doc.blocks} />
    </OrgProvider>,
  );
}

const LOOKUP = buildLookup({
  nodes: [
    {
      id: 'n-1',
      title: 'Known Note',
      aliases: ['Known Alias'],
      file: 'permanent/k.org',
      level: 0,
      olp: null,
      tags: [],
      type: 'note',
    },
  ],
});

describe('constructs', () => {
  it('headings: level tags, TODO and DONE keywords, priority and tag chips', () => {
    const { container } = view(
      '* TODO [#A] Pull quotes :quotes:books:\n** DONE Old task\n*** Deep\n',
    );
    const [h1, h2, h3] = container.querySelectorAll('h2, h3, h4');
    expect(h1!.tagName).toBe('H2');
    expect(h1!.querySelector('[data-org="todo"]')?.className).toContain('text-org-todo');
    // The stars sit in the margin, hidden from screen readers (batch 9 heading hierarchy).
    expect(h1!.querySelector('[data-org="stars"]')?.getAttribute('aria-hidden')).toBe('true');
    // Tag chips show the bare word, without the org colons (C08).
    expect(h1!.textContent).toBe('*TODO[#A]Pull quotesquotesbooks');
    expect([...h1!.querySelectorAll('.text-org-tag')].map((c) => c.textContent)).toEqual([
      'quotes',
      'books',
    ]);
    expect(h2!.tagName).toBe('H3');
    expect(h2!.querySelector('[data-org="done"]')?.className).toContain('text-org-done');
    expect(h2!.className).toContain('text-muted');
    expect(h3!.tagName).toBe('H4');
  });

  it('planning lines and inline timestamps are styled as dates', () => {
    const { container } = view(
      '* Task\nSCHEDULED: <2026-12-14 Mon> DEADLINE: <2026-12-20 Sun>\nMet on [2026-12-13 Sun 10:00].\n',
    );
    const times = [...container.querySelectorAll('time')];
    expect(times.map((t) => t.textContent)).toEqual([
      '<2026-12-14 Mon>',
      '<2026-12-20 Sun>',
      '[2026-12-13 Sun 10:00]',
    ]);
    for (const t of times) expect(t.className).toContain('text-org-date');
    expect(container.querySelector('[data-org="planning"]')?.textContent).toContain('SCHEDULED:');
  });

  it('lists: bullets, ordered, checkboxes (open, done, partial) and nesting', () => {
    const { container } = view(
      '- [ ] open\n- [X] done\n- [-] partly\n- plain\n  1. first\n  2. second\n',
    );
    const boxes = [...container.querySelectorAll('[data-checkbox]')];
    expect(
      boxes.map((b) => [b.getAttribute('data-checkbox'), b.getAttribute('aria-label')]),
    ).toEqual([
      ['open', 'not done'],
      ['done', 'done'],
      ['partial', 'partly done'],
    ]);
    expect(container.querySelector('ul > li ol')?.querySelectorAll('li')).toHaveLength(2);
    // Checkboxes are not form controls: the read view is not an editor.
    expect(container.querySelector('input')).toBeNull();
  });

  it('tables: header row above the rule, cells with inline objects', () => {
    view('| Name | Note |\n|------+------|\n| a | *b* |\n| c | =d= |\n');
    expect(screen.getAllByRole('columnheader').map((c) => c.textContent)).toEqual(['Name', 'Note']);
    expect(screen.getAllByRole('cell').map((c) => c.textContent)).toEqual(['a', 'b', 'c', 'd']);
    expect(screen.getByRole('table').querySelector('strong')?.textContent).toBe('b');
  });

  it('quotes, verse, src and example blocks', () => {
    const { container } = view(
      '#+begin_quote\nA *quoted* line\n#+end_quote\n#+begin_verse\none\ntwo\n#+end_verse\n#+begin_src js\nconst a = 1;\n#+end_src\n#+begin_example\nraw *text*\n#+end_example\n',
    );
    expect(container.querySelector('blockquote strong')?.textContent).toBe('quoted');
    expect(container.querySelectorAll('br')).toHaveLength(1);
    expect(container.querySelector('pre[data-lang="js"]')?.textContent).toBe('const a = 1;');
    expect(container.querySelector('pre[data-org="example"]')?.textContent).toBe('raw *text*');
  });

  it('emphasis: bold, italic, underline, strike, verbatim and code', () => {
    const { container } = view('*b* /i/ _u_ +s+ =v= ~c~\n');
    const p = container.querySelector('p')!;
    expect(p.querySelector('strong')?.textContent).toBe('b');
    expect(p.querySelector('em')?.textContent).toBe('i');
    expect(p.querySelector('.underline')?.textContent).toBe('u');
    expect(p.querySelector('s')?.textContent).toBe('s');
    expect([...p.querySelectorAll('code')].map((c) => c.getAttribute('data-org'))).toEqual([
      'verbatim',
      'code',
    ]);
    expect(p.textContent).toBe('b i u s v c');
  });

  it('links: resolved id and roam (by title or alias) open the note', () => {
    view('[[id:n-1][by id]] [[roam:Known Note]] [[roam:Known Alias][alias]]\n', LOOKUP);
    for (const name of ['by id', 'Known Note', 'alias']) {
      const a = screen.getByRole('link', { name });
      expect(a.getAttribute('href')).toBe('#/note/n-1');
      expect(a.getAttribute('data-link')).toBe('note');
      expect(a.className).toContain('text-org-link');
    }
  });

  it('links: missing roam and unknown id are a distinct missing style and call their action', async () => {
    const actions = { onMissingRoam: vi.fn(), onMissingId: vi.fn() };
    view('[[roam:Not Yet Written]] and [[id:gone][old]]\n', LOOKUP, actions);
    const roam = screen.getByRole('button', { name: /^Not Yet Written\s*\(doesn't exist yet\)$/u });
    const id = screen.getByRole('button', { name: /^old\s*\(note not found\)$/u });
    expect(roam.className).toContain('decoration-dashed');
    expect(roam.className).not.toContain('text-org-link');
    await userEvent.click(roam);
    await userEvent.click(id);
    expect(actions.onMissingRoam).toHaveBeenCalledWith(
      'Not Yet Written',
      expect.objectContaining({ t: 'link', linkType: 'roam', target: 'Not Yet Written' }),
    );
    expect(actions.onMissingId).toHaveBeenCalledWith('gone');
  });

  it('links: http(s) opens in a new tab, mailto in place, other types are text', () => {
    const { container } = view(
      '[[https://e.example.com/x][web]] <https://a.example.com> [[mailto:a@example.com][mail]] [[file:x.txt][a file]] [[*Heading][fuzzy]]\n',
    );
    const web = screen.getByRole('link', { name: 'web' });
    expect(web.getAttribute('href')).toBe('https://e.example.com/x');
    expect(web.getAttribute('target')).toBe('_blank');
    expect(screen.getByRole('link', { name: 'https://a.example.com' }).getAttribute('target')).toBe(
      '_blank',
    );
    expect(screen.getByRole('link', { name: 'mail' }).hasAttribute('target')).toBe(false);
    expect(
      [...container.querySelectorAll('[data-link="other"]')].map((e) => e.textContent),
    ).toEqual(['a file', 'fuzzy']);
  });

  it('drawers, rules and fixed-width lines are shown; comment lines and #+keywords except transclude are hidden (decision 5)', () => {
    const { container } = view(
      ':LOGBOOK:\n- clocked\n:END:\n# a comment\n#+source: somewhere\n-----\n: fixed\n#+begin_comment\nblock\n#+end_comment\n',
    );
    expect(container.querySelector('details summary')?.textContent).toBe(':LOGBOOK:');
    expect(container.querySelector('[data-org="comment"]')).toBeNull();
    expect(container.textContent).not.toContain('a comment');
    // Comment blocks are not comment lines: still shown, muted (not part of decision 5).
    expect(container.querySelector('[data-org="comment-block"]')?.textContent).toBe('block');
    // `#+key:` lines are file metadata: not shown in the body.
    expect(container.querySelector('[data-org="keyword"]')).toBeNull();
    expect(container.textContent).not.toContain('#+source');
    expect(container.textContent).not.toContain('somewhere');
    expect(container.querySelector('hr')).not.toBeNull();
    expect(container.querySelector('[data-org="fixed"]')?.textContent).toBe('fixed');
  });

  it('literal fallback: unsupported constructs are shown as written, never dropped', () => {
    const src = [
      '#+BEGIN: clocktable :scope file',
      '| x |',
      '#+END:',
      '+---+',
      '| a |',
      '+---+',
      '[fn:1] A footnote with \\alpha and {{{macro}}} and $x^2$.',
    ].join('\n');
    const { container } = view(src);
    const literals = [...container.querySelectorAll('[data-org="literal"]')];
    expect(literals.map((l) => l.textContent)).toEqual([
      '#+BEGIN: clocktable :scope file\n| x |\n#+END:',
      '+---+\n| a |\n+---+',
    ]);
    expect(container.querySelector('p')?.textContent).toBe(
      '[fn:1] A footnote with \\alpha and {{{macro}}} and $x^2$.',
    );
  });

  it('property drawers and the ID are never rendered', () => {
    const { container } = view(
      ':PROPERTIES:\n:ID: secret-id\n:END:\n#+title: T\n* H\n:PROPERTIES:\n:ID: other-id\n:END:\nBody\n',
    );
    expect(container.textContent).not.toContain('secret-id');
    expect(container.textContent).not.toContain('other-id');
    expect(container.textContent).not.toContain('PROPERTIES');
    expect(within(container).getByRole('heading', { name: 'H' }).id).toBe('h-h');
  });
});

/** Every `.org` file under `root`, with paths relative to it. */
function orgFiles(root: string): SourceFile[] {
  const out: SourceFile[] = [];
  const walk = (dir: string) => {
    for (const name of readdirSync(dir).sort()) {
      const p = join(dir, name);
      if (statSync(p).isDirectory()) walk(p);
      else if (name.endsWith('.org')) {
        out.push({ path: relative(root, p).split('\\').join('/'), text: readFileSync(p, 'utf8') });
      }
    }
  };
  walk(root);
  return out;
}

function lookupFor(files: SourceFile[]): NoteLookup {
  const index = indexCorpus(files);
  const types = nodeTypes(index);
  const nodes: IndexNode[] = index.nodes.map((n) => ({ ...n, type: types.get(n.id) ?? 'note' }));
  return buildLookup({ nodes });
}

describe('snapshots of the fixture notes', () => {
  for (const [corpus, root] of [
    ['edge-notes', EDGE_NOTES],
    ['read-view', READ_VIEW],
  ] as const) {
    const files = orgFiles(root);
    const lookup = lookupFor(files);
    it.each(files.map((f) => [f.path, f] as const))(`${corpus}/%s`, async (path, file) => {
      const doc = parseOrgDocument(file.text);
      const html = renderToStaticMarkup(
        <OrgProvider lookup={lookup} actions={NO_ACTIONS}>
          <OrgBlocks blocks={doc.blocks} />
        </OrgProvider>,
      );
      // One element per line keeps the snapshot diffable.
      const pretty = html.replace(/></gu, '>\n<');
      await expect(pretty + '\n').toMatchFileSnapshot(
        join(root, '..', 'render-snapshots', corpus, `${path.replace(/\.org$/u, '')}.html`),
      );
    });
  }
});
