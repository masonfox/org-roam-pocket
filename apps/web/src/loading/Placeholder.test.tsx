/** @vitest-environment jsdom */
import { cleanup, render, screen } from '@testing-library/react';
import { afterEach, describe, expect, it } from 'vitest';
import { Placeholder, WaitRegion, WaitStatus, type PlaceholderVariant } from './Placeholder';

afterEach(() => {
  cleanup();
});

const VARIANTS: PlaceholderVariant[] = ['note', 'day', 'tasks', 'results', 'rows'];

describe('Placeholder', () => {
  for (const variant of VARIANTS) {
    it(`${variant}: hidden from assistive technology, no animation, themed`, () => {
      const { container } = render(<Placeholder variant={variant} />);
      const root = container.querySelector(`[data-placeholder="${variant}"]`);
      expect(root).not.toBeNull();
      expect(root?.getAttribute('aria-hidden')).toBe('true');
      // No animation or motion class anywhere in the placeholder's tree.
      const all = [root, ...Array.from(root?.querySelectorAll('*') ?? [])];
      for (const el of all) {
        const cls = (el as HTMLElement).className;
        expect(cls).not.toMatch(/animate|pulse|spin|transition/u);
      }
      // Themed only (bg-sunken / border-border), no new colour literal.
      const blocks = root?.querySelectorAll('[class*="bg-sunken"]') ?? [];
      expect(blocks.length).toBeGreaterThan(0);
      for (const el of blocks) {
        expect((el as HTMLElement).className).toContain('border-border');
      }
    });
  }
});

describe('WaitRegion', () => {
  it('carries aria-busy from its prop', () => {
    const { rerender } = render(
      <WaitRegion busy={true}>
        <p>content</p>
      </WaitRegion>,
    );
    expect(screen.getByText('content').parentElement?.getAttribute('aria-busy')).toBe('true');
    rerender(
      <WaitRegion busy={false}>
        <p>content</p>
      </WaitRegion>,
    );
    expect(screen.getByText('content').parentElement?.getAttribute('aria-busy')).toBe('false');
  });
});

describe('WaitStatus', () => {
  it('is always mounted, and filled only when shown', () => {
    const { rerender } = render(<WaitStatus show={false} text="Loading this note…" />);
    const status = screen.getByRole('status');
    expect(status).toBeTruthy();
    expect(status.textContent).toBe('');
    rerender(<WaitStatus show={true} text="Loading this note…" />);
    expect(screen.getByRole('status').textContent).toBe('Loading this note…');
  });
});
