/** @vitest-environment jsdom */
import { parseOrgDocument } from '@org-roam-pocket/org';
import { cleanup, render, screen } from '@testing-library/react';
import { afterEach, describe, expect, it } from 'vitest';
import { OrgBlocks } from './OrgView';

/**
 * read-tel-links-and-picker-nits: the picker writes `[[tel:...]]`; the read
 * view shows it as a tappable link. Invented numbers (555-01xx is reserved
 * for fiction).
 */

afterEach(cleanup);

function renderText(text: string) {
  const doc = parseOrgDocument(text);
  return render(
    <div data-testid="body">
      <OrgBlocks blocks={doc.blocks} />
    </div>,
  );
}

describe('tel: links in the read view', () => {
  it('spec: Tel link: [[tel:+15555550100][Call the farm]] is a tappable link to tel:+15555550100', () => {
    renderText('See [[tel:+15555550100][Call the farm]] today.\n');
    const a = screen.getByRole('link', { name: 'Call the farm' });
    expect(a.getAttribute('href')).toBe('tel:+15555550100');
    expect(a.getAttribute('data-link')).toBe('external');
    // A phone number is not a page: no new tab.
    expect(a.getAttribute('target')).toBeNull();
  });

  it('a tel: link with no description shows its target as the link text', () => {
    renderText('[[tel:+15555550100]]\n');
    const a = screen.getByRole('link', { name: 'tel:+15555550100' });
    expect(a.getAttribute('href')).toBe('tel:+15555550100');
  });

  it('the scheme is read case-insensitively but only at the start of a fuzzy link', () => {
    renderText(
      '[[TEL:+15555550100][upper]] [[hotel:15555550100][hotel]] [[file:tel:15555550100][file]]\n',
    );
    expect(screen.getByRole('link', { name: 'upper' }).getAttribute('href')).toBe(
      'TEL:+15555550100',
    );
    // `tel:` inside another scheme or path is not a phone link.
    expect(screen.getAllByRole('link')).toHaveLength(1);
    const others = [...document.querySelectorAll('[data-link="other"]')].map((e) => e.textContent);
    expect(others).toEqual(['hotel', 'file']);
  });

  it('other links render as before: http opens in a new tab, mailto does not, other fuzzy text stays text', () => {
    renderText(
      'A [[https://example.invalid/x][web]] and [[mailto:pat@example.invalid][mail]] and [[telephone notes]] and [[tel:]] and [[telex:1][telex]].\n',
    );
    const web = screen.getByRole('link', { name: 'web' });
    expect(web.getAttribute('target')).toBe('_blank');
    expect(web.getAttribute('rel')).toBe('noopener noreferrer');
    const mail = screen.getByRole('link', { name: 'mail' });
    expect(mail.getAttribute('href')).toBe('mailto:pat@example.invalid');
    expect(mail.getAttribute('target')).toBeNull();
    // A fuzzy link that is not a phone number is not followed.
    expect(screen.getAllByRole('link')).toHaveLength(2);
    const others = [...document.querySelectorAll('[data-link="other"]')].map((e) => e.textContent);
    expect(others).toEqual(['telephone notes', 'tel:', 'telex']);
  });
});
