import type { NoteType } from '@org-roam-pocket/org';
import { RowBody, RowShell } from './Row';

interface BacklinkRowProps {
  title: string;
  type: NoteType;
  /** Journal sources carry a one-line snippet around the link. */
  snippet?: string;
  onSelect?: () => void;
  disabled?: boolean;
}

/** A "Linked from" row: source type and title (as a list row, C22), with the journal snippet when there is one. */
export function BacklinkRow({ title, type, snippet, onSelect, disabled }: BacklinkRowProps) {
  return (
    <RowShell onSelect={onSelect} disabled={disabled}>
      <RowBody title={title} type={type}>
        {snippet && (
          <span className="line-clamp-2 font-reading fs-15 leading-snug text-muted">{snippet}</span>
        )}
      </RowBody>
    </RowShell>
  );
}
