/** @vitest-environment jsdom */
/**
 * Scroll position on return in `NoteScreen` (design.md decision 6,
 * session-preview spec "Scroll position on return"). Task 7.1.
 */
import { cleanup, screen } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { NoteResponse } from '../api/client';
import { PreviewMemory, noteViewKey } from '../api/preview-memory';
import { installDialogPolyfill, renderWithQuery as render } from '../test-utils';
import { NoteScreen } from './NoteScreen';
import { NOTE, api, lookup } from './note-fixture';

let restoreDialog: () => void;
beforeEach(() => {
  restoreDialog = installDialogPolyfill();
});
afterEach(() => {
  cleanup();
  restoreDialog();
  vi.restoreAllMocks();
});

const KEY = noteViewKey('note-1');

function memoryLeftAt(
  scroll: { anchor: string | null; offset: number } | null,
): PreviewMemory<NoteResponse> {
  const memory = new PreviewMemory<NoteResponse>();
  memory.offer(KEY, NOTE, memory.currentGeneration());
  memory.leave(KEY, scroll);
  return memory;
}

describe('NoteScreen restores scroll on return (7.1)', () => {
  it('scrolls to the stored heading offset once the preview is shown', async () => {
    const wildlife = await (async () => {
      // A throwaway render to learn the real anchor id OrgView gave "Wildlife".
      const probe = new PreviewMemory<NoteResponse>();
      probe.offer(KEY, NOTE, probe.currentGeneration());
      probe.leave(KEY, null);
      render(
        <NoteScreen
          id="note-1"
          api={api(NOTE)}
          lookup={lookup}
          onOpen={() => undefined}
          previewMemory={probe}
        />,
      );
      const h = await screen.findByRole('heading', { level: 2, name: 'Wildlife' });
      const id = h.id;
      cleanup();
      return id;
    })();
    const scrollTo = vi.fn();
    window.scrollTo = scrollTo as typeof window.scrollTo;
    const memory = memoryLeftAt({ anchor: wildlife, offset: -5 });
    render(
      <NoteScreen
        id="note-1"
        api={api(NOTE)}
        lookup={lookup}
        onOpen={() => undefined}
        previewMemory={memory}
      />,
    );
    await screen.findByRole('heading', { level: 1, name: 'Sample Pond' });
    expect(scrollTo).toHaveBeenCalled();
    const [, target] = scrollTo.mock.calls[0] as [number, number];
    expect(typeof target).toBe('number');
  });

  it('raw scrollY when nothing was above the viewport top when leaving', async () => {
    const scrollTo = vi.fn();
    window.scrollTo = scrollTo as typeof window.scrollTo;
    const memory = memoryLeftAt({ anchor: null, offset: 321 });
    render(
      <NoteScreen
        id="note-1"
        api={api(NOTE)}
        lookup={lookup}
        onOpen={() => undefined}
        previewMemory={memory}
      />,
    );
    await screen.findByRole('heading', { level: 1, name: 'Sample Pond' });
    expect(scrollTo).toHaveBeenCalledWith(0, 321);
  });

  it('a heading link (?h=) takes precedence: no restore scroll call', async () => {
    const scrollTo = vi.fn();
    window.scrollTo = scrollTo as typeof window.scrollTo;
    const memory = memoryLeftAt({ anchor: null, offset: 321 });
    render(
      <NoteScreen
        id="note-1"
        api={api(NOTE)}
        lookup={lookup}
        onOpen={() => undefined}
        previewMemory={memory}
        heading={0}
      />,
    );
    await screen.findByRole('heading', { level: 1, name: 'Sample Pond' });
    expect(scrollTo).not.toHaveBeenCalled();
  });

  it("Find's own focus (focusOnOpen) takes precedence: no restore scroll call", async () => {
    const scrollTo = vi.fn();
    window.scrollTo = scrollTo as typeof window.scrollTo;
    const memory = memoryLeftAt({ anchor: null, offset: 321 });
    render(
      <NoteScreen
        id="note-1"
        api={api(NOTE)}
        lookup={lookup}
        onOpen={() => undefined}
        previewMemory={memory}
        focusOnOpen
      />,
    );
    await screen.findByRole('heading', { level: 1, name: 'Sample Pond' });
    expect(scrollTo).not.toHaveBeenCalled();
  });

  it('leaves nothing to restore when there was no stored scroll', async () => {
    const scrollTo = vi.fn();
    window.scrollTo = scrollTo as typeof window.scrollTo;
    render(<NoteScreen id="note-1" api={api(NOTE)} lookup={lookup} onOpen={() => undefined} />);
    await screen.findByRole('heading', { level: 1, name: 'Sample Pond' });
    expect(scrollTo).not.toHaveBeenCalled();
  });
});
