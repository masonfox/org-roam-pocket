/**
 * Task 9.3: "today" is the device's local date at the moment of the action
 * (journal-today "Date source", design D12). The clock is injected so tests
 * can stand at any instant in any zone; the app uses the system clock.
 */
import { dayIdOf } from '@org-roam-pocket/org';
import { useEffect, useState } from 'react';

/** The device's clock: the current instant. Read at the moment of each action. */
export type Clock = () => Date;

export const systemClock: Clock = () => new Date();

/** Milliseconds from `now` to the next local midnight (23 or 25 hours on a DST day). */
export function msToNextDay(now: Date): number {
  const next = new Date(now.getFullYear(), now.getMonth(), now.getDate() + 1);
  return next.getTime() - now.getTime();
}

/** The device-local day (`YYYY-MM-DD`) the clock reads now. */
export function today(clock: Clock): string {
  return dayIdOf(clock());
}

/**
 * The device-local day, kept current: it moves on at local midnight and is
 * read again whenever the app comes back to the foreground (a timer does not
 * run while iOS suspends the page).
 */
export function useDeviceDay(clock: Clock = systemClock): string {
  const [day, setDay] = useState(() => today(clock));
  useEffect(() => {
    let timer: ReturnType<typeof setTimeout>;
    const check = () => {
      clearTimeout(timer);
      setDay(today(clock));
      timer = setTimeout(check, msToNextDay(clock()) + 50);
    };
    check();
    const onVisible = () => {
      if (document.visibilityState === 'visible') check();
    };
    document.addEventListener('visibilitychange', onVisible);
    window.addEventListener('focus', check);
    return () => {
      clearTimeout(timer);
      document.removeEventListener('visibilitychange', onVisible);
      window.removeEventListener('focus', check);
    };
  }, [clock]);
  return day;
}
