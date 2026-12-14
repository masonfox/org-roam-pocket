/** @vitest-environment jsdom */
import { act, cleanup, render, screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { useState, type ReactNode } from 'react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { BacklinkRow } from './BacklinkRow';
import { Button } from './Button';
import { Chip, TagChip } from './Chip';
import { EmptyState } from './EmptyState';
import { ListRow, RowList } from './ListRow';
import { ReadEditToggle, type NoteMode } from './ReadEditToggle';
import { SearchField } from './SearchField';
import { Sheet } from './Sheet';
import { TOAST_MS, Toast, ToastView } from './Toast';
import { TypeLabel } from './TypeLabel';

afterEach(() => {
  cleanup();
  vi.useRealTimers();
});

describe('Button', () => {
  it('is a 44px button that defaults to type=button and fires onClick', async () => {
    const onClick = vi.fn();
    render(<Button onClick={onClick}>Save</Button>);
    const b = screen.getByRole('button', { name: 'Save' });
    expect(b.getAttribute('type')).toBe('button');
    expect(b.className).toContain('min-h-11');
    await userEvent.click(b);
    expect(onClick).toHaveBeenCalledOnce();
  });

  it('primary uses the accent tokens; disabled does not fire', async () => {
    const onClick = vi.fn();
    render(
      <Button variant="primary" disabled onClick={onClick}>
        Done
      </Button>,
    );
    const b = screen.getByRole('button', { name: 'Done' });
    expect(b.className).toContain('bg-accent');
    expect(b.className).toContain('text-on-accent');
    await userEvent.click(b);
    expect(onClick).not.toHaveBeenCalled();
  });
});

describe('TypeLabel', () => {
  it('shows the type as uppercase muted label text (literature shows as Book)', () => {
    render(<TypeLabel type="literature" />);
    const el = screen.getByText('Book');
    expect(el.className).toContain('uppercase');
    expect(el.className).toContain('text-muted');
    expect(el.className).toContain('type-label');
  });
});

describe('ListRow', () => {
  it('renders title, type label and detail; selectable rows are buttons', async () => {
    const onSelect = vi.fn();
    render(
      <RowList label="Recent">
        <ListRow title="Sample note one" type="note" detail="permanent/x.org" onSelect={onSelect} />
        <ListRow title="Static row" />
      </RowList>,
    );
    expect(screen.getByRole('heading', { name: 'Recent' })).toBeTruthy();
    const row = screen.getByRole('button', { name: /Sample note one/ });
    expect(within(row).getByText('Note').className).toContain('text-muted');
    expect(within(row).getByText('permanent/x.org')).toBeTruthy();
    await userEvent.click(row);
    expect(onSelect).toHaveBeenCalledOnce();
    expect(screen.getAllByRole('listitem')).toHaveLength(2);
    expect(screen.getAllByRole('button')).toHaveLength(1);
  });
});

describe('Chip', () => {
  it('filter chips toggle with aria-pressed and show counts', async () => {
    function Harness() {
      const [on, setOn] = useState(false);
      return (
        <Chip selected={on} onToggle={() => setOn(!on)} count={4}>
          MOCs
        </Chip>
      );
    }
    render(<Harness />);
    const chip = screen.getByRole('button', { name: /MOCs/ });
    expect(chip.getAttribute('aria-pressed')).toBe('false');
    expect(chip.textContent).toBe('MOCs4');
    await userEvent.click(chip);
    expect(chip.getAttribute('aria-pressed')).toBe('true');
    expect(chip.className).toContain('min-h-11');
  });

  it('static and tag chips are not buttons', () => {
    render(
      <>
        <Chip>Plain</Chip>
        <TagChip tag="garden" />
      </>,
    );
    expect(screen.queryByRole('button')).toBeNull();
    expect(screen.getByText(':garden:').className).toContain('text-org-tag');
  });
});

describe('SearchField', () => {
  it('has a labelled searchbox and a clear button that empties and refocuses it', async () => {
    function Harness() {
      const [v, setV] = useState('');
      return <SearchField value={v} onChange={setV} label="Search notes" />;
    }
    const user = userEvent.setup();
    render(<Harness />);
    const box = screen.getByRole('searchbox', { name: 'Search notes' });
    expect(screen.queryByRole('button', { name: 'Clear search' })).toBeNull();
    await user.type(box, 'garden');
    expect((box as HTMLInputElement).value).toBe('garden');
    await user.click(screen.getByRole('button', { name: 'Clear search' }));
    expect((box as HTMLInputElement).value).toBe('');
    expect(document.activeElement).toBe(box);
  });
});

describe('BacklinkRow', () => {
  it('shows a journal snippet when there is one', async () => {
    const onSelect = vi.fn();
    render(
      <ul>
        <BacklinkRow
          title="December, 07 2026 (Mon)"
          type="journal"
          snippet="Sketched the next steps."
          onSelect={onSelect}
        />
        <BacklinkRow title="Weekend reading list" type="note" />
      </ul>,
    );
    const row = screen.getByRole('button', { name: /December, 07 2026/ });
    expect(within(row).getByText('Journal')).toBeTruthy();
    expect(within(row).getByText('Sketched the next steps.').className).toContain('text-muted');
    await userEvent.click(row);
    expect(onSelect).toHaveBeenCalledOnce();
    expect(screen.getByText('Weekend reading list')).toBeTruthy();
  });

  it('shares the row frame with ListRow: same classes, chevron only when selectable, disabled', () => {
    const { container } = render(
      <ul>
        <ListRow title="List static" />
        <BacklinkRow title="Backlink static" type="note" />
        <ListRow title="List button" onSelect={() => undefined} disabled />
        <BacklinkRow title="Backlink button" type="note" onSelect={() => undefined} disabled />
      </ul>,
    );
    const frames = [...container.querySelectorAll('li > *')];
    expect(frames.map((f) => f.tagName)).toEqual(['DIV', 'DIV', 'BUTTON', 'BUTTON']);
    expect(frames[0]!.className).toBe(frames[1]!.className);
    expect(frames[2]!.className).toBe(frames[3]!.className);
    expect(frames.map((f) => f.querySelectorAll('svg').length)).toEqual([0, 0, 1, 1]);
    for (const b of screen.getAllByRole('button'))
      expect((b as HTMLButtonElement).disabled).toBe(true);
  });
});

describe('EmptyState', () => {
  it('says why and offers the next action', () => {
    render(
      <EmptyState
        message="This map has no notes yet."
        action={<Button>Add a note to this map</Button>}
      />,
    );
    expect(screen.getByText('This map has no notes yet.')).toBeTruthy();
    expect(screen.getByRole('button', { name: 'Add a note to this map' })).toBeTruthy();
  });
});

describe('ReadEditToggle', () => {
  it('switches between Read and Edit', async () => {
    function Harness() {
      const [mode, setMode] = useState<NoteMode>('read');
      return (
        <>
          <ReadEditToggle mode={mode} onChange={setMode} />
          <output>{mode}</output>
        </>
      );
    }
    render(<Harness />);
    expect(screen.getByRole('group', { name: 'Note mode' })).toBeTruthy();
    expect((screen.getByRole('radio', { name: 'Read' }) as HTMLInputElement).checked).toBe(true);
    await userEvent.click(screen.getByRole('radio', { name: 'Edit' }));
    expect(screen.getByRole('status').textContent).toBe('edit');
  });
});

describe('Sheet', () => {
  // jsdom lays nothing out, so every element has no client rects. Give rendered
  // elements one box (anything under [hidden] stays unrendered) so the sheet's
  // "can this take focus" check behaves as in a browser.
  beforeEach(() => {
    vi.spyOn(HTMLElement.prototype, 'getClientRects').mockImplementation(function (
      this: HTMLElement,
    ) {
      return (this.closest('[hidden]')
        ? []
        : [new DOMRect(0, 0, 44, 44)]) as unknown as DOMRectList;
    });
  });
  afterEach(() => {
    vi.restoreAllMocks();
  });

  function Harness({
    onClose = () => undefined,
    extra,
  }: {
    onClose?: () => void;
    extra?: ReactNode;
  }) {
    const [open, setOpen] = useState(false);
    return (
      <>
        <button type="button" onClick={() => setOpen(true)}>
          Open
        </button>
        <Sheet
          open={open}
          onClose={() => {
            onClose();
            setOpen(false);
          }}
          title="Link to MOC"
        >
          <button type="button">First choice</button>
          {extra}
        </Sheet>
      </>
    );
  }

  it('opens as a labelled modal dialog and moves focus inside', async () => {
    const user = userEvent.setup();
    render(<Harness />);
    expect(screen.queryByRole('dialog')).toBeNull();
    await user.click(screen.getByRole('button', { name: 'Open' }));
    const dialog = screen.getByRole('dialog', { name: 'Link to MOC' });
    expect(dialog.getAttribute('aria-modal')).toBe('true');
    expect(dialog.contains(document.activeElement)).toBe(true);
  });

  it('closes on Escape and returns focus to the opener', async () => {
    const user = userEvent.setup();
    const onClose = vi.fn();
    render(<Harness onClose={onClose} />);
    const opener = screen.getByRole('button', { name: 'Open' });
    await user.click(opener);
    await user.keyboard('{Escape}');
    expect(onClose).toHaveBeenCalledOnce();
    expect(screen.queryByRole('dialog')).toBeNull();
    expect(document.activeElement).toBe(opener);
  });

  it('closes from the backdrop and the close button', async () => {
    const user = userEvent.setup();
    const onClose = vi.fn();
    render(<Harness onClose={onClose} />);
    await user.click(screen.getByRole('button', { name: 'Open' }));
    await user.click(screen.getByTestId('sheet-backdrop'));
    await user.click(screen.getByRole('button', { name: 'Open' }));
    await user.click(screen.getByRole('button', { name: 'Close' }));
    expect(onClose).toHaveBeenCalledTimes(2);
  });

  it('keeps Tab inside the sheet', async () => {
    const user = userEvent.setup();
    render(<Harness />);
    await user.click(screen.getByRole('button', { name: 'Open' }));
    const dialog = screen.getByRole('dialog');
    for (let i = 0; i < 4; i++) {
      await user.tab();
      expect(dialog.contains(document.activeElement)).toBe(true);
    }
    await user.tab({ shift: true });
    expect(dialog.contains(document.activeElement)).toBe(true);
  });

  it('caps its height to the viewport and scrolls only the content', async () => {
    render(<Harness />);
    await userEvent.click(screen.getByRole('button', { name: 'Open' }));
    const dialog = screen.getByRole('dialog');
    expect(dialog.className).toContain('max-h-[calc(100dvh-env(safe-area-inset-top)-24px)]');
    const content = dialog.querySelector('[data-sheet-content]')!;
    expect(content.className).toContain('overflow-y-auto');
    expect(content.className).toContain('min-h-0');
    // The title and close button sit outside the scrolling area.
    expect(content.contains(within(dialog).getByRole('heading', { name: 'Link to MOC' }))).toBe(
      false,
    );
    expect(content.contains(within(dialog).getByRole('button', { name: 'Close' }))).toBe(false);
  });

  it('does not let Tab escape past controls that cannot take focus', async () => {
    const user = userEvent.setup();
    render(
      <Harness
        extra={
          <>
            <button type="button">Last choice</button>
            <textarea disabled aria-label="Disabled note" />
            <div hidden>
              <button type="button">Hidden choice</button>
            </div>
          </>
        }
      />,
    );
    await user.click(screen.getByRole('button', { name: 'Open' }));
    const dialog = screen.getByRole('dialog');
    const close = within(dialog).getByRole('button', { name: 'Close' });
    const last = within(dialog).getByRole('button', { name: 'Last choice' });
    expect(document.activeElement).toBe(close);
    last.focus();
    await user.tab();
    expect(document.activeElement).toBe(close);
    await user.tab({ shift: true });
    expect(document.activeElement).toBe(last);
  });

  it('follows the browser tab order: positive tabIndex first', async () => {
    const user = userEvent.setup();
    render(
      <Harness
        extra={
          <button type="button" tabIndex={1}>
            Priority
          </button>
        }
      />,
    );
    await user.click(screen.getByRole('button', { name: 'Open' }));
    const dialog = screen.getByRole('dialog');
    const priority = within(dialog).getByRole('button', { name: 'Priority' });
    const first = within(dialog).getByRole('button', { name: 'First choice' });
    // Order: Priority (tabIndex 1), Close, First choice.
    expect(document.activeElement).toBe(priority);
    first.focus();
    await user.tab();
    expect(document.activeElement).toBe(priority);
    await user.tab({ shift: true });
    expect(document.activeElement).toBe(first);
  });

  it('treats a radio group as one stop: its checked radio', async () => {
    const user = userEvent.setup();
    render(
      <Harness
        extra={
          <>
            <input type="radio" name="moc" aria-label="Checked MOC" defaultChecked />
            <input type="radio" name="moc" aria-label="Other MOC" />
          </>
        }
      />,
    );
    await user.click(screen.getByRole('button', { name: 'Open' }));
    const dialog = screen.getByRole('dialog');
    const close = within(dialog).getByRole('button', { name: 'Close' });
    const checked = within(dialog).getByRole('radio', { name: 'Checked MOC' });
    checked.focus();
    await user.tab();
    expect(document.activeElement).toBe(close);
    await user.tab({ shift: true });
    expect(document.activeElement).toBe(checked);
  });

  it('scopes radio groups by form: same-named checked radios in two forms are two stops', async () => {
    const user = userEvent.setup();
    render(
      <Harness
        extra={
          <>
            <form aria-label="Form A">
              <input type="radio" name="pick" aria-label="Pick A" defaultChecked />
            </form>
            <form aria-label="Form B">
              <input type="radio" name="pick" aria-label="Pick B" defaultChecked />
            </form>
          </>
        }
      />,
    );
    await user.click(screen.getByRole('button', { name: 'Open' }));
    const dialog = screen.getByRole('dialog');
    const close = within(dialog).getByRole('button', { name: 'Close' });
    const a = within(dialog).getByRole('radio', { name: 'Pick A' });
    const b = within(dialog).getByRole('radio', { name: 'Pick B' });
    a.focus();
    await user.tab();
    expect(document.activeElement).not.toBe(close);
    b.focus();
    await user.tab();
    expect(document.activeElement).toBe(close);
  });

  it('Shift+Tab wraps into an unchecked trailing group at its last radio', async () => {
    const user = userEvent.setup();
    render(
      <Harness
        extra={
          <>
            <input type="radio" name="moc" aria-label="First MOC" />
            <input type="radio" name="moc" aria-label="Last MOC" />
          </>
        }
      />,
    );
    await user.click(screen.getByRole('button', { name: 'Open' }));
    const dialog = screen.getByRole('dialog');
    const close = within(dialog).getByRole('button', { name: 'Close' });
    expect(document.activeElement).toBe(close);
    await user.tab({ shift: true });
    expect(document.activeElement).toBe(within(dialog).getByRole('radio', { name: 'Last MOC' }));
    // Forward, the group is entered at its first radio and Tab from it wraps.
    within(dialog).getByRole('radio', { name: 'First MOC' }).focus();
    await user.tab();
    expect(document.activeElement).toBe(close);
  });

  it('makes the background inert while open, and only while open', async () => {
    const user = userEvent.setup();
    const { container } = render(<Harness />);
    expect(container.hasAttribute('inert')).toBe(false);
    await user.click(screen.getByRole('button', { name: 'Open' }));
    expect(container.hasAttribute('inert')).toBe(true);
    const layer = screen.getByRole('dialog').parentElement!;
    expect(layer.parentElement).toBe(document.body);
    expect(layer.hasAttribute('inert')).toBe(false);
    await user.keyboard('{Escape}');
    expect(container.hasAttribute('inert')).toBe(false);
  });

  it('slides only when motion is allowed (motion-safe), so reduced motion shows no slide', async () => {
    render(<Harness />);
    await userEvent.click(screen.getByRole('button', { name: 'Open' }));
    const cls = screen.getByRole('dialog').className;
    expect(cls).toMatch(/motion-safe:animate-\[sheet-in/);
    expect(cls).not.toMatch(/(^|\s)animate-/);
  });
});

describe('Toast', () => {
  it('is dark in every theme: its own toast tokens, never the theme surface', () => {
    render(<ToastView message="Linked to Garden planning" />);
    const surface = screen.getByText('Linked to Garden planning').parentElement!;
    expect(surface.className).toContain('bg-toast-surface');
    expect(surface.className).toContain('text-toast-ink');
    expect(surface.className).not.toMatch(/bg-(surface|raised|sunken)\b/);
  });

  it('announces politely, sits above the tab bar, and dismisses after 4 seconds', () => {
    vi.useFakeTimers();
    const onDismiss = vi.fn();
    render(<Toast message="Linked" onDismiss={onDismiss} />);
    const region = screen.getByRole('status');
    expect(region.getAttribute('aria-live')).toBe('polite');
    expect(region.className).toContain('var(--tabbar-height)');
    expect(TOAST_MS).toBe(4000);
    act(() => vi.advanceTimersByTime(3999));
    expect(onDismiss).not.toHaveBeenCalled();
    act(() => vi.advanceTimersByTime(1));
    expect(onDismiss).toHaveBeenCalledOnce();
  });

  it('runs its action (Undo)', async () => {
    const onAction = vi.fn();
    render(
      <Toast message="Linked" action={{ label: 'Undo', onAction }} onDismiss={() => undefined} />,
    );
    await userEvent.click(screen.getByRole('button', { name: 'Undo' }));
    expect(onAction).toHaveBeenCalledOnce();
  });
});
