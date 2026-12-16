import { wallClockOf, type WallClock } from '@org-roam-pocket/org';
import { useEffect, useState } from 'react';

/**
 * The device's local wall clock to the minute, for `#+created` (batch 8): the
 * preview shows it and Create sends the same value, so the written file is
 * the preview apart from the ID. It moves on at each minute boundary.
 * `now` is injectable for tests.
 */
export function useWallClock(now: () => Date = () => new Date()): WallClock {
  const [t, setT] = useState(() => wallClockOf(now()));
  useEffect(() => {
    let timer: ReturnType<typeof setTimeout>;
    const schedule = () => {
      const d = now();
      setT((prev) => {
        const next = wallClockOf(d);
        return sameMinute(prev, next) ? prev : next;
      });
      timer = setTimeout(schedule, 60_000 - (d.getSeconds() * 1000 + d.getMilliseconds()) + 50);
    };
    schedule();
    return () => clearTimeout(timer);
    // `now` is read on each tick; a new function identity need not restart the timer.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);
  return t;
}

function sameMinute(a: WallClock, b: WallClock): boolean {
  return (
    a.year === b.year &&
    a.month === b.month &&
    a.day === b.day &&
    a.hour === b.hour &&
    a.minute === b.minute
  );
}
