/** @vitest-environment jsdom */
import { cleanup, render, screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { ReadEditToggle } from '../components/ReadEditToggle';
import { ShellChromeContext, type ShellChrome } from '../shell/chrome';
import { NoteHeader, type ParentInfo } from './NoteHeader';

afterEach(cleanup);

function renderHeader(
  opts: {
    chrome?: Partial<ShellChrome>;
    parent?: ParentInfo | null;
    menu?: boolean;
    editing?: boolean;
  } = {},
) {
  const onBack = vi.fn();
  const chrome: ShellChrome = {
    status: { kind: 'saved' },
    back: { label: 'Find', onBack },
    ...opts.chrome,
  };
  render(
    <ShellChromeContext.Provider value={chrome}>
      <NoteHeader
        type="person"
        title="A person"
        aliases={[]}
        parent={opts.parent ?? null}
        created="[2026-11-08 Sun 18:40]"
        backlinkCount={2}
        fileTags={['garden']}
        editing={opts.editing ?? false}
        actions={
          <ReadEditToggle mode={opts.editing ? 'edit' : 'read'} onChange={() => undefined} />
        }
        {...(opts.menu === false
          ? {}
          : {
              menu: (
                <button type="button" aria-label="More actions">
                  …
                </button>
              ),
            })}
      />
    </ShellChromeContext.Provider>,
  );
  return { onBack };
}

describe('NoteHeader row (C25)', () => {
  it('is one row: the muted back link, the status, the toggle and the "…" menu, in that order', async () => {
    const { onBack } = renderHeader();
    const row = document.querySelector('[data-note-row]')!;
    const back = within(row as HTMLElement).getByRole('button', { name: 'Back to Find' });
    // "‹ Find" in muted UI text, not the accent.
    expect(back.textContent).toBe('Find');
    expect(back.querySelector('svg')).not.toBeNull();
    expect(back.className).toContain('type-ui');
    expect(back.className).toContain('text-muted');
    expect(back.className).not.toContain('text-accent');
    // Never narrower than a 44px target, however short the label.
    expect(back.className).toContain('min-w-11');
    const status = row.querySelector('[data-status="saved"]')!;
    const toggle = within(row as HTMLElement).getByRole('group', { name: 'Note mode' });
    const menu = within(row as HTMLElement).getByRole('button', { name: 'More actions' });
    const order = [back, status, toggle, menu];
    for (let i = 1; i < order.length; i++) {
      expect(
        order[i - 1]!.compareDocumentPosition(order[i]!) & Node.DOCUMENT_POSITION_FOLLOWING,
      ).toBeTruthy();
    }
    // The title and the type label come after the row, not in it.
    const h1 = screen.getByRole('heading', { level: 1, name: 'A person' });
    expect(row.contains(h1)).toBe(false);
    expect(row.textContent).not.toMatch(/person/i);
    await userEvent.click(back);
    expect(onBack).toHaveBeenCalledOnce();
  });

  it('the controls may shrink and wrap, right-aligned, so 200% text never pushes the row sideways', () => {
    renderHeader();
    const controls = document.querySelector('[data-note-controls]')!;
    for (const c of ['min-w-0', 'max-w-full', 'flex-wrap', 'justify-end']) {
      expect(controls.className.split(/\s+/)).toContain(c);
    }
  });

  it('the toggle is a compact pill: a 36px track, a raised thumb, 14px labels', () => {
    renderHeader();
    const group = screen.getByRole('group', { name: 'Note mode' });
    const track = group.querySelector('.rounded-pill.bg-sunken')!;
    expect(track).not.toBeNull();
    const read = screen.getByRole('radio', { name: 'Read' }).parentElement!;
    expect(read.className).toContain('bg-raised');
    expect(read.className).toContain('rounded-pill');
    expect(read.className).toContain('fs-14');
    expect(read.className).toContain('min-h-8');
    // Sized to its labels (no 176px minimum), so the row fits a phone.
    expect(group.parentElement!.className).not.toContain('min-w-44');
  });

  it('without the shell (no context) shows no back link and no status', () => {
    render(
      <NoteHeader
        type="note"
        title="Alone"
        aliases={[]}
        created={null}
        parent={null}
        backlinkCount={0}
        fileTags={[]}
      />,
    );
    expect(screen.queryByRole('button', { name: /^Back to/ })).toBeNull();
    expect(document.querySelector('[data-status]')).toBeNull();
  });
});

describe('NoteHeader eyebrow parent (C26)', () => {
  it("is a link in the eyebrow's own caps UI type, in the accent, not underlined", () => {
    renderHeader({ parent: { id: 'moc-1', title: 'A map (MOC)', resolved: true } });
    const link = screen.getByRole('link', { name: 'A map (MOC)' });
    expect(link.getAttribute('href')).toBe('#/note/moc-1');
    const eyebrow = link.closest('p')!;
    expect(eyebrow.className).toContain('type-label');
    expect(eyebrow.className).toContain('uppercase');
    // It inherits the eyebrow's face, size, tracking and case: no font of its own.
    expect(link.className).not.toMatch(/font-reading|fs-\d+|tracking-normal|normal-case/);
    expect(link.className).toContain('text-accent');
    expect(link.className).toContain('no-underline');
    expect(link.className).not.toMatch(/(^|\s)underline(\s|$)|decoration-1/);
    // Still a 44px target.
    expect(link.className).toContain('min-h-11');
    expect(link.className).toContain('min-w-11');
    // The wording stays `<Type> · in <parent>`.
    expect(eyebrow.textContent).toBe('Person · in A map (MOC)');
  });
});

describe('NoteHeader in Edit (C32)', () => {
  it('keeps the row and shows the title as a muted serif sub-header, without the read header', () => {
    renderHeader({ editing: true });
    const header = document.querySelector('[data-note-header]')!;
    expect(within(header as HTMLElement).getByRole('group', { name: 'Note mode' })).toBeTruthy();
    expect(
      within(header as HTMLElement).getByRole('button', { name: 'Back to Find' }),
    ).toBeTruthy();
    const title = screen.getByRole('heading', { level: 1, name: 'A person' });
    expect(title.hasAttribute('data-edit-title')).toBe(true);
    expect(title.className).toContain('font-reading');
    expect(title.className).toContain('text-muted');
    expect(title.className).not.toContain('type-display');
    expect(header.querySelector('[data-type-label]')).toBeNull();
    expect(header.querySelector('[data-note-meta]')).toBeNull();
    expect(screen.queryByRole('list', { name: 'Tags' })).toBeNull();
  });

  it('in Read, shows the type label, the display title, the meta line and the tags', () => {
    renderHeader();
    const header = document.querySelector('[data-note-header]')!;
    expect(header.querySelector('[data-type-label]')).not.toBeNull();
    expect(screen.getByRole('heading', { level: 1, name: 'A person' }).className).toContain(
      'type-display',
    );
    expect(header.querySelector('[data-note-meta]')).not.toBeNull();
    expect(screen.getByRole('list', { name: 'Tags' })).toBeTruthy();
  });
});
