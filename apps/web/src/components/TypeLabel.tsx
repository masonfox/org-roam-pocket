import type { NoteType } from '@org-roam-pocket/org';

/** Display names for note types: a quiet family in `--muted`, not distinct hues. */
export const TYPE_LABELS: Record<NoteType, string> = {
  journal: 'Journal',
  person: 'Person',
  moc: 'MOC',
  note: 'Note',
  literature: 'Book',
};

/** The small uppercase note-type label (theming spec, "Note-type labels"). */
export function TypeLabel({ type, className = '' }: { type: NoteType; className?: string }) {
  return (
    <span data-type-label={type} className={`type-label text-muted uppercase ${className}`}>
      {TYPE_LABELS[type]}
    </span>
  );
}
