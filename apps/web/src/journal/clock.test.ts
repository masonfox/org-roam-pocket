/** @vitest-environment jsdom */
/**
 * Task 9.3: "today" is the device's local date at the moment of the action
 * (journal-today "Date source"; design D12), with injected clocks. Zones are
 * switched with `process.env.TZ` (Node re-reads it at once; each test file
 * runs in its own worker process), and put back after each test.
 */
import { addDays, dayIdOf, journalTitle } from '@org-roam-pocket/org';
import { act, renderHook } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { msToNextDay, today, useDeviceDay, type Clock } from './clock';
import { captureDay, topicRequest } from './requests';

const ORIGINAL_TZ = process.env.TZ;
function inZone(tz: string) {
  process.env.TZ = tz;
}
afterEach(() => {
  if (ORIGINAL_TZ === undefined) delete process.env.TZ;
  else process.env.TZ = ORIGINAL_TZ;
  vi.useRealTimers();
});

const at =
  (d: Date): Clock =>
  () =>
    d;

describe('the midnight boundary', () => {
  it('23:59:59 is still the day; 00:00:00 is the next', () => {
    inZone('Europe/London');
    expect(today(at(new Date(2026, 11, 13, 23, 59, 59)))).toBe('2026-12-13');
    expect(today(at(new Date(2026, 11, 14, 0, 0, 0)))).toBe('2026-12-14');
    expect(captureDay(at(new Date(2026, 11, 13, 23, 59, 59)), null)).toBe('2026-12-13');
    expect(captureDay(at(new Date(2026, 11, 14, 0, 0, 0)), null)).toBe('2026-12-14');
    expect(msToNextDay(new Date(2026, 11, 13, 23, 59, 59))).toBe(1000);
  });

  it('a picked day is used as picked, whatever the clock says', () => {
    expect(captureDay(at(new Date(2026, 11, 14, 0, 0, 1)), '2026-11-21')).toBe('2026-11-21');
  });

  it('the shown day moves on at local midnight while the screen stays open', () => {
    inZone('Europe/London');
    vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout', 'Date'] });
    vi.setSystemTime(new Date(2026, 11, 13, 23, 59, 59));
    const { result, unmount } = renderHook(() => useDeviceDay(() => new Date()));
    expect(result.current).toBe('2026-12-13');
    act(() => {
      vi.advanceTimersByTime(1000 + 60);
    });
    expect(result.current).toBe('2026-12-14');
    unmount();
  });

  it('coming back to the foreground re-reads the day (timers do not run while suspended)', () => {
    let now = new Date(2026, 11, 13, 22, 0);
    const { result, unmount } = renderHook(() => useDeviceDay(() => now));
    expect(result.current).toBe('2026-12-13');
    now = new Date(2026, 11, 14, 7, 0);
    act(() => {
      window.dispatchEvent(new Event('focus'));
    });
    expect(result.current).toBe('2026-12-14');
    unmount();
  });
});

describe('a DST change day in a zone with DST', () => {
  it('spring forward (America/New_York, 2026-03-08): a 23-hour day, dates unchanged', () => {
    inZone('America/New_York');
    const start = new Date(2026, 2, 8, 0, 0);
    expect(dayIdOf(start)).toBe('2026-03-08');
    expect(msToNextDay(start)).toBe(23 * 3600_000);
    expect(today(at(new Date(2026, 2, 8, 23, 59, 59)))).toBe('2026-03-08');
    expect(today(at(new Date(2026, 2, 9, 0, 0, 0)))).toBe('2026-03-09');
    // The hour that does not exist (02:30) still reads as that day.
    expect(today(at(new Date(Date.UTC(2026, 2, 8, 7, 30))))).toBe('2026-03-08');
  });

  it('fall back (America/New_York, 2026-11-01): a 25-hour day, both 01:30s on that day', () => {
    inZone('America/New_York');
    const start = new Date(2026, 10, 1, 0, 0);
    expect(msToNextDay(start)).toBe(25 * 3600_000);
    // 01:30 EDT (05:30Z) and 01:30 EST (06:30Z).
    expect(today(at(new Date(Date.UTC(2026, 10, 1, 5, 30))))).toBe('2026-11-01');
    expect(today(at(new Date(Date.UTC(2026, 10, 1, 6, 30))))).toBe('2026-11-01');
    expect(today(at(new Date(Date.UTC(2026, 10, 2, 4, 59, 59))))).toBe('2026-11-01');
    expect(today(at(new Date(Date.UTC(2026, 10, 2, 5, 0, 0))))).toBe('2026-11-02');
  });
});

describe('zones far from UTC: the device date, not the UTC date', () => {
  it('UTC+14 (Pacific/Kiritimati): already tomorrow', () => {
    inZone('Pacific/Kiritimati');
    const instant = new Date(Date.UTC(2026, 11, 13, 10, 30));
    expect(instant.toISOString().slice(0, 10)).toBe('2026-12-13');
    expect(today(at(instant))).toBe('2026-12-14');
    expect(topicRequest(captureDay(at(instant), null), 'Sample topic', '').date).toBe('2026-12-14');
  });

  it('UTC−11 (Pacific/Pago_Pago): still yesterday', () => {
    inZone('Pacific/Pago_Pago');
    const instant = new Date(Date.UTC(2026, 11, 14, 9, 0));
    expect(instant.toISOString().slice(0, 10)).toBe('2026-12-14');
    expect(today(at(instant))).toBe('2026-12-13');
  });
});

describe('stepping across month and year ends, and leap days', () => {
  it('month and year ends', () => {
    expect(addDays('2026-11-30', 1)).toBe('2026-12-01');
    expect(addDays('2026-12-31', 1)).toBe('2027-01-01');
    expect(addDays('2027-01-01', -1)).toBe('2026-12-31');
    expect(addDays('2026-03-01', -1)).toBe('2026-02-28');
    // Stepping is calendar arithmetic: a DST day is still one step.
    inZone('America/New_York');
    expect(addDays('2026-03-08', 1)).toBe('2026-03-09');
    expect(addDays('2026-11-01', -1)).toBe('2026-10-31');
  });

  it('leap day', () => {
    expect(addDays('2028-02-28', 1)).toBe('2028-02-29');
    expect(addDays('2028-02-29', 1)).toBe('2028-03-01');
    expect(addDays('2028-03-01', -1)).toBe('2028-02-29');
    expect(addDays('2027-02-28', 1)).toBe('2027-03-01');
    expect(journalTitle('2028-02-29')).toBe('February, 29 2028 (Tue)');
    expect(today(at(new Date(2028, 1, 29, 23, 59, 59)))).toBe('2028-02-29');
    expect(today(at(new Date(2028, 2, 1, 0, 0, 0)))).toBe('2028-03-01');
  });
});

describe('spec: Date source', () => {
  it('a request built at 23:50 keeps its day when it is sent at 00:10', () => {
    let now = new Date(2026, 11, 13, 23, 50);
    const clock: Clock = () => now;
    const request = topicRequest(captureDay(clock, null), 'Late thought', '');
    now = new Date(2026, 11, 14, 0, 10);
    // Sending never recomputes the day (see also today.test.tsx, end to end).
    expect(JSON.parse(JSON.stringify(request))).toEqual({
      date: '2026-12-13',
      topic: { heading: 'Late thought' },
    });
    expect(today(clock)).toBe('2026-12-14');
  });
});
