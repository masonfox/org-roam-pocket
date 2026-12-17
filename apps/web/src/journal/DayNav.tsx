/**
 * The day header's navigation row (Mason's decision, 2026-12-16): a compact
 * segmented stepper "‹ Sat 12 | Today | Mon 14 ›", a calendar button that
 * opens the native date picker, and a quiet "Open as note". No visible date
 * input: the title already shows the day.
 */
import { addDays } from '@org-roam-pocket/org';
import { useRef } from 'react';
import { Icon } from '../components/icons';

const WEEKDAYS = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'] as const;

/** `2026-12-12` → `Sat 12`: a short weekday and the day of the month (no zero padding). */
export function shortDay(dayId: string): string {
  const [y, m, d] = dayId.split('-').map(Number) as [number, number, number];
  const weekday = WEEKDAYS[new Date(Date.UTC(y, m - 1, d)).getUTCDay()] ?? '';
  return `${weekday} ${d}`;
}

/** Whether this browser can open a date input's picker from script. */
export function canShowPicker(): boolean {
  return typeof HTMLInputElement !== 'undefined' && 'showPicker' in HTMLInputElement.prototype;
}

const SEGMENT =
  'inline-flex min-h-11 cursor-pointer items-center justify-center gap-1 rounded-[8px] border-0 bg-transparent px-2.5 type-ui sm:px-3 whitespace-nowrap motion-safe:transition-colors';
const QUIET_ICON =
  'inline-flex size-11 shrink-0 cursor-pointer items-center justify-center rounded-md border-0 bg-transparent p-0 text-muted hover:text-ink';

export function DayNav({
  day,
  isToday,
  onDay,
  noteHref,
  held = false,
  onHeld,
}: {
  day: string;
  isToday: boolean;
  /** Shows another day; null is Today. */
  onDay: (date: string | null) => void;
  /** The day's note, when it has a file. */
  noteHref: string | null;
  /** Leaving waits (Today's section field, round 3 HC): the link only calls `onHeld`. */
  held?: boolean;
  onHeld?: () => void;
}) {
  const prev = addDays(day, -1);
  const next = addDays(day, 1);
  const input = useRef<HTMLInputElement | null>(null);
  const scripted = canShowPicker();
  const picked = (value: string) => {
    if (value && value !== day) onDay(value);
  };
  const openPicker = () => {
    const el = input.current;
    if (!el) return;
    try {
      el.showPicker();
    } catch {
      // Not allowed here (no user gesture, or a cross-origin frame): focus it instead.
      el.focus();
    }
  };
  return (
    <nav aria-label="Day" className="mb-6 flex flex-wrap items-center gap-1">
      <div className="flex min-w-0 flex-wrap rounded-md bg-sunken p-1" data-day-stepper>
        <button
          type="button"
          className={`${SEGMENT} text-muted hover:text-ink`}
          aria-label={`Previous day, ${shortDay(prev)}`}
          onClick={() => onDay(prev)}
        >
          <Icon name="back" size={16} />
          {shortDay(prev)}
        </button>
        <button
          type="button"
          className={`${SEGMENT} ${
            isToday
              ? 'bg-raised text-ink shadow-[0_1px_2px_var(--border)]'
              : 'text-muted hover:text-ink'
          }`}
          aria-current={isToday ? 'date' : undefined}
          onClick={() => onDay(null)}
        >
          Today
        </button>
        <button
          type="button"
          className={`${SEGMENT} text-muted hover:text-ink`}
          aria-label={`Next day, ${shortDay(next)}`}
          onClick={() => onDay(next)}
        >
          {shortDay(next)}
          <Icon name="chevron" size={16} />
        </button>
      </div>
      {/* The calendar: showPicker() on a hidden date input where supported;
          elsewhere (older iOS Safari) the transparent input lies over the icon,
          so the tap itself opens the native picker. */}
      <span className="relative inline-flex shrink-0">
        {scripted ? (
          <>
            <button
              type="button"
              className={QUIET_ICON}
              aria-label="Pick a date"
              onClick={openPicker}
            >
              <Icon name="today" size={20} />
            </button>
            <input
              ref={input}
              type="date"
              tabIndex={-1}
              aria-hidden="true"
              data-date-input
              value={day}
              onChange={(e) => picked(e.target.value)}
              className="pointer-events-none absolute inset-0 size-full opacity-0"
            />
          </>
        ) : (
          <>
            <span aria-hidden="true" className={QUIET_ICON}>
              <Icon name="today" size={20} />
            </span>
            <input
              ref={input}
              type="date"
              aria-label="Pick a date"
              data-date-input
              value={day}
              onChange={(e) => picked(e.target.value)}
              className="absolute inset-0 size-full cursor-pointer opacity-0"
            />
          </>
        )}
      </span>
      {noteHref && (
        <a
          href={noteHref}
          onClick={(e) => {
            if (!held) return;
            e.preventDefault();
            onHeld?.();
          }}
          aria-label="Open as note"
          className="inline-flex min-h-11 min-w-11 shrink-0 items-center justify-center gap-1.5 rounded-md type-ui whitespace-nowrap text-muted hover:text-ink sm:px-2"
        >
          <Icon name="note" size={20} />
          {/* The words where they fit; on phones the icon, named "Open as note". */}
          <span className="hidden underline decoration-1 underline-offset-2 sm:inline">
            Open as note
          </span>
        </a>
      )}
    </nav>
  );
}
