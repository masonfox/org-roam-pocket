/** @vitest-environment jsdom */
/**
 * Multi Review a11y-1 (danger Delete button), a11y-2 (mockup-accurate copy:
 * own-note sentence, a real `<ul>` of linking notes, the subtopics-deleted
 * sentence, and no self-contradiction with zero backlinks).
 */
import { cleanup, render, screen, within } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { installDialogPolyfill } from '../test-utils';
import { DeleteSubtreeConfirm, linksSentence, ownNoteSentence } from './DeleteSubtreeConfirm';

let restoreDialog: () => void;
beforeEach(() => {
  restoreDialog = installDialogPolyfill();
});
afterEach(() => {
  cleanup();
  restoreDialog();
});

const base = {
  name: 'Bins',
  ownNote: true,
  descendantNoteCount: 0,
  subtopics: 0,
  linking: [] as readonly { sourceId: string; sourceTitle: string }[],
  fetchFailed: false,
  busy: false,
  onCancel: vi.fn(),
  onConfirm: vi.fn(),
};

describe('a11y-1: the Delete button is the filled danger variant', () => {
  it('renders Delete with the danger styling, not the default secondary one', () => {
    render(<DeleteSubtreeConfirm {...base} linking={[]} />);
    const button = screen.getByRole('button', { name: 'Delete' });
    expect(button.className).toContain('bg-status-error');
    expect(button.className).not.toContain('text-ink');
  });
});

describe('a11y-2: copy matches the approved mockup, never self-contradicts', () => {
  it('zero backlinks: says no other notes link here, never "will stop working"', () => {
    render(<DeleteSubtreeConfirm {...base} linking={[]} />);
    const body = screen.getByText(/This heading is a note of its own\./);
    expect(body.textContent).toContain('No other notes link here.');
    expect(body.textContent).not.toMatch(/stop working/);
    expect(screen.queryByRole('list')).toBeNull();
  });

  it('one backlink: a real <ul>, singular wording, "will stop working"', () => {
    render(
      <DeleteSubtreeConfirm {...base} linking={[{ sourceId: 'a', sourceTitle: 'Garden plan' }]} />,
    );
    expect(screen.getByText(/1 note links to it, and that link will stop working:/)).toBeTruthy();
    const list = screen.getByRole('list');
    expect(within(list).getByText('Garden plan')).toBeTruthy();
  });

  it('several backlinks: plural wording, every title listed', () => {
    render(
      <DeleteSubtreeConfirm
        {...base}
        linking={[
          { sourceId: 'a', sourceTitle: 'Garden plan' },
          { sourceId: 'b', sourceTitle: 'Leaf mould' },
        ]}
      />,
    );
    expect(screen.getByText(/2 notes link to it, and those links will stop working:/)).toBeTruthy();
    const list = screen.getByRole('list');
    expect(within(list).getByText('Garden plan')).toBeTruthy();
    expect(within(list).getByText('Leaf mould')).toBeTruthy();
  });

  it('subtopics: the "will be deleted too" sentence only when there are any', () => {
    const { rerender } = render(<DeleteSubtreeConfirm {...base} linking={[]} subtopics={0} />);
    expect(screen.queryByText(/will be deleted too/)).toBeNull();
    rerender(<DeleteSubtreeConfirm {...base} linking={[]} subtopics={1} />);
    expect(screen.getByText('Its 1 subtopic will be deleted too.')).toBeTruthy();
    rerender(<DeleteSubtreeConfirm {...base} linking={[]} subtopics={3} />);
    expect(screen.getByText('Its 3 subtopics will be deleted too.')).toBeTruthy();
  });

  it('worded accurately when the :ID: is on a subheading, not the heading itself', () => {
    render(<DeleteSubtreeConfirm {...base} ownNote={false} descendantNoteCount={1} linking={[]} />);
    expect(screen.getByText(/One of its subtopics is a note of its own\./)).toBeTruthy();
    expect(screen.queryByText(/This heading is a note of its own/)).toBeNull();
  });

  it('several descendant notes, none on the heading itself: plural wording', () => {
    render(<DeleteSubtreeConfirm {...base} ownNote={false} descendantNoteCount={2} linking={[]} />);
    expect(screen.getByText(/2 of its subtopics are notes of their own\./)).toBeTruthy();
  });

  it('a failed backlinks fetch never claims there are no links', () => {
    render(<DeleteSubtreeConfirm {...base} linking={null} fetchFailed />);
    expect(screen.getByText('Could not check which notes link here.')).toBeTruthy();
    expect(screen.queryByText(/No other notes link here/)).toBeNull();
  });
});

describe('Delete waits for the backlinks', () => {
  const del = () => screen.getByRole('button', { name: 'Delete' }) as HTMLButtonElement;

  it('is disabled, with a status line, while the linking notes are still loading', () => {
    render(<DeleteSubtreeConfirm {...base} linking={null} />);
    expect(screen.getByRole('status').textContent).toBe('Checking which notes link here…');
    expect(del().disabled).toBe(true);
  });

  it('is enabled once the fetch has failed', () => {
    render(<DeleteSubtreeConfirm {...base} linking={null} fetchFailed />);
    expect(del().disabled).toBe(false);
  });
});

describe('ownNoteSentence / linksSentence (pure helpers)', () => {
  it('ownNoteSentence is null when neither the heading nor a descendant has an ID', () => {
    expect(ownNoteSentence(false, 0)).toBeNull();
  });

  it('linksSentence never contradicts "no other notes link here"', () => {
    expect(linksSentence([])).toBe('No other notes link here.');
    expect(linksSentence([{ sourceId: 'a', sourceTitle: 'A' }])).toMatch(/will stop working/);
  });
});

describe('the linking notes list', () => {
  it('shows list markers (Preflight resets them)', () => {
    render(
      <DeleteSubtreeConfirm
        name="Shed"
        ownNote
        descendantNoteCount={0}
        subtopics={0}
        linking={[{ sourceId: 'a', sourceTitle: 'Tool shed plan' }]}
        fetchFailed={false}
        busy={false}
        onCancel={vi.fn()}
        onConfirm={vi.fn()}
      />,
    );
    expect(screen.getByRole('list').className).toContain('list-disc');
  });
});
