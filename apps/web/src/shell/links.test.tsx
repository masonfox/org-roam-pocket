/** @vitest-environment jsdom */
import { cleanup, fireEvent, render, screen, within } from '@testing-library/react';
import type { ReactElement } from 'react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { isPlainClick } from './links';
import { Sidebar } from './Sidebar';
import { TabBar } from './TabBar';

afterEach(cleanup);

const PLAIN = { button: 0, metaKey: false, ctrlKey: false, shiftKey: false, altKey: false };

describe('isPlainClick', () => {
  it('is true only for an unmodified primary click', () => {
    expect(isPlainClick(PLAIN)).toBe(true);
    for (const change of [
      { metaKey: true },
      { ctrlKey: true },
      { shiftKey: true },
      { altKey: true },
      { button: 1 },
    ]) {
      expect(isPlainClick({ ...PLAIN, ...change }), JSON.stringify(change)).toBe(false);
    }
  });
});

describe.each<[string, string, (onNavigate: () => void) => ReactElement]>([
  ['tab bar', 'Find', (onNavigate: () => void) => <TabBar route="today" onNavigate={onNavigate} />],
  [
    'sidebar',
    'Tasks',
    (onNavigate: () => void) => (
      <Sidebar route="today" onNavigate={onNavigate} recent={[]} status={{ kind: 'saved' }} />
    ),
  ],
])('%s links', (_name, area, renderNav) => {
  it('navigate in place on a plain click', () => {
    const onNavigate = vi.fn();
    render(renderNav(onNavigate));
    const link = within(screen.getByRole('navigation')).getByRole('link', { name: area });
    // fireEvent returns false when the default was prevented.
    expect(fireEvent.click(link)).toBe(false);
    expect(onNavigate).toHaveBeenCalledWith(area.toLowerCase());
  });

  it.each([{ ctrlKey: true }, { metaKey: true }, { shiftKey: true }, { altKey: true }])(
    'leave %o clicks to the browser',
    (modifier) => {
      const onNavigate = vi.fn();
      render(renderNav(onNavigate));
      const link = within(screen.getByRole('navigation')).getByRole('link', { name: area });
      expect(fireEvent.click(link, modifier)).toBe(true);
      expect(onNavigate).not.toHaveBeenCalled();
    },
  );
});
