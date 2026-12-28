/** @vitest-environment jsdom */
import { act, cleanup, render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { lazyWithRetry } from './lazyWithRetry';

afterEach(() => {
  cleanup();
});

function Loaded({ label }: { label: string }) {
  return <p>{label}</p>;
}

describe('lazyWithRetry', () => {
  it('shows the message on a rejected import, and Retry imports again', async () => {
    let attempt = 0;
    const loader = vi.fn(() => {
      attempt += 1;
      if (attempt === 1) return Promise.reject(new Error('network down'));
      return Promise.resolve({ default: Loaded });
    });
    const Comp = lazyWithRetry(loader, { message: 'Could not open the editor.' });
    render(<Comp label="Here" />);
    await waitFor(() => {
      expect(screen.getByText('Could not open the editor.')).toBeTruthy();
    });
    expect(loader).toHaveBeenCalledTimes(1);

    await userEvent.click(screen.getByRole('button', { name: 'Retry' }));
    await waitFor(() => {
      expect(screen.getByText('Here')).toBeTruthy();
    });
    expect(loader).toHaveBeenCalledTimes(2);
    expect(screen.queryByText('Could not open the editor.')).toBeNull();
  });

  it('calls onReady once the loaded component renders', async () => {
    const loader = vi.fn(() => Promise.resolve({ default: Loaded }));
    const onReady = vi.fn();
    const Comp = lazyWithRetry(loader, { onReady });
    render(<Comp label="Here" />);
    await waitFor(() => {
      expect(screen.getByText('Here')).toBeTruthy();
    });
    expect(onReady).toHaveBeenCalled();
  });

  it('clicking Retry never drops focus to <body> (loading-feedback)', async () => {
    let attempt = 0;
    let resolveSecond: (() => void) | undefined;
    const loader = vi.fn(() => {
      attempt += 1;
      if (attempt === 1) return Promise.reject(new Error('down'));
      if (attempt === 2) {
        return new Promise<{ default: typeof Loaded }>((resolve) => {
          resolveSecond = () => resolve({ default: Loaded });
        });
      }
      return Promise.reject(new Error('down again'));
    });
    const Comp = lazyWithRetry(loader, { message: 'Could not load.' });
    render(<Comp label="Here" />);
    await waitFor(() => {
      expect(screen.getByText('Could not load.')).toBeTruthy();
    });

    // Clicking Retry removes the focused button; focus must not fall to body
    // while the next attempt is loading.
    const retryButton = screen.getByRole('button', { name: 'Retry' });
    retryButton.focus();
    expect(document.activeElement).toBe(retryButton);
    await userEvent.click(retryButton);
    expect(document.activeElement).not.toBe(document.body);

    // Nor once the retried import actually succeeds.
    await act(async () => {
      resolveSecond?.();
      await Promise.resolve();
    });
    await waitFor(() => {
      expect(screen.getByText('Here')).toBeTruthy();
    });
    expect(document.activeElement).not.toBe(document.body);
  });

  it('a repeated failure keeps focus off <body> too', async () => {
    let attempt = 0;
    const loader = vi.fn((): Promise<{ default: typeof Loaded }> =>
      Promise.reject(new Error(`down ${(attempt += 1)}`)),
    );
    const Comp = lazyWithRetry(loader, { message: 'Could not load.' });
    render(<Comp label="Here" />);
    await waitFor(() => {
      expect(screen.getByText('Could not load.')).toBeTruthy();
    });
    const firstButton = screen.getByRole('button', { name: 'Retry' });
    firstButton.focus();
    await userEvent.click(firstButton);
    await waitFor(() => {
      expect(loader).toHaveBeenCalledTimes(2);
    });
    expect(document.activeElement).not.toBe(document.body);
  });

  it('opens nothing after unmount: a retry that resolves later does nothing', async () => {
    let attempt = 0;
    let resolveSecond: (() => void) | undefined;
    const loader = vi.fn(() => {
      attempt += 1;
      if (attempt === 1) return Promise.reject(new Error('down'));
      return new Promise<{ default: typeof Loaded }>((resolve) => {
        resolveSecond = () => resolve({ default: Loaded });
      });
    });
    const Comp = lazyWithRetry(loader, { message: 'Could not load.' });
    const { unmount } = render(<Comp label="Here" />);
    await waitFor(() => {
      expect(screen.getByText('Could not load.')).toBeTruthy();
    });
    await userEvent.click(screen.getByRole('button', { name: 'Retry' }));
    unmount();
    // The second import resolves only after the component is gone.
    await act(async () => {
      resolveSecond?.();
      await Promise.resolve();
    });
    expect(document.body.textContent).toBe('');
  });
});
