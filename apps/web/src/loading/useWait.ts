/**
 * The one wait clock (design.md D9, loading-feedback spec "Timing of a
 * wait", "One wait per screen"): a wait is `quiet` for its first 200 ms,
 * then `placeholder` until 2,000 ms, then `status`. Content that arrives
 * before a step is reached never shows it (no minimum display time).
 *
 * `key` identifies the thing being waited for (a note id, a route, ...). The
 * clock starts the first time `active` is true for a given `key` and keeps
 * running from there: toggling `active` off and back on under the same key
 * (a fallback being swapped by the owner above `Suspense`) does not restart
 * it. A new `key` while `active` is true starts a fresh clock.
 */
import { useEffect, useState } from 'react';

export type WaitPhase = 'quiet' | 'placeholder' | 'status';

export const PLACEHOLDER_MS = 200;
export const STATUS_MS = 2000;

interface Clocked {
  key: unknown;
  start: number;
}

function phaseAt(elapsedMs: number): WaitPhase {
  if (elapsedMs >= STATUS_MS) return 'status';
  if (elapsedMs >= PLACEHOLDER_MS) return 'placeholder';
  return 'quiet';
}

export function useWait(active: boolean, key: unknown): WaitPhase {
  const [clocked, setClocked] = useState<Clocked | null>(null);

  // Starts or keeps the clock. Adjusting state during render (not in an
  // effect) in response to a prop change is the documented React pattern
  // for this: no extra render, no cascading effect.
  if (!active) {
    if (clocked !== null) setClocked(null);
  } else if (!clocked || !Object.is(clocked.key, key)) {
    // Read once, when a wait starts or its key changes: the instant the
    // wait began, not a value recomputed on every unrelated re-render.
    // eslint-disable-next-line react-hooks/purity -- intentional: the wait's start instant
    setClocked({ key, start: Date.now() });
  }

  // Only re-renders this component at the two boundaries, so the elapsed
  // time read on the next line is always current.
  const [, rerenderAtBoundary] = useState(0);
  useEffect(() => {
    if (!clocked) return;
    const elapsed = Date.now() - clocked.start;
    const timers: ReturnType<typeof setTimeout>[] = [];
    if (elapsed < PLACEHOLDER_MS) {
      timers.push(setTimeout(() => rerenderAtBoundary((n) => n + 1), PLACEHOLDER_MS - elapsed));
    }
    if (elapsed < STATUS_MS) {
      timers.push(setTimeout(() => rerenderAtBoundary((n) => n + 1), STATUS_MS - elapsed));
    }
    return () => {
      for (const t of timers) clearTimeout(t);
    };
  }, [clocked]);

  if (!active || !clocked) return 'quiet';
  // Re-derives the phase from the wall clock on every render; the two
  // timers above force a re-render exactly at the moments this crosses a
  // boundary, so the value below is never stale.
  // eslint-disable-next-line react-hooks/purity -- intentional: see comment above
  return phaseAt(Date.now() - clocked.start);
}
