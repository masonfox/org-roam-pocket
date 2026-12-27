/** @vitest-environment jsdom */
/**
 * The one page at 1024px and above (app-shell spec, "Settings on wide screens",
 * "Wide section layouts"): its sections, the section nav and `target`.
 */
import { act, cleanup, fireEvent, screen, within } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { installMatchMedia, renderWithQuery } from '../../test-utils';
import { ThemeProvider } from '../../theme/ThemeProvider';
import { SettingsScreen, type SettingsScreenProps } from './SettingsScreen';
import { currentSection, type SectionBox } from './settings-sections';

const scrolled: { section: string | null; behavior: ScrollBehavior | undefined }[] = [];

beforeEach(() => {
  scrolled.length = 0;
  installMatchMedia(false);
  Element.prototype.scrollIntoView = function (
    this: Element,
    arg?: boolean | ScrollIntoViewOptions,
  ) {
    scrolled.push({
      section: this.getAttribute('data-settings-section'),
      behavior: typeof arg === 'object' ? arg.behavior : undefined,
    });
  };
});
afterEach(() => {
  cleanup();
  delete (Element.prototype as { scrollIntoView?: unknown }).scrollIntoView;
});

const DETAILS = {
  lastPullAt: '2026-12-20T08:00:00.000Z',
  lastPushAt: '2026-12-21T13:35:00.000Z',
  head: 'abcdef0123456789',
  remoteHead: '0123456789abcdef',
  unpushed: 0,
  lastError: null,
  writes: { enabled: true },
  blocked: null,
} as unknown as NonNullable<SettingsScreenProps['details']>;

const element = (props: Partial<SettingsScreenProps>) => (
  <ThemeProvider>
    <SettingsScreen status={{ kind: 'saved' }} details={DETAILS} {...props} />
  </ThemeProvider>
);
const show = (props: Partial<SettingsScreenProps> = {}) => renderWithQuery(element(props));

const section = (name: string) => screen.getByRole('region', { name });
const navLink = (name: string) =>
  within(screen.getByRole('navigation', { name: 'Settings sections' })).getByRole('link', { name });
const currentLink = () =>
  within(screen.getByRole('navigation', { name: 'Settings sections' }))
    .getAllByRole('link')
    .filter((a) => a.getAttribute('aria-current') === 'location')
    .map((a) => a.textContent);

const NAMES = ['Sync', 'Appearance', 'Sidebar', 'Keyboard shortcuts', 'Offline', 'About'];
const ADDRESSES = ['sync', 'appearance', 'sidebar', 'shortcuts', 'offline', 'about'];

describe('currentSection', () => {
  const boxes = (...tops: number[]): SectionBox[] =>
    (['sync', 'appearance', 'sidebar', 'offline', 'about'] as const).map((id, i) => ({
      id,
      top: tops[i]!,
    }));
  const at = { line: 90, atEnd: false, viewport: 800, chosen: null };

  it('is the first before any top reaches the line, else the last that has', () => {
    expect(currentSection(boxes(120, 400, 800, 900, 900), at)).toBe('sync');
    expect(currentSection(boxes(-300, 90, 500, 700, 700), at)).toBe('appearance');
    expect(currentSection(boxes(-300, 91, 500, 700, 700), at)).toBe('sync');
    expect(currentSection([], at)).toBe('sync');
  });

  it('is the last once the page cannot scroll further', () => {
    const end = { ...at, atEnd: true };
    expect(currentSection(boxes(-900, -500, 100, 300, 300), end)).toBe('about');
  });

  it('keeps the chosen section on its shared row, or in view at the foot', () => {
    const row = boxes(-900, -500, -100, 80, 80);
    expect(currentSection(row, at)).toBe('about');
    expect(currentSection(row, { ...at, chosen: 'offline' })).toBe('offline');
    const end = { ...at, atEnd: true };
    expect(currentSection(boxes(-900, -500, 100, 300, 300), { ...end, chosen: 'sidebar' })).toBe(
      'sidebar',
    );
    // Chosen but below the screen, or another row mid-page: the scroll position says.
    expect(currentSection(boxes(-900, -500, 850, 900, 950), { ...end, chosen: 'sidebar' })).toBe(
      'about',
    );
    expect(currentSection(row, { ...at, chosen: 'sidebar' })).toBe('about');
  });
});

describe('Settings one page (settings-reorg L3)', () => {
  it('holds every section in the nav order, with the nav before them', () => {
    show();
    expect(screen.getAllByRole('heading', { level: 2 }).map((h) => h.textContent)).toEqual(NAMES);
    const links = within(
      screen.getByRole('navigation', { name: 'Settings sections' }),
    ).getAllByRole('link');
    expect(links.map((a) => [a.textContent, a.getAttribute('href')])).toEqual(
      NAMES.map((n, i) => [n, `#/settings/${ADDRESSES[i]}`]),
    );
    expect(currentLink()).toEqual(['Sync']);
    // No section is focusable by Tab: focus order stays the visual order.
    for (const n of NAMES) expect(section(n).getAttribute('tabindex')).toBe('-1');
    expect(scrolled).toEqual([]);
    expect(document.activeElement).toBe(document.body);
  });

  it('the Sync header holds the status, last synced and Sync now; Appearance its control', () => {
    show({ onSyncNow: async () => null });
    const sync = within(section('Sync'));
    expect(sync.getByText('Saved')).toBeTruthy();
    expect(sync.getByText(/^Last synced (?!—)/u)).toBeTruthy();
    expect(sync.getByRole('button', { name: 'Sync now' })).toBeTruthy();
    // The status is the header's: no Status row repeats it.
    expect(sync.queryByText('Status')).toBeNull();
    expect(sync.getAllByRole('term').map((t) => t.textContent)).toEqual([
      'Last pull',
      'Last push',
      'Branch head',
      'Remote head',
      'Not pushed',
      'Queued',
      'Last error',
    ]);
    expect(within(section('Appearance')).getByRole('group', { name: 'Appearance' })).toBeTruthy();
    expect(within(section('Appearance')).getByRole('radiogroup', { name: 'Theme' })).toBeTruthy();
    expect(within(section('Sidebar')).getByRole('textbox', { name: 'Sidebar title' })).toBeTruthy();
    const keys = within(section('Keyboard shortcuts'));
    expect(keys.getAllByRole('group').map((g) => g.getAttribute('aria-label'))).toEqual([
      'Show or hide the sidebar',
      'Go to Today',
      'New note',
    ]);
    // The Sidebar section keeps only the title.
    expect(within(section('Sidebar')).queryByRole('checkbox')).toBeNull();
    expect(within(section('Offline')).getByText('Notes on this device')).toBeTruthy();
    expect(within(section('About')).getByText('Version')).toBeTruthy();
  });

  it('a last error is shown once when not synced, and writes disabled says why', () => {
    const message = 'The remote refused the push.';
    show({
      status: { kind: 'not-synced' },
      details: {
        ...DETAILS,
        lastError: { cause: 'rejected', message, at: '2026-12-21T13:35:00.000Z' },
        writes: { enabled: false, reason: 'no-key', message: 'Writes disabled: no key.' },
      },
    });
    expect(screen.getAllByText(message)).toHaveLength(1);
    expect(screen.getByRole('note').textContent).toBe('Writes disabled: no key.');
  });

  it('not synced with no last error says the changes are kept', () => {
    show({ status: { kind: 'not-synced' } });
    expect(screen.getByText('Changes are kept but not pushed.')).toBeTruthy();
  });

  it('choosing a section scrolls to it smoothly, focuses it and marks it', () => {
    show();
    for (const name of NAMES) {
      expect(fireEvent.click(navLink(name))).toBe(false);
      expect(document.activeElement).toBe(section(name));
      expect(currentLink()).toEqual([name]);
      expect(scrolled.at(-1)).toEqual({
        section: ADDRESSES[NAMES.indexOf(name)],
        behavior: 'smooth',
      });
    }
  });

  it('does not animate under reduced motion', () => {
    window.matchMedia = ((query: string) => ({
      matches: query.includes('prefers-reduced-motion'),
      media: query,
      addEventListener: () => undefined,
      removeEventListener: () => undefined,
    })) as unknown as typeof window.matchMedia;
    show();
    fireEvent.click(navLink('Sidebar'));
    expect(scrolled).toEqual([{ section: 'sidebar', behavior: 'auto' }]);
  });

  it('leaves a modified click to the browser', () => {
    show();
    expect(fireEvent.click(navLink('Sidebar'), { metaKey: true })).toBe(true);
    expect(scrolled).toEqual([]);
  });

  it('goes to the section the address names, without animation', () => {
    show({ target: 'about' });
    expect(document.activeElement).toBe(section('About'));
    expect(currentLink()).toEqual(['About']);
    expect(scrolled).toEqual([{ section: 'about', behavior: 'auto' }]);
  });

  it('goes there again when the details arrive, while the focus is still on it', () => {
    const view = show({ target: 'sidebar', details: null });
    expect(scrolled).toHaveLength(1);
    act(() => view.rerender(element({ target: 'sidebar' })));
    expect(scrolled.map((s) => s.section)).toEqual(['sidebar', 'sidebar']);
    // Nothing more once nothing above it changes.
    act(() => view.rerender(element({ target: 'sidebar', syncing: true })));
    expect(scrolled).toHaveLength(2);
  });

  it.each([
    ['after the user scrolls', () => fireEvent.wheel(window)],
    ['after a scroll key', () => fireEvent.keyDown(window, { key: 'PageDown' })],
    ['once the focus has moved', () => screen.getByRole('textbox').focus()],
  ])('does not pull the page back %s', (_, leave) => {
    const view = show({ target: 'sidebar', details: null });
    act(() => void leave());
    act(() => view.rerender(element({ target: 'sidebar' })));
    expect(scrolled).toHaveLength(1);
  });
});
