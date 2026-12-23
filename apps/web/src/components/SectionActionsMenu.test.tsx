/** @vitest-environment jsdom */
/**
 * Multi Review a11y-4: on the phone bottom sheet, a disabled item must stay
 * focusable (keyboard/screen-reader reachable) and expose its reason via
 * `aria-describedby`, matching the desktop `OverflowMenu`'s own pattern
 * (`OverflowMenu.tsx`: "a disabled item stays focusable and is marked
 * aria-disabled") two lines away for the same `⋯` control.
 */
import { cleanup, fireEvent, render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { installDialogPolyfill } from '../test-utils';
import { SectionActionsMenu } from './SectionActionsMenu';

let restoreDialog: () => void;
beforeEach(() => {
  restoreDialog = installDialogPolyfill();
  // Force the phone bottom-sheet path (coarse pointer or sub-768px width).
  window.matchMedia = ((query: string) => ({
    matches: query.includes('coarse'),
    media: query,
    addEventListener: () => undefined,
    removeEventListener: () => undefined,
  })) as unknown as typeof window.matchMedia;
});
afterEach(() => {
  cleanup();
  restoreDialog();
});

const actions = [
  { kind: 'add' as const, label: 'Add under', onSelect: vi.fn() },
  {
    kind: 'up' as const,
    label: 'Move up',
    onSelect: vi.fn(),
    disabled: true,
    why: 'First at the top level',
  },
  { kind: 'down' as const, label: 'Move down', onSelect: vi.fn() },
];

describe('SectionActionsMenu phone sheet: a disabled item is reachable and announced', () => {
  it('uses aria-disabled (not the native disabled attribute), so it stays focusable', async () => {
    const user = userEvent.setup();
    render(<SectionActionsMenu name="Beds" subtopicCount={0} ownNote={false} actions={actions} />);
    await user.click(screen.getByRole('button', { name: 'More actions for “Beds”' }));
    const item = screen.getByRole('button', { name: 'Move up' }) as HTMLButtonElement;
    expect(item.disabled).toBe(false);
    expect(item.getAttribute('aria-disabled')).toBe('true');
    item.focus();
    expect(document.activeElement).toBe(item);
  });

  it("the item's accessible description equals its own why", async () => {
    const user = userEvent.setup();
    render(<SectionActionsMenu name="Beds" subtopicCount={0} ownNote={false} actions={actions} />);
    await user.click(screen.getByRole('button', { name: 'More actions for “Beds”' }));
    const item = screen.getByRole('button', { name: 'Move up' });
    const describedBy = item.getAttribute('aria-describedby');
    expect(describedBy).toBeTruthy();
    expect(document.getElementById(describedBy as string)?.textContent).toBe(
      'First at the top level',
    );
  });

  it('a click or Enter on a disabled item is a no-op', async () => {
    const user = userEvent.setup();
    const onSelect = vi.fn();
    render(
      <SectionActionsMenu
        name="Beds"
        subtopicCount={0}
        ownNote={false}
        actions={[
          { kind: 'up' as const, label: 'Move up', onSelect, disabled: true, why: 'First' },
        ]}
      />,
    );
    await user.click(screen.getByRole('button', { name: 'More actions for “Beds”' }));
    await user.click(screen.getByRole('button', { name: 'Move up' }));
    expect(onSelect).not.toHaveBeenCalled();
    // The sheet stays open: a disabled item's click did nothing at all.
    expect(screen.getByRole('button', { name: 'Move up' })).toBeTruthy();
  });
});

/** Forces the desktop `OverflowMenu` path: not coarse, at least 768px wide. */
function desktopMedia(): void {
  window.matchMedia = ((query: string) => ({
    matches: query.includes('coarse') ? false : query.includes('min-width'),
    media: query,
    addEventListener: () => undefined,
    removeEventListener: () => undefined,
  })) as unknown as typeof window.matchMedia;
}

/** Forces the phone `Sheet` path (coarse pointer or sub-768px width). */
function phoneMedia(): void {
  window.matchMedia = ((query: string) => ({
    matches: query.includes('coarse'),
    media: query,
    addEventListener: () => undefined,
    removeEventListener: () => undefined,
  })) as unknown as typeof window.matchMedia;
}

/**
 * 055cdb9: a heading's ⋯ freezes its `actions` the moment it opens, so a
 * background refetch landing while it sits open (NoteScreen's Read view
 * "follow the pulled HEAD", sync-and-conflict "Emacs edit appears") cannot
 * swap a choice's `onSelect` — and the `baseRev` closed over inside it — out
 * from under the user before they have chosen anything. Modelled here by
 * re-rendering with a fresh `actions` array (new closures, as the parent
 * would build after the refetch) while the menu/sheet is still open, before
 * either item is chosen: the item fired must be the one the menu opened
 * with ("stale", which downstream sends the old baseRev and conflicts,
 * committing nothing), never the fresh one swapped in afterwards (which
 * would silently save against bytes the user never saw).
 */
describe('055cdb9: the chosen item is the one open-time showed, not a mid-open refetch’s', () => {
  function actionsTagged(tag: 'stale' | 'fresh', seen: string[]) {
    return [
      { kind: 'down' as const, label: 'Move down', onSelect: () => seen.push(`${tag}:Move down`) },
      {
        kind: 'delete' as const,
        label: 'Delete',
        onSelect: () => seen.push(`${tag}:Delete`),
        destructive: true,
      },
    ];
  }

  describe.each([
    ['phone sheet', phoneMedia, (label: string) => screen.getByRole('button', { name: label })],
    [
      'desktop menu',
      desktopMedia,
      (label: string) => screen.getByRole('menuitem', { name: label }),
    ],
  ] as const)('%s', (_surface, setMedia, itemLocator) => {
    it.each(['Move down', 'Delete'] as const)(
      'choosing %s after a mid-open refetch fires the stale (open-time) action, commits nothing new',
      async (label) => {
        setMedia();
        const user = userEvent.setup();
        const seen: string[] = [];
        const { rerender } = render(
          <SectionActionsMenu
            name="Beds"
            subtopicCount={0}
            ownNote={false}
            actions={actionsTagged('stale', seen)}
          />,
        );
        await user.click(screen.getByRole('button', { name: 'More actions for “Beds”' }));
        // A background refetch lands while the menu/sheet is still open: the
        // parent re-renders with fresh closures, before any choice is made.
        rerender(
          <SectionActionsMenu
            name="Beds"
            subtopicCount={0}
            ownNote={false}
            actions={actionsTagged('fresh', seen)}
          />,
        );
        await user.click(itemLocator(label));
        expect(seen).toEqual([`stale:${label}`]);
      },
    );
  });
});

/**
 * delta-11: the whole-menu `disabled` prop unmounting the open sheet/menu
 * (the component's own early return) must not leave `open` true behind it —
 * else a later `disabled` clearing resumes an already-open control serving
 * the pre-interruption `actions` snapshot, with no tap reopening it.
 */
describe('delta-11: a disabled interruption while open resets, rather than freezing a stale resume', () => {
  it('phone sheet: disabled clearing does not pop the sheet back open on its own', async () => {
    phoneMedia();
    const user = userEvent.setup();
    const onSelect = vi.fn();
    const actions = [{ kind: 'delete' as const, label: 'Delete', onSelect, destructive: true }];
    const { rerender } = render(
      <SectionActionsMenu name="Beds" subtopicCount={0} ownNote={false} actions={actions} />,
    );
    await user.click(screen.getByRole('button', { name: 'More actions for “Beds”' }));
    expect(screen.getByRole('button', { name: 'Delete' })).toBeTruthy();
    // A connectivity blip disables the whole control while the sheet is open.
    rerender(
      <SectionActionsMenu
        name="Beds"
        subtopicCount={0}
        ownNote={false}
        actions={actions}
        disabled
      />,
    );
    expect(screen.queryByRole('button', { name: 'Delete' })).toBeNull();
    // The blip clears: must resume closed, not pop back open unprompted.
    rerender(
      <SectionActionsMenu name="Beds" subtopicCount={0} ownNote={false} actions={actions} />,
    );
    expect(screen.queryByRole('button', { name: 'Delete' })).toBeNull();
    expect(screen.getByRole('button', { name: 'More actions for “Beds”' })).toBeTruthy();
  });

  it('desktop menu: disabled clearing does not reopen the menu on its own', async () => {
    desktopMedia();
    const user = userEvent.setup();
    const onSelect = vi.fn();
    const actions = [{ kind: 'delete' as const, label: 'Delete', onSelect, destructive: true }];
    const { rerender } = render(
      <SectionActionsMenu name="Beds" subtopicCount={0} ownNote={false} actions={actions} />,
    );
    await user.click(screen.getByRole('button', { name: 'More actions for “Beds”' }));
    expect(screen.getByRole('menuitem', { name: 'Delete' })).toBeTruthy();
    rerender(
      <SectionActionsMenu
        name="Beds"
        subtopicCount={0}
        ownNote={false}
        actions={actions}
        disabled
      />,
    );
    expect(screen.queryByRole('menuitem', { name: 'Delete' })).toBeNull();
    rerender(
      <SectionActionsMenu name="Beds" subtopicCount={0} ownNote={false} actions={actions} />,
    );
    expect(screen.queryByRole('menuitem', { name: 'Delete' })).toBeNull();
    expect(screen.getByRole('button', { name: 'More actions for “Beds”' })).toBeTruthy();
  });
});

describe('the phone sheet matches the approved mockup (t_f63fc005)', () => {
  const full = [
    { kind: 'add' as const, label: 'Add under', onSelect: vi.fn() },
    { kind: 'up' as const, label: 'Move up', onSelect: vi.fn(), disabled: true, why: 'First' },
    { kind: 'down' as const, label: 'Move down', onSelect: vi.fn() },
    { kind: 'delete' as const, label: 'Delete', onSelect: vi.fn(), destructive: true },
  ];
  async function openSheet() {
    const user = userEvent.setup();
    render(<SectionActionsMenu name="Beds" subtopicCount={1} ownNote actions={full} />);
    await user.click(screen.getByRole('button', { name: 'More actions for “Beds”' }));
    return user;
  }

  it('splits the rows into three groups, each row with its icon', async () => {
    await openSheet();
    const groups = [...document.querySelectorAll('[data-action-group]')].map((g) =>
      [...g.querySelectorAll('button')].map((b) => [
        b.textContent,
        b.querySelector('[data-icon]')?.getAttribute('data-icon'),
      ]),
    );
    expect(groups).toEqual([
      [['Add under', 'addChild']],
      [
        ['Move up', 'up'],
        ['Move down', 'down'],
      ],
      [['Delete', 'trash']],
    ]);
  });

  it('puts the reason inside its row, and the subtitle under the title', async () => {
    await openSheet();
    expect(screen.getByRole('button', { name: 'Move up' }).closest('li')).toBe(
      screen.getByText('First').closest('li'),
    );
    const title = screen.getByRole('heading', { name: 'Beds' });
    expect(title.nextElementSibling?.textContent).toBe('1 subtopic · its own note');
    const describedBy = screen.getByRole('dialog').getAttribute('aria-describedby');
    expect(document.getElementById(describedBy as string)).toBe(title.nextElementSibling);
  });

  it('a heading with no subtopics and no note has no subtitle and no description', async () => {
    const user = userEvent.setup();
    render(<SectionActionsMenu name="Beds" subtopicCount={0} ownNote={false} actions={full} />);
    await user.click(screen.getByRole('button', { name: 'More actions for “Beds”' }));
    expect(screen.queryByText(/subtopic/)).toBeNull();
    expect(screen.getByRole('dialog').getAttribute('aria-describedby')).toBeNull();
  });

  it('Cancel closes the sheet without choosing anything; there is no corner close', async () => {
    const user = await openSheet();
    expect(screen.queryByRole('button', { name: 'Close' })).toBeNull();
    await user.click(screen.getByRole('button', { name: 'Cancel' }));
    expect(screen.queryByRole('dialog')).toBeNull();
    for (const a of full) expect(a.onSelect).not.toHaveBeenCalled();
  });

  it.each([
    ['a swipe down on the header closes it', 'touch', 0, 80, false],
    ['a short drag does not', 'touch', 0, 20, true],
    ['a sideways drag does not', 'touch', 120, 60, true],
    ['a mouse drag does not', 'mouse', 0, 80, true],
  ])('%s', async (_name, pointerType, dx, dy, stays) => {
    await openSheet();
    const zone = document.querySelector('[data-sheet-swipe]') as Element;
    // jsdom has no PointerEvent: a MouseEvent carrying the pointer type.
    const fire = (type: string, x: number, y: number) => {
      const e = new MouseEvent(type, { bubbles: true, clientX: x, clientY: y });
      Object.defineProperty(e, 'pointerType', { value: pointerType });
      fireEvent(zone, e);
    };
    fire('pointerdown', 10, 10);
    fire('pointerup', 10 + dx, 10 + dy);
    expect(screen.queryByRole('dialog') !== null).toBe(stays);
  });
});
