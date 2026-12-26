/**
 * The day header's navigation row (Mason's decision, 2026-12-16): a compact
 * segmented stepper "‹ Sat 12 | Today | Mon 14 ›", a calendar that opens the
 * native date picker, and a quiet "Open as note". No visible date input: the
 * title already shows the day.
 */
import { addDays } from '@org-roam-pocket/org';
import { useRef, useState, type KeyboardEvent } from 'react';
import { Icon } from '../components/icons';

/** A whole date as the input reports it; a part-typed one is empty. */
const DATE = /^\d{4}-\d{2}-\d{2}$/u;

/**
 * A draft that may be committed: a whole date whose year has all four digits.
 * Chromium pads a part-typed year (typing "2" gives `0002-12-14`), so the
 * pattern alone would let the first digit of a year navigate.
 */
function whole(draft: string): boolean {
  return DATE.test(draft) && Number(draft.slice(0, 4)) >= 1000;
}

const WEEKDAYS = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'] as const;

/** `2026-12-12` → `Sat 12`: a short weekday and the day of the month (no zero padding). */
export function shortDay(dayId: string): string {
  const [y, m, d] = dayId.split('-').map(Number) as [number, number, number];
  const weekday = WEEKDAYS[new Date(Date.UTC(y, m - 1, d)).getUTCDay()] ?? '';
  return `${weekday} ${d}`;
}

const SEGMENT =
  'inline-flex min-h-11 cursor-pointer items-center justify-center gap-1 rounded-pill border-0 bg-transparent px-2.5 type-ui sm:px-3 whitespace-nowrap motion-safe:transition-colors';
const QUIET_ICON =
  'inline-flex size-11 shrink-0 cursor-pointer items-center justify-center rounded-md border-0 bg-transparent p-0 text-muted opacity-55 hover:text-ink hover:opacity-100';

export function DayNav({
  day,
  isToday,
  onDay,
  noteHref,
  held = false,
  onHeld,
  onOpenNote,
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
  /** The note link was followed here (not held, not opened in another tab). */
  onOpenNote?: () => void;
}) {
  const prev = addDays(day, -1);
  const next = addDays(day, 1);
  // The pointer of the press that ends in a click (a click has no pointerType everywhere).
  const pointer = useRef('');
  const picked = (value: string) => {
    if (value && value !== day) onDay(value);
  };
  // Keyboard edits are a draft (WCAG 3.2.2): typing or arrowing a segment of
  // the field changes only its value; the day changes when the draft is
  // committed with Enter or by leaving the field, and Escape drops it. Every
  // other change (a touch tap's native picker, a mouse pick, a showPicker()
  // selection) navigates at once. `keyed` says the last change came from keys.
  const [draft, setDraft] = useState<string | null>(null);
  const [draftDay, setDraftDay] = useState(day);
  if (draftDay !== day) {
    setDraftDay(day);
    setDraft(null);
  }
  const keyed = useRef(false);
  // An empty or part-typed draft is never committed.
  const commit = () => {
    if (draft === null) return;
    setDraft(null);
    if (whole(draft)) picked(draft);
  };
  // Progressive enhancement only (#26): a tap on the input opens the native
  // picker by itself. showPicker() is for a mouse click (desktop Chrome opens a
  // date field's picker only from its indicator) and Enter/Space; iOS has it but
  // it does nothing there, so a touch never relies on it. What it picks navigates.
  const showPicker = (el: HTMLInputElement) => {
    try {
      el.showPicker?.();
    } catch {
      // Refused (no user activation, a cross-origin frame): the field still takes typing.
    }
    keyed.current = false;
  };
  const onKey = (e: KeyboardEvent<HTMLInputElement>) => {
    if (e.key === 'Escape') {
      setDraft(null);
      return;
    }
    if (e.key === 'Tab') return;
    if (e.key !== 'Enter' && e.key !== ' ') {
      keyed.current = true;
      return;
    }
    e.preventDefault();
    // Enter commits a whole draft; otherwise Enter and Space open the picker.
    if (e.key === 'Enter' && draft !== null && whole(draft) && draft !== day) commit();
    else showPicker(e.currentTarget);
  };
  return (
    <nav aria-label="Day" className="mb-6 flex flex-wrap items-center gap-1">
      <div className="flex min-w-0 flex-wrap rounded-pill bg-sunken p-1" data-day-stepper>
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
          className={`${SEGMENT} ${isToday ? 'bg-raised text-ink' : 'text-muted hover:text-ink'}`}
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
      {/* #51: the input is positioned, so it paints over an unpositioned later
          sibling. iOS gives a date input an intrinsic width that can spill past
          this box, so the label clips it and the note link below is `relative`
          (later in the DOM, so it wins) to keep the two hit areas apart. */}
      {/* The calendar (#26): the native date input, transparent over the icon,
          is the tap target in every browser, so a tap opens the platform's own
          picker (iOS opens it only from the input; its showPicker() does
          nothing). The label draws the focus ring. */}
      <label className="group relative ml-auto inline-flex shrink-0 overflow-hidden rounded-md has-[:focus-visible]:outline-2 has-[:focus-visible]:outline-offset-2 has-[:focus-visible]:outline-accent">
        <span aria-hidden="true" className={`${QUIET_ICON} group-hover:text-ink`}>
          <Icon name="today" size={20} />
        </span>
        <input
          type="date"
          aria-label="Pick a date"
          data-date-input
          value={draft ?? day}
          onChange={(e) => {
            if (keyed.current) {
              setDraft(e.target.value);
              return;
            }
            // A pick replaces any keyboard draft, even when it is the day shown.
            setDraft(null);
            picked(e.target.value);
          }}
          onBlur={commit}
          onPointerDown={(e) => {
            pointer.current = e.pointerType;
            keyed.current = false;
          }}
          onClick={(e) => {
            if (pointer.current === 'mouse') showPicker(e.currentTarget);
            pointer.current = '';
          }}
          onKeyDown={onKey}
          className="touch-field absolute inset-0 size-full min-w-0 max-w-full cursor-pointer appearance-none opacity-0"
        />
      </label>
      {noteHref && (
        <a
          href={noteHref}
          onClick={(e) => {
            if (held) {
              e.preventDefault();
              onHeld?.();
              return;
            }
            if (e.button === 0 && !(e.metaKey || e.ctrlKey || e.shiftKey || e.altKey))
              onOpenNote?.();
          }}
          aria-label="Open as note"
          className="relative inline-flex min-h-11 min-w-11 shrink-0 items-center justify-center gap-1.5 rounded-md type-ui whitespace-nowrap group/note text-muted hover:text-ink sm:px-2"
        >
          <Icon
            name="note"
            size={20}
            className="opacity-55 group-hover/note:opacity-100 group-focus-visible/note:opacity-100"
          />
          {/* The words where they fit; on phones the icon, named "Open as note". */}
          <span className="hidden underline decoration-1 underline-offset-2 sm:inline">
            Open as note
          </span>
        </a>
      )}
    </nav>
  );
}
