/** @vitest-environment jsdom */
import { cleanup, fireEvent, render } from '@testing-library/react';
import { afterEach, expect, it } from 'vitest';
import { ScrollRow } from './ScrollRow';

afterEach(cleanup);

it('marks the sides that have more to scroll to, with a pixel of slack', () => {
  const { container } = render(<ScrollRow>actions</ScrollRow>);
  const row = container.firstElementChild as HTMLElement;
  Object.defineProperty(row, 'scrollWidth', { configurable: true, value: 440 });
  Object.defineProperty(row, 'clientWidth', { configurable: true, value: 300 });
  const at = (left: number) => {
    row.scrollLeft = left;
    fireEvent.scroll(row);
    return [row.hasAttribute('data-more-left'), row.hasAttribute('data-more-right')];
  };
  expect(at(0)).toEqual([false, true]);
  expect(at(1)).toEqual([false, true]);
  expect(at(70)).toEqual([true, true]);
  expect(at(139)).toEqual([true, false]);
  expect(at(140)).toEqual([true, false]);
});
