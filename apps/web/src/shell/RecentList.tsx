import type { NoteSummary } from '../read/lookup';

interface RecentListProps {
  /** The recent notes, newest first: the frame's one list (`recentNotes`). */
  recent: readonly NoteSummary[];
}

/**
 * The Recent rows: one-line titles in the muted UI face, no type label. The
 * sidebar (1024px and above) and the Recent tab (below 1024px) both draw them
 * with this component from the same list, so the two show the same notes.
 * A row with an `href` opens its note in the read view.
 */
export function RecentList({ recent }: RecentListProps) {
  return (
    <ul className="m-0 list-none p-0">
      {recent.map((note) => (
        <li key={note.key}>
          {note.href ? (
            <a
              href={note.href}
              data-recent-row
              className="flex min-h-11 items-center rounded-md px-3 no-underline type-ui text-muted hover:bg-sunken hover:text-ink"
            >
              <span className="truncate">{note.title}</span>
            </a>
          ) : (
            <div
              data-recent-row
              className="flex min-h-11 items-center rounded-md px-3 type-ui text-muted"
            >
              <span className="truncate">{note.title}</span>
            </div>
          )}
        </li>
      ))}
    </ul>
  );
}
