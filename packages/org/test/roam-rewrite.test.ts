// Task 8.4: rewriting the tapped `roam:` link as an id link (read-view "Missing roam link").
import { describe, expect, it } from 'vitest';
import { locateRoamLink, parseOrgDocument, rewriteRoamLink, roamLinkSites } from '../src/index';

const NEW = 'new-node-id';
const TEXT = [
  ':PROPERTIES:',
  ':ID:       src',
  ':END:',
  '#+title: Source',
  '',
  'See [[roam:Leaf Mould][leaf mould]] and [[roam:Worm Bin]].',
  '',
  '* Heading with [[roam:Worm Bin]]',
  '- item [[roam:Worm Bin]] and =[[roam:Worm Bin]]= verbatim',
  '',
  '#+begin_src text',
  '[[roam:Worm Bin]]',
  '#+end_src',
  '| [[roam:Leaf Mould][  spaced  ]] |',
  '',
].join('\n');

const raws = (text: string) => roamLinkSites(parseOrgDocument(text)).map((s) => s.link.raw);

describe('roam link sites', () => {
  it('lists every rendered roam link in render order (not those in blocks shown as code)', () => {
    expect(raws(TEXT)).toEqual([
      '[[roam:Leaf Mould][leaf mould]]',
      '[[roam:Worm Bin]]',
      '[[roam:Worm Bin]]',
      '[[roam:Worm Bin]]',
      '[[roam:Leaf Mould][  spaced  ]]',
    ]);
  });
});

describe('spec: Create from a missing link (rewrite of the tapped link)', () => {
  it('keeps the description: [[id:<new>][<desc>]]', () => {
    const out = rewriteRoamLink(TEXT, 0, '[[roam:Leaf Mould][leaf mould]]', NEW);
    expect(out).toBe(TEXT.replace('[[roam:Leaf Mould][leaf mould]]', `[[id:${NEW}][leaf mould]]`));
  });

  it('a link without description gets its roam path as description (org-roam-link-replace-at-point)', () => {
    const out = rewriteRoamLink(TEXT, 1, '[[roam:Worm Bin]]', NEW);
    expect(out).toBe(TEXT.replace('[[roam:Worm Bin]]', `[[id:${NEW}][Worm Bin]]`));
  });

  it('the same roam link twice: only the tapped one changes', () => {
    const out = rewriteRoamLink(TEXT, 2, '[[roam:Worm Bin]]', NEW) as string;
    const lines = out.split('\n');
    expect(lines[5]).toBe('See [[roam:Leaf Mould][leaf mould]] and [[roam:Worm Bin]].');
    expect(lines[7]).toBe(`* Heading with [[id:${NEW}][Worm Bin]]`);
    expect(lines[8]).toBe('- item [[roam:Worm Bin]] and =[[roam:Worm Bin]]= verbatim');
    expect(lines[11]).toBe('[[roam:Worm Bin]]');
    expect(out.length).toBe(
      TEXT.length - '[[roam:Worm Bin]]'.length + `[[id:${NEW}][Worm Bin]]`.length,
    );
  });

  it('description trimmed as org-link-make-string trims it', () => {
    const out = rewriteRoamLink(TEXT, 4, '[[roam:Leaf Mould][  spaced  ]]', NEW);
    expect(out).toContain(`| [[id:${NEW}][spaced]] |`);
  });

  it('refuses a link it cannot tell apart, or a site that is not the link sent', () => {
    // Line 8 holds the link once as a link and once in verbatim text.
    expect(locateRoamLink(TEXT, 3, '[[roam:Worm Bin]]')).toBeNull();
    expect(rewriteRoamLink(TEXT, 0, '[[roam:Worm Bin]]', NEW)).toBeNull();
    expect(rewriteRoamLink(TEXT, 9, '[[roam:Worm Bin]]', NEW)).toBeNull();
  });

  it('CRLF text: offsets follow the original line breaks; other bytes unchanged', () => {
    const crlf = TEXT.replace(/\n/gu, '\r\n');
    const out = rewriteRoamLink(crlf, 2, '[[roam:Worm Bin]]', NEW);
    expect(out).toBe(
      crlf.replace('* Heading with [[roam:Worm Bin]]', `* Heading with [[id:${NEW}][Worm Bin]]`),
    );
  });
});

describe('a roam link whose description spans a line break (review D)', () => {
  const HEAD = ':PROPERTIES:\n:ID:       src\n:END:\n#+title: Source\n\n';
  const site = (text: string) => {
    const sites = roamLinkSites(parseOrgDocument(text));
    expect(sites).toHaveLength(1);
    return sites[0]!.link.raw;
  };

  it('LF paragraph: located, and the description keeps its line break (as Emacs replaces it)', () => {
    const text = `${HEAD}Read about [[roam:Worm Bin][the worm\nbin]] today.\n`;
    const out = rewriteRoamLink(text, 0, site(text), NEW);
    expect(out).toBe(`${HEAD}Read about [[id:${NEW}][the worm\nbin]] today.\n`);
  });

  it('CRLF paragraph: located, and the CRLF inside the description is kept byte for byte', () => {
    const text = `${HEAD}Read about [[roam:Worm Bin][the worm\nbin]] today.\n`.replace(
      /\n/gu,
      '\r\n',
    );
    const out = rewriteRoamLink(text, 0, site(text), NEW);
    expect(out).toBe(
      `${HEAD}Read about [[id:${NEW}][the worm\nbin]] today.\n`.replace(/\n/gu, '\r\n'),
    );
  });

  it('list item continuation: located through the indentation, which stays in the description', () => {
    const text = `${HEAD}- see [[roam:Worm Bin][the worm\n  bin]] here\n- next\n`;
    const out = rewriteRoamLink(text, 0, site(text), NEW);
    expect(out).toBe(`${HEAD}- see [[id:${NEW}][the worm\n  bin]] here\n- next\n`);
  });

  it('CRLF list item continuation', () => {
    const lf = `${HEAD}- see [[roam:Worm Bin][the worm\n  bin]] here\n- next\n`;
    const text = lf.replace(/\n/gu, '\r\n');
    const out = rewriteRoamLink(text, 0, site(text), NEW);
    expect(out).toBe(
      `${HEAD}- see [[id:${NEW}][the worm\n  bin]] here\n- next\n`.replace(/\n/gu, '\r\n'),
    );
  });
});
