/** @vitest-environment jsdom */
import { cleanup, render, screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, describe, expect, it } from 'vitest';
import type { SampleNote } from '../../sample/sample-notes';
import { FindScreen } from './FindScreen';

afterEach(cleanup);

const NOTES: SampleNote[] = [
  { key: 'n', title: 'Garden note', type: 'note' },
  { key: 'm', title: 'Garden planning (MOC)', type: 'moc' },
  { key: 'p', title: 'Pat Example', type: 'person' },
  { key: 'b', title: 'A garden book', type: 'literature' },
];

function titles(): string[] {
  const list = screen.queryByRole('list');
  if (!list) return [];
  return within(list)
    .getAllByRole('listitem')
    .map((li) => li.textContent ?? '');
}

describe('Find type chips', () => {
  it('filter the rows by type, together with the title query', async () => {
    const user = userEvent.setup();
    render(<FindScreen recent={NOTES} />);
    expect(titles()).toHaveLength(4);
    await user.click(screen.getByRole('button', { name: 'MOCs' }));
    expect(screen.getByRole('button', { name: 'MOCs' }).getAttribute('aria-pressed')).toBe('true');
    expect(titles()).toEqual([expect.stringContaining('Garden planning (MOC)')]);
    await user.click(screen.getByRole('button', { name: 'Books' }));
    expect(titles()).toEqual([expect.stringContaining('A garden book')]);
    await user.click(screen.getByRole('button', { name: 'All' }));
    await user.type(screen.getByRole('searchbox'), 'garden');
    expect(titles()).toHaveLength(3);
    await user.click(screen.getByRole('button', { name: 'Notes' }));
    expect(titles()).toEqual([expect.stringContaining('Garden note')]);
  });

  it('show the empty state when nothing matches', async () => {
    const user = userEvent.setup();
    render(<FindScreen recent={NOTES} />);
    await user.click(screen.getByRole('button', { name: 'Journal' }));
    expect(titles()).toEqual([]);
    expect(screen.getByText('No Journal in recent notes.')).toBeTruthy();
    await user.click(screen.getByRole('button', { name: 'People' }));
    await user.type(screen.getByRole('searchbox'), 'garden');
    expect(screen.getByText('No People titles match "garden".')).toBeTruthy();
  });
});
