/**
 * `scroll-restore` pure helpers and hooks (design.md decision 6, tasks.md
 * 7.1). Component-level restore behaviour is also covered by
 * `NoteScreen.scroll.test.tsx` and `TodayScreen.scroll.test.tsx`.
 * @vitest-environment jsdom
 */
import { act, render } from '@testing-library/react';
import { useState } from 'react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import {
  currentScrollPosition,
  disableBrowserScrollRestoration,
  restoreTarget,
  useRestoreScroll,
} from './scroll-restore';

function mount(id: string, top: number): HTMLElement {
  const el = document.createElement('h2');
  el.className = 'org-heading';
  el.id = id;
  el.getBoundingClientRect = () => ({
    top,
    left: 0,
    right: 0,
    bottom: 0,
    height: 0,
    width: 0,
    x: 0,
    y: top,
    toJSON: () => ({}),
  });
  document.body.appendChild(el);
  return el;
}

afterEach(() => {
  document.body.innerHTML = '';
  vi.restoreAllMocks();
});

describe('disableBrowserScrollRestoration', () => {
  it("sets the browser's native restoration to manual (tasks.md 7.3: it raced our own, WebKit only)", () => {
    const original = window.history.scrollRestoration;
    window.history.scrollRestoration = 'auto';
    disableBrowserScrollRestoration();
    expect(window.history.scrollRestoration).toBe('manual');
    window.history.scrollRestoration = original;
  });
});

describe('currentScrollPosition', () => {
  it('raw scrollY when no heading is above the viewport top', () => {
    vi.spyOn(window, 'scrollY', 'get').mockReturnValue(42);
    mount('h1', 100); // below the fold: not picked
    expect(currentScrollPosition()).toEqual({ anchor: null, offset: 42 });
  });

  it('the last heading at or above the top, with its (negative or zero) offset', () => {
    mount('intro', -300);
    mount('tools', -10);
    mount('seeds', 50); // below the fold: stops the scan
    expect(currentScrollPosition()).toEqual({ anchor: 'tools', offset: -10 });
  });
});

describe('restoreTarget', () => {
  it('raw offset when there is no anchor', () => {
    expect(restoreTarget({ anchor: null, offset: 123 })).toBe(123);
  });

  it("the heading's document top minus the stored offset", () => {
    vi.spyOn(window, 'scrollY', 'get').mockReturnValue(500);
    mount('tools', -20); // 20px above the top at scrollY 500: document top 480
    expect(restoreTarget({ anchor: 'tools', offset: -20 })).toBe(500);
  });

  it('null when the anchor is gone', () => {
    expect(restoreTarget({ anchor: 'missing', offset: 0 })).toBeNull();
  });
});

function Probe({
  pos,
  active,
  settled = true,
}: {
  pos: { anchor: string | null; offset: number } | null;
  active: boolean;
  settled?: boolean;
}) {
  useRestoreScroll(pos, active, settled);
  return null;
}

describe('useRestoreScroll', () => {
  it('scrolls once active with a target, and again on the next frame unless cancelled', () => {
    const scrollTo = vi.fn();
    window.scrollTo = scrollTo as typeof window.scrollTo;
    const { rerender } = render(<Probe pos={null} active={false} />);
    rerender(<Probe pos={{ anchor: null, offset: 77 }} active={true} />);
    expect(scrollTo).toHaveBeenCalledWith(0, 77);
    act(() => {
      window.dispatchEvent(new Event('wheel')); // nothing to cancel yet: no raf fired
    });
  });

  it('a wheel before the next frame cancels the second scroll', async () => {
    vi.useFakeTimers();
    const scrollTo = vi.fn();
    window.scrollTo = scrollTo as typeof window.scrollTo;
    render(<Probe pos={{ anchor: null, offset: 10 }} active={true} />);
    expect(scrollTo).toHaveBeenCalledTimes(1);
    window.dispatchEvent(new Event('wheel'));
    await act(async () => {
      vi.advanceTimersToNextFrame();
      await Promise.resolve();
    });
    expect(scrollTo).toHaveBeenCalledTimes(1); // the raf (and fonts.ready) ran, but the wheel cancelled its scroll
    vi.useRealTimers();
  });

  it('without a wheel the second pass re-applies once the frame and fonts.ready settle', async () => {
    vi.useFakeTimers();
    const scrollTo = vi.fn();
    window.scrollTo = scrollTo as typeof window.scrollTo;
    render(<Probe pos={{ anchor: null, offset: 10 }} active={true} />);
    await act(async () => {
      vi.advanceTimersToNextFrame();
      await Promise.resolve();
    });
    expect(scrollTo).toHaveBeenCalledTimes(2);
    vi.useRealTimers();
  });

  it('never re-applies on a later render once the first has run', () => {
    const scrollTo = vi.fn();
    window.scrollTo = scrollTo as typeof window.scrollTo;
    const { rerender } = render(<Probe pos={{ anchor: null, offset: 1 }} active={true} />);
    expect(scrollTo).toHaveBeenCalledTimes(1);
    rerender(<Probe pos={{ anchor: null, offset: 999 }} active={true} />);
    expect(scrollTo).toHaveBeenCalledTimes(1);
  });

  it('does nothing when there is no position to restore', () => {
    const scrollTo = vi.fn();
    window.scrollTo = scrollTo as typeof window.scrollTo;
    render(<Probe pos={null} active={true} />);
    expect(scrollTo).not.toHaveBeenCalled();
  });

  it('does nothing while inactive, even with a position (a heading link or Find focus wins)', () => {
    const scrollTo = vi.fn();
    window.scrollTo = scrollTo as typeof window.scrollTo;
    render(<Probe pos={{ anchor: null, offset: 5 }} active={false} />);
    expect(scrollTo).not.toHaveBeenCalled();
  });

  it("tasks.md 7.3 fix: settled going false to true reapplies pos once more (the preview's layout may differ from the verified one's)", () => {
    const scrollTo = vi.fn();
    window.scrollTo = scrollTo as typeof window.scrollTo;
    const { rerender } = render(
      <Probe pos={{ anchor: null, offset: 10 }} active={true} settled={false} />,
    );
    expect(scrollTo).toHaveBeenCalledTimes(1);
    rerender(<Probe pos={{ anchor: null, offset: 10 }} active={true} settled={true} />);
    expect(scrollTo).toHaveBeenCalledTimes(2);
  });

  it('settled staying true (no preview stage) never reapplies a second time', () => {
    const scrollTo = vi.fn();
    window.scrollTo = scrollTo as typeof window.scrollTo;
    const { rerender } = render(
      <Probe pos={{ anchor: null, offset: 10 }} active={true} settled={true} />,
    );
    expect(scrollTo).toHaveBeenCalledTimes(1);
    rerender(<Probe pos={{ anchor: null, offset: 10 }} active={true} settled={true} />);
    expect(scrollTo).toHaveBeenCalledTimes(1);
  });

  it('settled going true to false does not reapply (only false-to-true does)', () => {
    const scrollTo = vi.fn();
    window.scrollTo = scrollTo as typeof window.scrollTo;
    const { rerender } = render(
      <Probe pos={{ anchor: null, offset: 10 }} active={true} settled={true} />,
    );
    expect(scrollTo).toHaveBeenCalledTimes(1);
    rerender(<Probe pos={{ anchor: null, offset: 10 }} active={true} settled={false} />);
    expect(scrollTo).toHaveBeenCalledTimes(1);
  });
});

describe('a component using the hook across state changes', () => {
  it('applies once content turns active, not again when it changes further', () => {
    const scrollTo = vi.fn();
    window.scrollTo = scrollTo as typeof window.scrollTo;
    function Screen() {
      const [active, setActive] = useState(false);
      useRestoreScroll({ anchor: null, offset: 33 }, active);
      return <button onClick={() => setActive(true)}>load</button>;
    }
    const { getByText } = render(<Screen />);
    expect(scrollTo).not.toHaveBeenCalled();
    act(() => getByText('load').click());
    expect(scrollTo).toHaveBeenCalledWith(0, 33);
  });
});
