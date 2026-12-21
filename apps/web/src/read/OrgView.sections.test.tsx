/** @vitest-environment jsdom */
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { parseOrgDocument } from '@org-roam-pocket/org';
import { cleanup, render, screen, within } from '@testing-library/react';
import { afterEach, describe, expect, it } from 'vitest';
import { headingTag, OrgBlocks, outlineOf } from './OrgView';

/**
 * The heading hierarchy (Mason's design task, 2026-12-16): the org tree as
 * nested sections, `*` as h2, `**` as h3, `***` and deeper as h4, stars in the
 * margin hidden from screen readers, and the indent from the nesting.
 */

afterEach(cleanup);

const TEXT = [
  '#+title: Sample',
  'Before any heading.',
  '* TODO Garden :outdoor:',
  'The garden body.',
  '** Beds',
  'Under beds.',
  '*** North bed',
  'Under the north bed.',
  '**** Corner',
  'In the corner.',
  '** Paths',
  '* Kitchen',
  'Soup.',
  '*** Skipped a level',
  'Still nested under Kitchen.',
  '',
].join('\n');

function renderText(text: string) {
  const doc = parseOrgDocument(text);
  return render(
    <div data-testid="body">
      <OrgBlocks blocks={doc.blocks} />
    </div>,
  );
}

const sectionOf = (name: string) => {
  const h = screen.getByRole('heading', { name: new RegExp(`^(TODO ?)?${name}`, 'u') });
  return h.closest('section') as HTMLElement;
};

describe('heading hierarchy: nested sections (Mason, 2026-12-16)', () => {
  it('maps levels to h2, h3 and h4 (the page h1 is the title)', () => {
    expect([1, 2, 3, 4, 7].map(headingTag)).toEqual(['h2', 'h3', 'h4', 'h4', 'h4']);
    renderText(TEXT);
    const tags = screen.getAllByRole('heading').map((h) => `${h.tagName}:${h.id ? 'a' : '-'}`);
    expect(tags.map((t) => t.split(':')[0])).toEqual(['H2', 'H3', 'H4', 'H4', 'H3', 'H2', 'H4']);
    // Outline anchors stay on the headings.
    expect(tags.every((t) => t.endsWith(':a'))).toBe(true);
  });

  it('nests each heading and everything under it in <section data-level="N">', () => {
    renderText(TEXT);
    const garden = sectionOf('Garden');
    const beds = sectionOf('Beds');
    const north = sectionOf('North bed');
    const corner = sectionOf('Corner');
    const paths = sectionOf('Paths');
    const kitchen = sectionOf('Kitchen');
    const skipped = sectionOf('Skipped a level');
    expect(
      [garden, beds, north, corner, paths, kitchen, skipped].map((s) => s.dataset.level),
    ).toEqual(['1', '2', '3', '4', '2', '1', '3']);
    expect(beds.parentElement).toBe(garden);
    expect(north.parentElement).toBe(beds);
    expect(corner.parentElement).toBe(north);
    expect(paths.parentElement).toBe(garden);
    expect(kitchen.parentElement).toBe(screen.getByTestId('body'));
    // A skipped level still nests under the nearer, higher heading.
    expect(skipped.parentElement).toBe(kitchen);
    // Body text sits in its own heading's section (so it follows that indent).
    expect(screen.getByText('Under beds.').closest('section')).toBe(beds);
    expect(screen.getByText('In the corner.').closest('section')).toBe(corner);
    expect(screen.getByText('Still nested under Kitchen.').closest('section')).toBe(skipped);
    // Blocks before the first heading stay outside any section.
    expect(screen.getByText('Before any heading.').closest('section')).toBeNull();
  });

  it('shows the stars in the margin, aria-hidden, one per level', () => {
    renderText(TEXT);
    for (const [name, stars] of [
      ['Garden', '*'],
      ['Beds', '**'],
      ['North bed', '***'],
      ['Corner', '****'],
    ] as const) {
      const h = within(sectionOf(name)).getAllByRole('heading')[0] as HTMLElement;
      const star = h.querySelector('[data-org="stars"]') as HTMLElement;
      expect(star.textContent).toBe(stars);
      expect(star.getAttribute('aria-hidden')).toBe('true');
      // Not part of the heading's accessible name.
      expect(screen.getByRole('heading', { name: new RegExp(`^(TODO ?)?${name}`, 'u') })).toBe(h);
    }
    // Keyword and tags still render.
    const garden = screen.getByRole('heading', { name: /Garden/u });
    expect(within(garden).getByText('TODO')).toBeTruthy();
    expect(within(garden).getByText('outdoor')).toBeTruthy();
  });

  it('outlineOf: a file without headings is all "before"; with none before, none', () => {
    const flat = outlineOf(parseOrgDocument('Just text.\n').blocks);
    expect(flat.sections).toEqual([]);
    expect(flat.before).toHaveLength(1);
    const only = outlineOf(parseOrgDocument('* A\n** B\n* C\n').blocks);
    expect(only.before).toEqual([]);
    expect(only.sections.map((s) => [s.b.level, s.children.length])).toEqual([
      [1, 1],
      [1, 0],
    ]);
  });

  it('indent and space come from the org tokens, defined in every theme', () => {
    const root = join(__dirname, '..');
    const css = readFileSync(join(root, 'app.css'), 'utf8');
    // Each nested section is indented by --org-indent; levels space by their tokens.
    expect(css).toMatch(/\.org-section \.org-section \{\s*padding-left: var\(--org-indent\);/u);
    expect(css).toMatch(/data-level='1'\] \{\s*margin-top: var\(--org-space-h1\);/u);
    expect(css).toMatch(/data-level='2'\] \{\s*margin-top: var\(--org-space-h2\);/u);
    expect(css).toMatch(/\.org-stars \{[^}]*right: 100%;[^}]*color: var\(--org-star\);/su);
    const tokens = readFileSync(join(root, 'styles', 'tokens.css'), 'utf8');
    for (const t of ['org-h1-size', 'org-h2-size', 'org-h3-size', 'org-indent']) {
      expect(tokens).toContain(`--${t}:`);
    }
    for (const t of ['org-space-h1', 'org-space-h2', 'org-space-h3']) {
      expect(tokens).toContain(`--${t}:`);
    }
    // The pocket themes give the stars the orange Today's rows used (2026-12-21), so Today and notes match.
    expect(tokens.match(/--org-star: #[0-9A-F]{6};/gu)).toHaveLength(3);
    expect(tokens).not.toContain('--today-');
  });
});

describe('planning timestamps (CI-1)', () => {
  it('a timestamp wraps as one block instead of pushing a phone note sideways', () => {
    renderText('* DONE Ship\nCLOSED: [2026-12-01 Tue 16:05]\n');
    const time = within(screen.getByTestId('body')).getByText('[2026-12-01 Tue 16:05]');
    expect(time.tagName).toBe('TIME');
    expect(time).toHaveProperty('dataset.org', 'timestamp');
    // Moves to the next line whole when it fits, wraps inside only when wider than the line.
    expect(time.classList.contains('inline-block')).toBe(true);
    expect(time.classList.contains('max-w-full')).toBe(true);
    expect(time.classList.contains('whitespace-nowrap')).toBe(false);
  });
});
