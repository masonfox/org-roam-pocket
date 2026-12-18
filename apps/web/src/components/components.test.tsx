/** @vitest-environment jsdom */
import { act, cleanup, fireEvent, render, screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { useState } from 'react';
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
import { installDialogPolyfill } from '../test-utils';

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
    const face = chip.querySelector(':scope > span');
    expect(face?.className).toContain('rounded-pill');
  });

  it('static and tag chips are not buttons', () => {
    render(
      <>
        <Chip>Plain</Chip>
        <TagChip tag="garden" />
      </>,
    );
    expect(screen.queryByRole('button')).toBeNull();
    // A static chip is a tag chip: the small tag radius, never the filter pill.
    const plain = screen.getByText('Plain');
    expect(plain.className).toContain('rounded-sm');
    expect(plain.className).not.toContain('rounded-pill');
    expect(screen.getByText('garden').className).toContain('text-org-tag');
  });

  it('C08: a tag chip is the bare word in the UI face at 12px, outlined with --border on no fill', () => {
    render(<TagChip tag="garden" />);
    const chip = screen.getByText('garden');
    // No org colons: Read and Today show the word; Edit keeps the raw `:a:b:`.
    expect(chip.textContent).toBe('garden');
    expect(chip.dataset.tagChip).toBeDefined();
    const cls = chip.className.split(/\s+/u);
    for (const c of [
      'font-ui',
      'fs-12',
      'font-normal',
      'border',
      'border-solid',
      'border-border',
      'bg-transparent',
      'rounded-sm',
      'text-org-tag',
    ]) {
      expect(cls, c).toContain(c);
    }
    // Not the old code-face chip on the sunken fill.
    for (const c of ['font-code', 'fs-13', 'bg-sunken', 'font-semibold']) {
      expect(cls, c).not.toContain(c);
    }
  });

  it('a tag chip may wrap one long word inside its column instead of overflowing it', () => {
    render(<TagChip tag="garden" />);
    const cls = screen.getByText('garden').className.split(/\s+/u);
    for (const c of ['max-w-full', 'wrap-anywhere']) expect(cls, c).toContain(c);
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

  it('shares the row frame with ListRow: same classes, no chevron (C22), disabled', () => {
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
    expect(frames.map((f) => f.querySelectorAll('svg').length)).toEqual([0, 0, 0, 0]);
    // Two columns (C22): the label column, then the title in the UI face.
    const body = frames[3]!.querySelector('[data-row-body]')!;
    expect(body.querySelector('[data-row-label] [data-type-label]')?.textContent).toBe('Note');
    expect(body.querySelector('[data-row-title]')!.className).toContain('type-ui');
    expect(body.querySelector('[data-row-title]')!.className).not.toContain('font-reading');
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
  // jsdom has no showModal()/close(): a minimal stand-in that toggles `open`.
  let restoreDialog: () => void;
  beforeEach(() => {
    restoreDialog = installDialogPolyfill();
  });
  afterEach(() => {
    // Unmount first: closing an open sheet calls close().
    cleanup();
    restoreDialog();
  });

  function Harness({ onClose = () => undefined }: { onClose?: () => void }) {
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
        </Sheet>
      </>
    );
  }

  it('opens as a labelled native modal dialog and moves focus inside', async () => {
    const user = userEvent.setup();
    render(<Harness />);
    expect(screen.queryByRole('dialog')).toBeNull();
    await user.click(screen.getByRole('button', { name: 'Open' }));
    const dialog = screen.getByRole('dialog', { name: 'Link to MOC' });
    expect(dialog.tagName).toBe('DIALOG');
    expect(dialog.hasAttribute('open')).toBe(true);
    expect(dialog.contains(document.activeElement)).toBe(true);
  });

  it('closes on Escape (the cancel event) and returns focus to the opener', async () => {
    const user = userEvent.setup();
    const onClose = vi.fn();
    render(<Harness onClose={onClose} />);
    const opener = screen.getByRole('button', { name: 'Open' });
    await user.click(opener);
    const cancel = new Event('cancel', { cancelable: true });
    act(() => {
      screen.getByRole('dialog').dispatchEvent(cancel);
    });
    // The native close is prevented: React state closes the sheet.
    expect(cancel.defaultPrevented).toBe(true);
    expect(onClose).toHaveBeenCalledOnce();
    expect(screen.queryByRole('dialog')).toBeNull();
    expect(document.activeElement).toBe(opener);
  });

  it('closes from the backdrop and the close button, not from a click inside', async () => {
    const user = userEvent.setup();
    const onClose = vi.fn();
    render(<Harness onClose={onClose} />);
    await user.click(screen.getByRole('button', { name: 'Open' }));
    await user.click(screen.getByRole('button', { name: 'First choice' }));
    expect(onClose).not.toHaveBeenCalled();
    // A click on the dialog element itself is a click on its ::backdrop.
    await user.click(screen.getByRole('dialog'));
    await user.click(screen.getByRole('button', { name: 'Open' }));
    await user.click(screen.getByRole('button', { name: 'Close' }));
    expect(onClose).toHaveBeenCalledTimes(2);
  });

  it('does not close when a press starts or ends on the panel', async () => {
    const user = userEvent.setup();
    const onClose = vi.fn();
    render(<Harness onClose={onClose} />);
    await user.click(screen.getByRole('button', { name: 'Open' }));
    const dialog = screen.getByRole('dialog');
    const heading = within(dialog).getByRole('heading', { name: 'Link to MOC' });
    // Pressed on the heading, released on the backdrop: the click targets the dialog.
    fireEvent.pointerDown(heading);
    fireEvent.pointerUp(dialog);
    fireEvent.click(dialog);
    expect(onClose).not.toHaveBeenCalled();
    // Pressed on the backdrop, released on the heading: the click targets the
    // dialog (their common ancestor) too.
    fireEvent.pointerDown(dialog);
    fireEvent.pointerUp(heading);
    fireEvent.click(dialog);
    expect(onClose).not.toHaveBeenCalled();
    expect(screen.getByRole('dialog')).toBeTruthy();
    // Pressed and released on the backdrop: closes.
    fireEvent.pointerDown(dialog);
    fireEvent.pointerUp(dialog);
    fireEvent.click(dialog);
    expect(onClose).toHaveBeenCalledOnce();
  });

  it('does not close when a touch from the backdrop ends on the panel (pointer capture)', async () => {
    const user = userEvent.setup();
    const onClose = vi.fn();
    render(<Harness onClose={onClose} />);
    await user.click(screen.getByRole('button', { name: 'Open' }));
    const dialog = screen.getByRole('dialog');
    const heading = within(dialog).getByRole('heading', { name: 'Link to MOC' });
    // With implicit capture every event targets the dialog; only the hit test
    // at pointerup knows the touch ended on the heading.
    const original = Object.getOwnPropertyDescriptor(document, 'elementFromPoint');
    let endedOn: Element = heading;
    Object.defineProperty(document, 'elementFromPoint', {
      configurable: true,
      value: () => endedOn,
    });
    try {
      fireEvent.pointerDown(dialog);
      fireEvent.pointerUp(dialog);
      fireEvent.click(dialog);
      expect(onClose).not.toHaveBeenCalled();
      endedOn = dialog;
      fireEvent.pointerDown(dialog);
      fireEvent.pointerUp(dialog);
      fireEvent.click(dialog);
      expect(onClose).toHaveBeenCalledOnce();
    } finally {
      if (original) Object.defineProperty(document, 'elementFromPoint', original);
      else delete (document as Partial<Document>).elementFromPoint;
    }
  });

  it('caps its height to the viewport and scrolls only the content', async () => {
    render(<Harness />);
    await userEvent.click(screen.getByRole('button', { name: 'Open' }));
    const dialog = screen.getByRole('dialog');
    // Less any on-screen keyboard height (--kb, set by the link picker).
    expect(dialog.className).toContain(
      'max-h-[calc(100dvh-env(safe-area-inset-top)-24px-var(--kb,0px))]',
    );
    expect(dialog.className).toContain('bottom-[var(--kb,0px)]');
    const content = dialog.querySelector('[data-sheet-content]')!;
    expect(content.className).toContain('overflow-y-auto');
    expect(content.className).toContain('min-h-0');
    // The title and close button sit outside the scrolling area.
    expect(content.contains(within(dialog).getByRole('heading', { name: 'Link to MOC' }))).toBe(
      false,
    );
    expect(content.contains(within(dialog).getByRole('button', { name: 'Close' }))).toBe(false);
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
